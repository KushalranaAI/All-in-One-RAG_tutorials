# Day 01 - What is RAG and why does it exist?

**Goal:** understand the problem RAG solves and make your first Claude API call.

A language model answers from what it saw in training, and your company's refund policy was not in it. **Retrieval-Augmented Generation (RAG)** fixes that at request time: search your documents for the passages that bear on the question, put them in the prompt, and tell the model to answer from them. The model's weights never change. What changes is what the model reads before it answers.

## The problem

A **large language model (LLM)** such as Claude is a network trained to continue text, and everything it knows was compressed into its weights at training time. Three kinds of knowledge are therefore missing. Private documents (pricing, policies, runbooks) were never in the training set. Anything after the **training cutoff**, the date the training data ends, did not exist yet. Facts that change weekly, such as stock levels, prices or open tickets, are stale even if the model once saw them.

Ask about any of these and the model does one of two things. It says it does not know, which is the good outcome. Or it produces a **hallucination**: fluent, confident text that no source supports. The failure is hard to catch because a wrong answer looks the same as a right one. "Refunds are available within 30 days" reads as plausibly as the true "14 days", and nothing in the response marks it as a guess. A support bot that does this quotes rules the company does not have.

## The idea: Retrieval-Augmented Generation

RAG splits the job in two. A **retriever** is a search component: given the question, it returns the few passages of your documents most likely to contain the answer. The LLM then reads those passages together with the question and writes the reply, under an instruction to use nothing else and to name the passage each claim came from. A model that reads the right paragraph does not need to have memorised it, and an answer tied to a named source can be checked by a person.

The work happens in two phases with different cost profiles. **Indexing** runs offline, once per document and again when a document changes: load the files, cut them into **chunks** (passages of a few hundred words), turn each chunk into an **embedding** (a vector of numbers that represents its meaning, Day 02), and store the vectors in a **vector database**. **Querying** runs online for every question: embed the question with the same model, fetch the **top-k** chunks (the k nearest vectors, typically 3 to 10), build the prompt, and call the LLM.

```
             ┌──────────────┐   top-k chunks   ┌──────────────┐
question ───►│  Retriever   │─────────────────►│     LLM      │───► grounded answer
             │ (search your │                  │ (reads the   │     with citations
             │  documents)  │                  │  sources)    │
             └──────────────┘                  └──────────────┘
```

| Phase | When | Steps |
|-------|------|-------|
| **Indexing** (offline) | once, or when docs change | load → chunk → embed → store in a vector DB |
| **Querying** (online)  | every question | embed question → retrieve top-k chunks → prompt the LLM → answer |

You build each box over the next six days, then improve one box at a time in weeks 2 to 4.

## Worked example: the prompt with and without retrieval

Token counts decide whether you need a retriever at all, so compute them. A **token** is the unit a model reads and bills by; for English prose one token is roughly 3 to 4 characters, depending on the tokenizer. The sample handbook in `data/company_handbook` has 7 files and about 6,100 characters, so at 4 characters per token it is about 1,500 tokens. Pasting all of it into every prompt is fine: there is no retriever to build and nothing to tune.

Now scale the corpus to 2,000 pages of the same size, about 870 characters or 220 tokens each. The whole corpus is 2,000 × 220 = 440,000 tokens. Sending it with every question means paying for 440,000 input tokens per request and waiting for the model to read them. With retrieval at k = 4 and chunks capped at 800 characters (200 tokens), the sources take at most 4 × 200 = 800 tokens. Add about 100 for the system prompt and the question, and the request is 900 tokens: 440,000 / 900 ≈ 490 times fewer input tokens per question. At 20,000 pages the corpus is 4.4 million tokens and no longer fits in a context window at all, while the retrieved prompt is still 900 tokens.

## RAG vs. alternatives

There are two other ways to give a model your knowledge, and each is the right choice somewhere. **Prompt stuffing** pastes every document into every request. It needs no retriever, and it cannot miss a passage because nothing is filtered out. It stops working when the corpus outgrows the context window, and before that point cost and latency grow linearly with corpus size, as the worked example showed. **Fine-tuning** continues training the model on your data. It changes how the model writes (tone, format, a narrow skill), but it is a poor way to add facts: an update to the refund policy means another training run, and the model still cannot say which document a claim came from.

