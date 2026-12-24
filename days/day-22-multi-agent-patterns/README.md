# Day 22 - Multi-agent patterns

**Goal:** know the handful of patterns behind every "multi-agent system", and when *not* to use one.

"Multi-agent system" sounds like a new kind of software. In practice it is a small number of ways to arrange model calls: in a fixed sequence, behind a classifier, side by side, or with one call deciding what the others do. Each arrangement solves a specific problem (a context that is too crowded, a task that is too slow in series, an output that needs a second opinion) and each costs extra calls. This lesson names the arrangements, builds one, and counts what it costs, so you can tell when a second agent is earning its place.

## Start simple

An **agent**, in this course, is a model with a system prompt that gives it a role, optionally a set of tools, and a loop that lets it call them (Day 15). `rag_common/agents.py` defines exactly that in one short dataclass: `Agent(name, system, tools, handlers, model, effort)` with a `run(task)` method that returns text. A multi-agent system is two or more of these whose inputs and outputs are connected by ordinary code. There is no shared mind and no hidden channel: one agent knows about another only what your code copies into its prompt.

That last point is the reason to be cautious. Splitting a task across agents splits the context, and every hand-off is a lossy summary written by one model for another. A single agent with good tools sees everything it has gathered; three agents each see a third and a paragraph about the rest. So the default is one agent. Add a second when you can name what the single agent fails at: its context fills with irrelevant material, independent subtasks are running one after another, or it grades its own work too kindly.

## The patterns

Two of the patterns are not agentic at all; your code fixes the control flow. **Prompt chaining** runs calls in a set order, each consuming the previous output: outline, then draft, then polish. It trades latency for accuracy by making each step smaller. **Routing** classifies the input and sends it to one of several specialised prompts or models, so a billing question meets a billing prompt and a trivial question meets a cheap model. **Parallelisation** runs several calls at once and aggregates them, either on different parts of a task or on the same task several times for a vote.

The remaining patterns let a model decide. In **orchestrator-workers**, a lead agent reads the task, decides at run time what the subtasks are, delegates each to a worker, and synthesises the results; it differs from parallelisation in that the subtasks are not known in advance (Day 23). In **evaluator-optimizer**, one agent produces and a second criticises, in a loop that ends when the critic passes the output or a round limit is hit. **Agent-as-tool** is the mechanism underneath both: an agent wrapped as a tool that another agent may call, which `Agent.as_tool()` provides.

| Pattern | Shape | Use for |
| --- | --- | --- |
| **Prompt chaining** | A → B → C, fixed order | outline → draft → polish |
| **Routing** | classifier → one specialist | support triage, cheap vs. expensive model |
| **Parallelisation** | fan-out to N workers → aggregate | search several sources at once; voting |
| **Orchestrator-workers** | lead agent plans, delegates sub-tasks dynamically, synthesises | open-ended research (Day 23) |
| **Evaluator-optimizer** | generator ↔ critic loop until it passes | writing, code, answers with a quality bar |
| **Agent-as-tool** | an agent exposed as a tool of another agent | hierarchical teams |

```text
ROUTING                PARALLEL                    ORCHESTRATOR-WORKERS
q ─► router ─► A       q ─┬─► A ─┐                 q ─► lead ─┬─► worker(sub-q 1) ─┐
            └► B          ├─► B ─┼─► aggregate          ▲     ├─► worker(sub-q 2) ─┤
                          └─► C ─┘                      └─────┴──── results ◄──────┘
```

## Worked example: routing, parallel specialists, synthesis

`router_and_specialists.py` combines three patterns, and the default question is "I'm on Pro: how long are backups kept and can I get a refund if I leave after 3 weeks?". Stage one is the router: one structured call to the fast model that returns a `Route`, a list of specialists chosen from `billing`, `security`, `engineering` and `product`, and one sub-question for each. For this question it should pick `security` (backup retention) and `billing` (refunds). Stage two creates one `Agent` per chosen specialist. Each has a single `search` tool that is hard-wired to its own documents, through a metadata filter on `title`, and each runs on the fast model at low effort. `run_parallel` executes them on a thread pool. Stage three is a synthesiser with no tools, on the main model, which receives the findings wrapped in `<findings from='...'>` tags and is told to add no facts of its own.

Count the calls. The router is 1. Each specialist makes at least 2, one that requests a search and one that reads the result and reports, so two specialists make 4. The synthesiser is 1. That is 6 model calls where the single pipeline of Day 06 made 1. Latency is better than the count suggests, because the specialists overlap: the wall-clock path is router, then the slower specialist's 2 calls, then the synthesiser, which is 4 calls deep instead of 6. The expected answer has two parts with different sources: backups are kept 30 days on Pro `[security#3]`, and at three weeks a monthly plan is past its 14-day refund window while an annual plan is inside its 60-day prorated window `[refund_policy#1]`.

## Multi-agent RAG specifically

For retrieval systems the patterns have three concrete uses. The first is a specialist per corpus. Each specialist here can search only its own files, so the billing agent's context never contains a security chunk. Retrieval over a small, homogeneous slice is more precise, and the restriction doubles as access control: an agent that cannot retrieve a document cannot leak it. The router then becomes the place where you decide which corpora a question may touch.

The second use is parallel retrieval across sources that are slow or separate, such as a document index, a ticket system and a SQL database, where waiting for them in sequence would dominate latency. The third is a critic as a separate role. The groundedness check of Day 17 is an evaluator-optimizer loop with one round; giving the check to a different prompt, or a different model, makes it less likely to share the generator's blind spot.

## What it costs and where it breaks

The cost is calls, tokens and debuggability. Six calls instead of one is the small case; an orchestrator with five workers, each using several tool calls, reaches dozens. Errors compound across hand-offs. If the router omits a specialist, that half of the question is never researched, and the synthesiser, which sees only the findings, writes a fluent answer to the other half. A failure then has to be traced through several transcripts instead of one.

The first-time mistakes: building a team before measuring what one agent with the same tools achieves; giving a sub-agent a one-line task that assumes context it does not have (each agent starts from zero, so the task must be self-contained); letting specialists return raw search dumps instead of short findings with citations; and sharing one conversation history between agents, which removes the context separation that was the point. Parallel workers also need a ceiling, here `max_workers=4`, or a burst of questions exhausts your rate limit.

## In production

Anthropic's engineering post "How we built our multi-agent research system" (2025) puts numbers on the trade. In its data, agents typically use about 4 times as many tokens as a chat interaction, and multi-agent systems about 15 times as many. The post concludes that multi-agent designs pay off for tasks valuable enough to cover that cost and broad enough to be split, and that they fit poorly where all agents need the same context or the subtasks depend heavily on each other, which it says describes most coding tasks.

Use the multiplier as a budget test. Estimate the token cost of your single-agent version, multiply by 15, and ask whether the task is worth that. If it is not, improve the single agent's tools and prompt first.

## Run it

```bash
python days/day-22-multi-agent-patterns/router_and_specialists.py "I'm on Pro: how long are backups kept and can I get a refund if I leave after 3 weeks?"
```

The output follows the three stages:

1. A **router** (the fast model, structured output) prints which specialists it chose.
2. The chosen **specialists** run **in parallel**, each with a search tool restricted to its documents, and each prints its sub-question and findings.
3. A **synthesiser** merges the findings into one cited answer.

## Exercises

1. Add an `hr` specialist for the onboarding guide.
2. Add an evaluator-optimizer loop: a critic grades the final answer; if it fails, the synthesiser retries with the critique.
3. Compare cost and quality against the single agent of Day 16 on the eval set.
