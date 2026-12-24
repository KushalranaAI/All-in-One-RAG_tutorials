# Day 16 - Agentic RAG: retrieval as a tool

**Goal:** let Claude decide *when*, *what* and *how often* to search, instead of always retrieving once.

The pipeline of Day 06 retrieves exactly once, with the user's exact words, before the model has seen anything. That is wrong for a greeting, which needs no search, and wrong for "compare backup retention and support response times between Pro and Enterprise", which needs several searches about different things. **Agentic RAG** turns retrieval into a tool (Day 15). The model reads the question, decides whether to search and with what query, reads the results, and decides whether to search again or to answer.

## Classic RAG vs. agentic RAG

In classic RAG the control flow is fixed in your code: embed, search, prompt, generate. Its cost and latency are the same for every question, and that predictability is a real advantage. Its weakness is that the search happens before any reasoning. The query is whatever the user typed, there is one attempt, and if the top k misses a needed fact the model cannot ask for it. Questions that require two facts from two places, or a second lookup that depends on the first result (**multi-hop** questions), fail in a way no prompt can repair.

In agentic RAG the model owns the control flow. It writes its own queries, which are usually better search strings than the user's sentence, and it can issue several: one per side of a comparison, or a reformulation when the first results are weak. It can also skip retrieval for small talk, and it can choose between tools when there is more than one source. The price is that the number of model calls is no longer fixed.

| | Classic (Day 06) | Agentic |
| --- | --- | --- |
| Retrieval | always, once, with the raw question | zero or more times, with queries Claude writes |
| Multi-hop questions | often fail | search, read, search again |
| Small talk | wastes a retrieval | answers directly |
| Cost / latency | predictable, low | higher, variable |

## The tools

`agent.py` gives the model three tools, each covering a different way of reading a corpus. `list_documents()` takes no arguments and returns the seven document titles. It is a map: with it, the model knows what exists before it searches. `search_handbook(query)` runs the hybrid search of Day 08, dense and BM25 fused with RRF, and returns up to four passages, each preceded by its chunk id in brackets so the model can cite it. `read_document(title)` returns one whole file, for the case where snippets keep missing the detail. If the title does not exist, the function raises an error that lists the valid titles, and the tool loop passes that message back to the model as an error result.

The system prompt sets the policy the tools alone do not: always search before answering a factual question, search again with different words when results are weak, search each side of a comparison separately, cite chunk ids such as `[pricing#2]`, and say so when the handbook has no answer. The loop itself is `rag_common.run_tool_loop` from Day 15, which stops with an error after 12 model turns. Nothing else in the file is agent-specific; an agent here is a model, three functions and a loop.

## Worked example: where one search falls short

Take the script's default question. The answer needs three chunks: `security#3` (backups are kept 30 days on Pro and 90 on Enterprise), `pricing#2` (Pro has email support with a 24-hour first-response target) and `pricing#3` (Enterprise has 24/7 phone support with a 1-hour target for Severity 1). A single hybrid search with the whole question returns `security#3`, `product_faq#4`, `pricing#5` and `api_rate_limits#1`. The backup half is covered. The support half gets the FAQ entry on how to contact support, which names the channels and gives no response times.

Classic RAG would stop here and answer with half the comparison missing. An agent can continue, and this case shows why more than one kind of tool helps. A follow-up search for "support response time Pro plan" returns `product_faq#4` again, with rate-limit and trial chunks; neither pricing chunk appears. The search tool is not going to surface them. But `list_documents` shows a document titled `pricing`, and `read_document("pricing")` returns all 1,030 characters of it, about 260 tokens, with both response targets. A typical successful run is therefore four tool calls and five model turns. With roughly 250 tokens of system prompt and tool definitions and 230 tokens per search result, the five calls send about 3,650 input tokens in total, against about 315 for the single call of Day 06.

## When to use which

Use classic RAG where questions are single-hop and volume or latency matters: FAQ bots, support deflection, autocomplete-style lookups. One retrieval and one generation is cheaper and faster, and it is easier to evaluate, because the retrieved set is the same every time. Use agentic RAG where questions are comparisons, investigations or multi-hop, where there are several data sources to choose between (Day 21 onward), or where a wrong answer costs more than a slow one.

The two combine well. Run the classic pipeline first, and escalate to the agent only when a check says the retrieved context is insufficient; Day 17 builds that check. Most traffic then takes the cheap path, and the expensive path is spent on the questions that need it.

## What it costs and where it breaks

As the trace shows, an agentic answer can cost ten times the input tokens of a classic one, and the multiple varies per question. Latency is the sum of the model turns, so a five-turn answer takes several times as long before the user sees anything. Evaluation gets harder too: two runs of the same question may issue different queries and retrieve different chunks, so you grade the final answer and the set of evidence gathered, not a fixed top k.

The first-time mistakes: no limit on searches, so a question with no answer in the corpus burns the full turn budget on reformulations; tool results that are too long, which fills the context with chunks the model has already read; and a search tool whose description does not say what the corpus contains, so the model searches it for things that are not there. Engineers also assume an agent fixes weak retrieval. It does not. It retries a weak retriever more times, which helps only when a different query would have worked.

## In production

Yao et al., 2022, "ReAct: Synergizing Reasoning and Acting in Language Models", is the paper behind this loop. Their agent answered multi-hop questions with three actions against Wikipedia: search for a page, look up a string in it, and finish with an answer. On the HotpotQA benchmark the search loop by itself did not beat a model reasoning from memory; the best results came from combining the two and falling back from one to the other. Their error analysis found that uninformative search results were a frequent cause of failure, because they derailed the model's reasoning.

Do not expect an agent to be better by default. Measure it against your classic pipeline on the same questions, keep the cheap path for the questions it answers well, and invest in the quality of what the search tool returns.

## Run it

```bash
python days/day-16-agentic-rag/agent.py "Compare backup retention and support response times between Pro and Enterprise."
```

Watch the `-> tool(...)` lines. Each shows a tool call and its JSON input, and the last line reports the number of model turns. Note which queries the model writes, whether it reaches for `read_document`, and whether the final answer cites a chunk id for each of the four facts.

## Exercises

1. Add `max_searches`: after 5 searches, the tool returns "search budget exhausted, answer now".
2. Give the agent a second knowledge source (e.g. a `search_web` stub) and see how it chooses.
3. Log each run's number of tool calls and tokens; compare with Day 06 on the eval set.
