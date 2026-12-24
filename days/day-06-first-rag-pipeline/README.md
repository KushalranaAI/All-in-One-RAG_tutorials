# Day 06 - Your first end-to-end RAG pipeline

**Goal:** put Days 1-5 together into a working question-answering system over the handbook.

You have a loader, a chunker, an embedder and a vector store, and none of them answers a question alone. Today they are wired into one program: index the handbook once, then for each question retrieve the best chunks, build a prompt around them and call Claude. The whole thing is about 35 lines, and every later lesson changes exactly one of its steps, so learn where each step lives.

## The pipeline

The program has two paths. The **indexing** path runs once in `RAG.__init__`: `build_handbook_index()` calls `load_directory` on the seven handbook files, cuts each with `chunk_by_headings` at a maximum of 800 characters, embeds the resulting 32 chunks and adds them to a `SimpleVectorStore`. The **query** path runs in `RAG.answer` for every question and has three steps, traditionally named retrieve, augment and generate.

```text
INDEX (once)      load_directory ─► chunk_by_headings ─► embed ─► SimpleVectorStore
QUERY (per ask)   question ─► embed ─► top-k search ─► build prompt with sources ─► Claude ─► answer [1][2]
```

Retrieve embeds the question with the same model that embedded the chunks and returns the k = 4 nearest as `Hit` objects (text, metadata, score). Augment is string formatting: `rag_user_prompt` wraps each hit in a numbered `<source id="1" title="security">` tag and appends the question. Generate sends that prompt with the `RAG_SYSTEM` instructions, which say to answer only from the sources, to cite them as `[1]`, and to reply "I don't know based on the provided documents." when they do not contain the answer.

```python
hits = store.search(question, k=4)                  # retrieve
prompt = rag_user_prompt(question, hits)            # augment
answer = ask(prompt, system=RAG_SYSTEM)             # generate
```

## Worked example: one question, traced

Follow "Which plan includes SSO?" through the code with the MiniLM embedder. The search returns `security#2` (the Authentication section) at 0.480, `product_faq#3` (free trial) at 0.370, `pricing#5` (discounts) at 0.302 and `security#0` (certifications) at 0.284. Only the first contains the answer: "SSO via SAML 2.0 is available on Enterprise." The other three are there because they mention plans; the retriever always returns k chunks, whether or not k relevant ones exist.

The assembled user prompt is 970 characters, about 240 tokens, and the system prompt adds 303 characters, about 75 tokens. So the request costs roughly 315 input tokens, against about 1,500 for the entire handbook. The expected answer is "The Enterprise plan includes SSO (via SAML 2.0) [1]." Notice what did not get retrieved: `pricing#3`, the Enterprise plan section that lists "SSO (SAML)" in its feature list, ranks fifth and misses the cut. The answer is still right because another chunk carried the fact. With k = 1 the system would depend entirely on which of the two ranked first.

## Decisions you made (and will revisit)

A pipeline that works hides the fact that each of its settings was a choice, made here by default and not by measurement. The chunk size of 800 characters by heading determines what a single hit can contain. The retriever is dense cosine similarity only, so it is weak on exact strings such as an error code. k = 4 is a guess at how many chunks are needed for one answer. The prompt format and the refusal sentence decide how the model treats thin evidence.

None of these is right in general. Each has a later lesson that replaces the guess with a better mechanism, and Day 14 gives you the evaluation set that tells you whether a change helped. Until then, change one setting at a time and keep a list of the questions you tested, because two changes at once cannot be told apart.

| Knob | Today | Revisit on |
| --- | --- | --- |
| chunk size | 800 chars, by heading | Day 12, 13 |
| retriever | dense cosine only | Day 08 (hybrid), 09 (rerank), 10 (query rewriting) |
| k | 4 | Day 14 (measure it) |
| prompt | numbered sources + cite rule | Day 07 |
| answer when unsure | "I don't know" | Day 17 (self-correcting) |

## What it costs and where it breaks

Per question, the pipeline makes one embedding call for the query, one similarity search and one LLM call. On this corpus the first two take milliseconds and the model call takes seconds, so generation dominates latency and input tokens dominate cost. At index time the cost is one embedding per chunk. `rag.py` rebuilds the index every time the process starts, which is acceptable for 32 chunks and not for a million: a real system builds once, saves the index (Day 05) and loads it at startup.

The pipeline fails in three distinct places, and the fix differs for each. If the right chunk is not among the hits, the failure is in retrieval, and no prompt can repair it. If the right chunk is there and the answer is wrong or unsupported, the failure is in generation. If the question has no answer in the corpus, the retriever still returns four chunks: for "What's the CEO's name?" the best hit scores 0.272, and only the refusal rule in the prompt stands between those chunks and an invented name. Engineers new to RAG read the final answer only. Run with `--show-sources` and read the hits first.

A fourth failure is specific to this script and worth fixing before anything else: it has no memory between questions. Ask "Which plan includes SSO?" and then "how much does it cost?", and the second question is embedded on its own, with nothing to say what "it" refers to. Each call to `answer` is independent by design here; conversational retrieval is Day 24.

## In production

Liu et al., 2023, "Lost in the Middle: How Language Models Use Long Contexts", placed the one document containing the answer at different positions among 10, 20 or 30 retrieved documents. Accuracy was highest when the answer was at the start or the end of the context and dropped when it sat in the middle, a U-shaped curve, and adding more documents did not reliably help.

The lesson for k is that more is not safer. Each extra chunk adds tokens and another place for the relevant passage to be overlooked. Keep k small, improve the ranking so the right chunk is near the top (Days 08 and 09), and measure before raising it.

## Run it

```bash
python days/day-06-first-rag-pipeline/rag.py "Which plan includes SSO?"
python days/day-06-first-rag-pipeline/rag.py            # interactive mode
python days/day-06-first-rag-pipeline/rag.py --show-sources "What is the SEV1 response process?"
```

`--show-sources` prints the rank, score and chunk id of each hit before the answer, and `-k` changes how many chunks are retrieved. Three questions are worth trying in interactive mode, each for a different reason:

- "Can I get a refund on an annual plan after 45 days?" needs `refund_policy` and a small inference: the policy says a prorated refund is available within the first 60 days.
- "How long are backups kept on Pro?" needs `security`, where one sentence lists three plans.
- "What's the CEO's name?" is not in the documents, so the correct output is the refusal sentence.

## Exercises

1. Change `k` to 1 and to 10. Which questions break?
2. Print the full prompt that is sent to Claude. How many tokens is it?
3. Add a `--doc` flag that restricts retrieval to one document using `where=`.