Use stuffing as the baseline while the corpus fits comfortably in the context window. Current Claude models accept on the order of a million tokens, so this covers more cases than most teams expect. Move to RAG when the corpus is larger than you want to pay for on every request, when documents change often, or when answers must cite their sources.

| Approach | Good for | Weak at |
|----------|----------|---------|
| Prompt stuffing (paste all docs) | a few small docs | cost and latency grow with every doc; context limits |
| Fine-tuning | style, format, narrow skills | adding *facts*; updating data means retraining |
| **RAG** | large, private, changing knowledge | needs a good retriever |

## The API call, part by part

Every lesson in this course ends in the same request, so read it closely once. `client.messages.create(model=..., max_tokens=..., messages=[...])` sends one request and returns one response. The API keeps no state between calls, so anything the model should know must be in this request. `messages` is the conversation as a list of `{"role", "content"}` items. `system=` carries instructions that frame the whole exchange; in `hello_claude.py` it holds the rule "answer only from the context, and say you don't know if the answer is not there". `max_tokens` is a hard cap on the length of the reply, not a target.

The response is not a string. `response.content` is a list of typed blocks, and the script joins the ones where `block.type == "text"`; later lessons add tool-call blocks to the same list. `response.usage` reports `input_tokens` and `output_tokens`, the two numbers the bill is computed from. `output_config={"effort": "low"}` tells the model how much reasoning to spend before it answers. A lookup question with the source already in the prompt needs little, so the script asks for the lowest setting and gets a faster, cheaper reply.

## What it costs and where it breaks

RAG moves the hard part from the model to the search. If the retriever returns the wrong four chunks, the model either says it does not know or, with a weak prompt, answers from a passage that is only close in topic. The quality ceiling of the whole system is therefore retrieval **recall**: the fraction of questions for which the passage containing the answer is among the chunks retrieved. You also now own an index. Documents must be re-chunked and re-embedded when they change, and a stale index produces confident answers from last quarter's policy. The added latency is small by comparison: a search over a small index takes milliseconds, and the model call takes seconds.

Three mistakes are common in the first week. The first is to blame the model: when an answer is wrong, print the retrieved chunks before you touch the prompt, because the first thing to rule out is that the answer was never retrieved. The second is to leave out the refusal rule. Without "say you don't know", a model given irrelevant context tends to fill the gap from general knowledge, which is the hallucination you set out to remove. The third is to build a retriever for a twenty-page corpus that fits in the prompt.

## In production

The name comes from Lewis et al., 2020, "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks". Their system paired a dense retriever over a Wikipedia index of about 21 million passages with a sequence-to-sequence generator. One experiment explains why the design spread: they replaced the Wikipedia index with one built from a dump two years older, without retraining the model, and the answers to questions about facts that had changed in between followed the index.

That is the property to protect in your own system. Treat the index as the place where knowledge lives and is updated, and the model as a reader you can replace. When a document changes, re-index it; do not reach for fine-tuning.

## Run it
```bash
pip install -r requirements.txt && pip install -e .   # once, from the repo root
export ANTHROPIC_API_KEY=sk-ant-...                    # or put it in .env
python days/day-01-what-is-rag/hello_claude.py
```
The script asks one question, "How many days do I have to get a refund on a monthly Nimbus Cloud plan?", three ways, and prints the token counts for each call:
1. **No context.** Claude cannot know a fictional company's refund window, so the correct reply is "I don't know".
2. **Wrong context** (`security.md`). The prompt is longer but the answer is still not in it, so the model should refuse, not guess.
3. **Right context** (`refund_policy.md`). The reply is "14 days" and names the document. That is RAG with the retriever replaced by a hard-coded file.

## Exercises
1. Change the question to something about pricing and paste `pricing.md` as context.
2. Remove the "say I don't know" rule from the system prompt. Does the no-context answer change?
3. Print `response.usage` and note input vs. output tokens - you'll care about this on Day 28.
