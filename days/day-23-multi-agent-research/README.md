# Day 23 - A multi-agent research system (orchestrator-workers + critic)

**Goal:** build the pattern behind "deep research" products: a lead agent that plans, delegates
research to sub-agents in parallel, writes a report, and revises it after critique.

A briefing question such as "should a startup choose Pro or Enterprise?" needs reading across pricing, limits, security and support, and a single agent that does all of it ends with a context full of raw passages, most of them no longer needed. The **orchestrator-workers** pattern from Day 22 handles this by dividing the labour: a lead agent decides what must be found out, workers do the reading in parallel and report back in a few lines each, and the lead writes from those reports. A separate critic then checks the draft. Today you build all three roles in about 100 lines.

## Architecture

There are three roles and each has a different model, prompt and view of the data. The **lead researcher** runs on the main model at high effort. Its system prompt lists the available documents and gives three instructions: break the question into focused sub-questions, call `delegate_research` once per sub-question in a single turn, and write the final report from the findings only, keeping the citations. It has exactly one tool, `delegate_research(task)`, and no search tool, so it cannot read a chunk even if it wanted to.

A **worker** is an `Agent` on the fast model at low effort with two tools: `search`, hybrid search over the handbook returning four passages, and `read_document`, which returns a whole file. Its prompt asks for a concise list of findings, each citing chunk ids like `[pricing#2]`, plus a note of anything it could not find. Every delegated task gets a fresh worker with an empty history. The **critic** is a single structured call that receives the question and the report and returns a `Review`: a boolean `passed` and a list of `issues` such as missing citations, unsupported claims or unanswered parts.

```text
                 ┌──────────── Lead researcher (main model) ─────────────┐
question ──────► │ 1. plan sub-questions                                 │
                 │ 2. delegate_research(sub-q) ×N  ──► workers (fast)    │──► draft
                 │    each worker: search → read → summarise w/ sources  │
                 └───────────────────────────────────────────────────────┘
draft ──► Critic (checks every claim has a citation, finds gaps) ──► revise (max 2 rounds) ──► report
```

## How the loop runs

`lead_research()` is the tool loop of Day 15 with one difference in how tool calls are executed. When the lead's response contains several `tool_use` blocks, the code does not run them one at a time. It submits all of them to a `ThreadPoolExecutor`, where each creates a worker and runs the delegated task to completion, and then returns every result in one `user` message, one `tool_result` per `tool_use_id`. The lead's next turn sees all findings at once and writes the report, or delegates again if something is missing.

The outer loop in `__main__` is the evaluator-optimizer. It calls `critique()` on the report. If the review passes, the report is printed. If not, `lead_research` is called again with a new prompt that contains the original question, the previous draft and the list of issues, so the lead can delegate only the research needed to close the gaps. There are at most two critic rounds. The bound matters: a critic can always find something to improve, and without a limit the system would never return.

## Why this works

The first reason is context separation. A worker that runs three searches reads about 12 passages, perhaps 2,500 tokens of raw text, and returns findings of about 150 tokens. The lead never sees the passages. With four workers it reads roughly 600 tokens of condensed, cited findings instead of 10,000 tokens of chunks, and its context stays focused on planning and writing. This is the same compression that makes a reranker useful, applied by a model that can also judge what was worth keeping.

The second is parallelism: four workers finish in about the time of the slowest, not the sum. The third is model choice. Research is mostly reading and extraction, which the fast model does well at a fraction of the cost, while planning and synthesis go to the stronger model. The fourth is the separate critic. A model asked to review its own draft in the same conversation tends to agree with it; a fresh call that sees only the question and the report has no investment in the draft and catches missing citations more reliably.

## Worked example: counting the work

Take the default question and suppose the lead delegates four sub-questions: plan prices and limits, security and compliance differences, backup and data retention, and support terms. The lead makes 2 calls, one to delegate and one to write. Each worker makes about 3 (a search, a second search or a document read, then its findings), so the workers make about 12 calls on the fast model. The critic makes 1. A run that passes review on the first round is therefore about 15 model calls.

If the critic fails the draft, the second round repeats the lead and whichever research it delegates, then the critic again: up to roughly 30 calls in total, and two failed rounds end with the last draft regardless. Compare with the single agent of Day 16, which answered a comparison in about 5 calls. The research team spends three to six times as many calls for a longer, checked, fully cited report. That is a reasonable price for a briefing someone will act on and a poor one for a lookup.

## Lessons from production multi-agent research systems

Most of what makes such a system work is in the delegation message. A worker starts with no history, so a task like "look into support" leaves it to guess the scope, the plans being compared and the expected output. The `delegate_research` tool's schema describes its one parameter as "Objective, what to look for, and the desired output format" for this reason, and the lead's prompt tells it to write self-contained sub-questions. Vague tasks produce duplicated work, where two workers research the same thing, and gaps, where none does.

The lead also needs an explicit rule for how much effort a question deserves, because left alone it will over-delegate. `LEAD_SYSTEM` states one: 1 sub-question for a plain fact, 3 to 5 for a comparison. Workers should return condensed findings with citations and never raw search dumps, since everything they return lands in the lead's context. And every loop needs a cap and a log: a round limit for the critic, a turn limit for each worker (12 by default in `Agent`), and a printed trace of what was delegated, because a wrong report can only be debugged by reading what each agent was asked and what it answered.

## What it costs and where it breaks

Cost scales with the number of workers and rounds, and the lead decides both at run time, so the bill per question varies widely. Latency is bounded by the slowest worker per round, but a two-round run still takes several model calls end to end. Failures are subtle. If the lead plans badly, no worker researches the missing angle and the report omits it without any error. If a worker returns a confident finding with a wrong citation, the lead has no way to check, since it cannot read the source. The critic in this script checks that claims carry citations and that the question is answered; it does not open the chunks either.

The first-time mistakes: letting the lead do its own searching as well, which refills its context with raw text; running workers in sequence when their tasks are independent; starting each revision from scratch instead of passing the draft and the issues; and omitting the critic's round limit. A fifth is using this design at all for questions a single retrieval answers.

## In production

Anthropic's engineering post "How we built our multi-agent research system" (2025) describes the same architecture at product scale: a lead agent that plans and spawns subagents, which search in parallel and return condensed results. On the team's internal research evaluation, a lead on its strongest model with subagents on a smaller one outperformed the single strongest model working alone by 90.2%. The post also reports the early failure this lesson warns about: given short instructions such as "research the semiconductor shortage", subagents misread the task or duplicated each other's work, until each delegation spelled out an objective, an output format, the tools and sources to use, and clear task boundaries.

Write the delegation prompt before you tune anything else, and read the delegated tasks in your logs. If you could not do the task from that text alone, neither can the worker.

## Run it

```bash
python days/day-23-multi-agent-research/research_team.py "Write a briefing for a startup deciding between the Pro and Enterprise plans."
```

The script prints how many tasks the lead delegates and the first 100 characters of each, then the critic's verdict and issues for each round, then the final report. Check that every factual sentence in the report carries a chunk id, and compare the delegated tasks with the four sub-questions assumed above.

## Exercises

1. Add a `web_search` server tool (`{"type": "web_search_20260209", "name": "web_search"}`) to the
   workers so they can compare Nimbus with public information.
2. Make the critic return structured output (`passed: bool, issues: list[str]`) - it already does; add
   a `score` and stop when it's ≥ 8.
3. Stream progress events to a UI (Day 27).
