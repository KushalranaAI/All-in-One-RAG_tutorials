# Day 17 - Corrective RAG and Self-RAG: pipelines that check themselves

**Goal:** detect bad retrieval and ungrounded answers *at runtime*, and fix them automatically.

Day 14 measured failures offline, on a test set, after the fact. A user's question at 3 pm is not in the test set, and the pipeline of Day 06 will answer it the same way whether retrieval found the right chunk or four irrelevant ones. **Corrective RAG** adds checks inside the request: a grader that inspects the retrieved chunks before the answer is written, and a second grader that inspects the answer before it is returned. Each check has a repair attached, so a bad retrieval triggers a new search and an unsupported answer triggers a stricter rewrite.

## Where RAG goes wrong

There are two failure points, and they need different checks. The first is a **retrieval miss**: the top k does not contain the answer. The retriever cannot signal this, because it always returns k chunks and their similarity scores are not calibrated; a top score of 0.41 can be the right chunk for a colloquially worded question, and 0.70 can be a chunk that only shares a name with the query (Day 07). Given irrelevant context, the model either refuses, which is acceptable, or constructs an answer from whatever is nearby, which is not.

The second is an ungrounded answer: the chunks were right, and the answer still contains a claim they do not support. The usual causes are the model completing a pattern from general knowledge ("refunds are processed within 5-7 business days, typically by bank transfer", where only the first half is in the source) or merging conditions from two chunks that apply to different plans. Neither failure raises an error. Both are detectable by a model that is asked one narrow question about the evidence.

## Corrective RAG (CRAG)

The first check runs between retrieval and generation. `grade()` shows the fast model the question and the numbered sources and asks which source ids contain information that helps, and what is still missing. The reply is a `ChunkGrades` object: a list of relevant ids and a `missing` string. Two things happen with it. Chunks that were not marked relevant are dropped, so the generator reads less noise. And if nothing is relevant, or something is missing, the pipeline does not generate; it calls `rewrite()`, which asks for a better search query in "formal, document-style vocabulary" given what was missing, and retrieves again.

```text
retrieve ─► grade each chunk (relevant?) ─┬─ enough relevant ─► generate
                                         └─ not enough ─► rewrite query / other source ─► retrieve again
```

The rewrite targets the commonest cause of a miss: the user's vocabulary. "Can I get cash back for the yearly plan?" and "annual plan refund policy" ask for the same chunk, and the second is closer to how the handbook is written. In a system with more than one source, the "not enough" branch can also switch source, for example to a web search, instead of rephrasing.

## Self-RAG style self-check

The second check runs after generation. `check()` gives the fast model the sources and the answer and asks it to list any claims the sources do not support; the reply is a `Groundedness` object with the list and a boolean. If the answer is grounded, it is returned. If not, the script generates once more with a stricter system prompt that appends "Remove anything not explicitly stated in the sources:" followed by the offending claims. The regenerated answer is not checked a second time, so the cost stays bounded.

```text
generate ─► "is every claim supported by the sources?" ─┬─ yes ─► return
                                                        └─ no  ─► regenerate strictly / say "I don't know"
```

This is the faithfulness metric of Day 14 moved from the test bench into the request path. Both graders are structured calls to `FAST_MODEL` through `parse()`, with a Pydantic schema per verdict. They are cheap because the task is narrow: the grader does not need to know the answer, only whether a given text supports a given claim.

## The state machine in `crag.py`

`corrective_rag()` is the whole control flow, and it is worth reading as a state machine with three states: retrieving, generating and checking.

```text
for attempt in 1..3:
    chunks   = retrieve(query)
    grades   = grade(question, chunks)
    relevant = chunks marked relevant
    if relevant and nothing missing: break
    query    = rewrite(question, grades.missing)
if no relevant chunks: return "I couldn't find this in the handbook."
answer = generate(question, relevant)
if not grounded(answer, relevant): answer = generate(..., strict=True)
```

Note two details. The grader always judges against the original `question`, while the search uses the rewritten `query`; if you graded against the rewritten query, a rewrite that drifted off topic would grade its own results as relevant. And the loop has a fixed bound of three attempts with an explicit refusal at the end. Graph frameworks such as LangGraph express the same thing as nodes and conditional edges, which helps when the graph grows; at this size it is a `for` loop and two `if` statements.

## Worked example: counting the calls

Run the two commands below and count model calls. For "my bill went wrong, can I get cash back for the yearly plan?", the first search already ranks `refund_policy#1` first, at a similarity of 0.412 (the formal phrasing "annual plan refund policy" would score 0.634 on the same chunk). If the grader marks it relevant with nothing missing, the path is one grade, one generation and one check: 3 model calls where Day 06 made 1, two of them on the fast model.

For "What is the office address in Berlin?", the best chunk scores 0.209 and is about remote work. The grader finds nothing relevant, the query is rewritten, and the same happens twice more. The path is three grades and three rewrites, 6 fast calls and no generation, ending in the refusal. The worst case is a question that fails the first two gradings, passes the third and then fails the groundedness check: 3 grades, 2 rewrites, 1 generation, 1 check and 1 regeneration, 8 calls. The script also rewrites after a failed third attempt, a wasted call you can remove.

## What it costs and where it breaks

Self-correction multiplies calls and latency: 3 calls in the best case, 8 or 9 in the worst, executed in sequence, so the user of a hard question waits longest. The graders add their own errors. A grader that marks a relevant chunk irrelevant throws away the answer; one that always reports something `missing` forces all three attempts on every question, because the loop exits only when `missing` is empty. Measure the graders like any classifier, on labelled examples, before trusting them.

The first-time mistakes: an unbounded retry loop; using the strongest model for grading when the narrow task does not need it; regenerating with the same prompt and expecting a different result, instead of telling the model which claims to remove; and treating the pattern as a substitute for a better retriever. If the grader triggers a rewrite on most questions, the first-stage retrieval is the problem.

## In production

The two names come from two papers. Yan et al., 2024, "Corrective Retrieval Augmented Generation", trained a lightweight retrieval evaluator that scores the retrieved documents and triggers one of three actions, labelled correct, incorrect and ambiguous; on "incorrect" the system discards the documents and falls back to web search. Asai et al., 2023, "Self-RAG", went further and trained the generator itself to emit special reflection tokens that say whether to retrieve, whether a passage is relevant and whether the output is supported.

Both trained a model for the grading. This lesson uses a prompt and a general model instead, which is quicker to build and slower per request. Log how often each branch fires; if the graders run on every request at volume, a small trained classifier is the next step.

## Run it

```bash
python days/day-17-corrective-rag/crag.py "my bill went wrong, can I get cash back for the yearly plan?"
python days/day-17-corrective-rag/crag.py "What is the office address in Berlin?"   # not in the docs
```

Each attempt prints the query used and how many of the four chunks were graded relevant, and the self-check prints its verdict with any unsupported claims. Compare the query on each attempt of the second command to see what the rewriter tries.

## Exercises

1. Add a web-search fallback (Claude's server-side `web_search` tool) when the handbook fails twice.
2. Track how often each branch runs on the eval set. Is the extra cost worth it?
3. Return a `confidence` field to the user based on the grader results.
