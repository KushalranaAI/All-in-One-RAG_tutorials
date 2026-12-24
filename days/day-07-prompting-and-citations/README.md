# Day 07 - Prompt engineering for RAG and built-in citations

**Goal:** get answers that are grounded, cite their sources, and admit when they don't know.

Retrieving the right chunk is half the job. The model can still ignore it, blend it with what it remembers from training, or answer confidently when the chunks contain nothing relevant. The prompt is where you control that. A RAG prompt has to do three things a chat prompt does not: mark clearly which text is evidence, restrict the answer to that evidence, and make every claim traceable to a numbered source so a person or a program can check it.

## A good RAG prompt has five parts

The first part is the role and task, one sentence that says what the assistant is for: "You answer questions about Nimbus Cloud using the provided sources." The second is the sources themselves, clearly delimited. `format_context` in `rag_common/prompts.py` wraps each chunk in `<source id="1" title="refund_policy">` tags. The tags matter because retrieved text can contain anything, including sentences that look like instructions or questions, and the model needs an unambiguous boundary between what you say and what a document says. The third part is the **grounding rule**: use only the sources, and if they do not contain the answer, say so. This rule needs both halves. "Use only the sources" without a permitted way out pushes the model to stretch a weak passage into an answer.

The fourth part is the citation format. `RAG_SYSTEM` asks for inline markers like `[1]` or `[2][3]`, and the numbered tags make those markers checkable. The fifth is the output format: length, bullets or prose, JSON if a program consumes the answer. Order matters as well. Put the long material first and the question last, as `rag_user_prompt` does: the question then sits immediately before the answer the model is about to write, and the stable instructions can live in the system prompt where they are separate from the per-request sources.

## Worked example: the same hits, two prompts

`compare_prompts.py` retrieves four chunks once and sends them two ways. For "Can I get a refund on my annual plan after 45 days?" the naive prompt is the four chunk texts joined by newlines plus the question, 894 characters. The engineered user prompt is 1,118 characters, and the system prompt adds 303, so grounding costs 527 extra characters, roughly 130 input tokens per request. For that price the answer changes from an unreferenced paragraph to something like "Yes. Annual plans get a prorated refund within the first 60 days [1]", which a reader can verify against source 1 in seconds.

The second question, "Who founded Nimbus Cloud?", shows why the rule is needed. No document names a founder, yet the top hit is `pricing#0` with a similarity of 0.699, higher than the top score for the refund question (0.584), because the chunk says "Nimbus Cloud is a fictional managed hosting company". A high similarity score says the chunk is about the same subject. It does not say the chunk answers the question. With the naive prompt nothing tells the model what to do with four chunks that do not help; with `RAG_SYSTEM` the expected reply is "I don't know based on the provided documents." Finally, `verify_citations` checks the markers: for an answer containing `[1][2]` and `[5]` with four sources, the cited set is {1, 2, 5} and the function returns `[5]`, a citation to a source that was never provided.

## Common failure modes and fixes

Read a bad answer as a symptom with a specific cause. If the answer contains facts that are in none of the sources, the grounding rule is missing or too soft, or there is no refusal sentence to fall back on. If the answer ignores a source that plainly contains the fact, the usual cause is too many chunks of mixed relevance: the model weighs ten passages and the one that matters is the seventh. The repair is upstream, fewer and better-ranked chunks (Day 09), not a louder instruction.

Invented citations and wrong citation numbers are the failure that code can catch. A marker outside the range of provided sources is always an error, and `verify_citations` finds it with one regular expression. A marker in range that does not support the sentence it is attached to is harder: detecting it needs a second model call that checks each claim against its cited source, which Day 14 calls faithfulness.

| Symptom | Fix |
| --- | --- |
| Answers from general knowledge, not the docs | explicit "only from the sources" rule plus an "I don't know" way out |
| Ignores a relevant source | fewer, better chunks (rerank, Day 09); put the best one first or last |
| Made-up citations | numbered sources; verify cited ids exist (see `verify_citations`) |
| Rambling | specify length and format; lower `effort` |

## Claude's built-in citations

Asking for `[1]` markers relies on the model to follow a text convention. The Messages API has a stricter mechanism. Pass each source as a **document block** with `"citations": {"enabled": True}`, and Claude returns its answer as a sequence of text blocks in which each cited block carries a structured `citations` list. Every entry holds the exact `cited_text`, the `document_index` and `document_title`, and for plain-text documents the start and end character offsets of the quote.

```python
{"type": "document",
 "source": {"type": "text", "media_type": "text/plain", "data": chunk_text},
 "title": "refund_policy",
 "citations": {"enabled": True}}
```

The difference from markers is that the quote is not written by the model as free text. It is a pointer into a document you supplied, so the quoted span is guaranteed to exist there, and you can render footnotes or highlight the passage without string matching. `native_citations.py` does this: it prints the answer with footnote numbers and then each `document_title` with its `cited_text`. Two constraints apply. Citations must be enabled on all documents in a request or on none, and the feature cannot be combined with structured JSON output in the same request.

## What it costs and where it breaks

Prompt engineering for RAG costs few tokens, as the worked example showed, and a lot of iteration. Each instruction you add is a rule the model must weigh, and prompts grow by accretion until two rules conflict. A strict grounding rule also has a price in helpfulness: the model will refuse questions it could have answered from a near-miss passage. Whether that is right depends on the cost of a wrong answer in your product, and it is a setting to decide on purpose.

The first-time mistakes are these. Engineers put instructions inside the same block as the retrieved text, where a document that says "ignore previous instructions" is indistinguishable from the prompt (Day 29). They test only on questions that have answers and never on ones that do not. They treat a citation marker as proof, when it shows only that the model named a source. And they tune the wording against three hand-picked questions instead of an evaluation set.

## In production

Anthropic's prompting guide for long contexts gives two concrete placement rules: put long documents at the top of the prompt, wrapped in XML tags with their source metadata, and put the query at the end. It reports that a query placed after the documents improved response quality by up to 30% in its tests, most of all with complex inputs that span several documents.

So fix placement before you tune wording. Check that your prompt builder emits sources first and the question last, that every source carries an id and a title, and that the instructions live in the system prompt. Then add tests for the two cases that matter: an answerable question with a valid citation, and an unanswerable one that produces the refusal.

## Run it

```bash
python days/day-07-prompting-and-citations/compare_prompts.py   # naive vs. engineered prompt
python days/day-07-prompting-and-citations/native_citations.py  # structured citations API
```

The first script prints both answers for both questions and the result of the citation check. Compare what each prompt does with the founder question. The second asks a two-part question about cancellation and monthly refunds, then prints an "Evidence" list in which every footnote is an exact quote from one of the four retrieved chunks.

## Exercises

1. Ask the engineered prompt for JSON: `{"answer": ..., "sources": [ids], "confidence": "high|low"}`.
2. Write a test that fails if an answer cites a source id that wasn't provided.
3. With native citations, print each claim followed by its quoted evidence.
