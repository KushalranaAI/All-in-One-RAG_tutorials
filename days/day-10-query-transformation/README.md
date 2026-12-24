# Day 10 - Query transformation: multi-query, HyDE, decomposition

**Goal:** fix bad queries *before* retrieval. Users write short, vague or compound questions; your
documents are written differently.

Every retriever so far embeds the user's question exactly as typed. That works when the question resembles the text that answers it. Often it does not: the question is three words, or it uses different vocabulary from the documents, or it is two questions joined by "and". **Query transformation** puts one model call in front of retrieval that rewrites the question into one or more search queries better suited to the index. The documents and the index stay as they are.

## Techniques

The techniques differ in which mismatch they repair. **Rewriting** cleans up input: "pls how cancel??" becomes "How do I cancel my subscription?". **Multi-query** attacks vocabulary mismatch. The model writes three to five paraphrases of the question, each is searched separately, and the result lists are fused with Reciprocal Rank Fusion (Day 08). A chunk that only one phrasing reaches still enters the candidates, and a chunk that several phrasings reach rises to the top.

**HyDE**, Hypothetical Document Embeddings, attacks a different gap: questions and answers are different kinds of text. A question is short and interrogative; the chunk that answers it is declarative and full of specifics. HyDE asks the model to write a plausible answer passage, with invented details, and embeds that passage instead of the question. The fake passage is wrong in its facts and right in its shape and vocabulary, so it lands near real passages on the topic. **Decomposition** handles compound questions by splitting them into standalone sub-questions and retrieving for each. **Step-back** prompting asks a more general question first ("What is the refund policy?") to fetch the governing rule for a very specific case. **Conversational rewriting** turns a follow-up like "what about Pro?" into a standalone question using the chat history (Day 24).

| Technique | Idea | Helps when |
| --- | --- | --- |
| **Rewrite** | clean up the question | messy chat input |
| **Multi-query** | generate 3-5 paraphrases, retrieve for each, fuse with RRF | vocabulary mismatch |
| **HyDE** | ask the LLM to write a hypothetical answer, embed that instead of the question | questions look nothing like answers |
| **Decomposition** | split a compound question into sub-questions, retrieve for each | "Compare X and Y", multi-hop |
| **Step-back** | ask a more general question first | very specific questions |
| **Conversational rewrite** | make "what about Pro?" standalone using chat history (Day 24) | multi-turn chat |

## How the code does it

`query_transform.py` implements three of these in under 20 lines each. `multi_query` and `decompose` call `rag_common.parse` with a Pydantic model `Queries` that has one field, a list of strings, so the model's reply arrives as a validated list and not as text to split. `multi_query` puts the original question first in the list it returns, which matters: if the paraphrases drift, the user's own wording is still searched. `hyde` is a plain `ask` call for a three or four sentence help-centre passage, with the instruction "Invent plausible details; it is only used for search."

All three use `FAST_MODEL`, the small Claude model, because the task is short and a reply of a few dozen tokens is enough. `fused_search` then runs `store.search(q, k=10)` for every query, collects the chunk ids of each result list, and passes the lists to `reciprocal_rank_fusion`. It is the same fusion function as Day 08, applied to several queries against one retriever instead of one query against two retrievers.

## Worked example: when fusion is the wrong merge

The script's question is "Is the Pro plan worth it for a student team that needs long backups and fast API access?". Four facts are needed: the Pro price (`pricing#2`), the student discount (`pricing#5`), backup retention (`security#3`) and the Pro rate limit (`api_rate_limits#1`). Plain retrieval with MiniLM returns `product_faq#3`, `pricing#5`, `security#3` and `api_rate_limits#2` at k = 4: two of the four, plus the free-trial FAQ and the wrong rate-limit section.

Suppose decomposition returns four sub-questions: "What does the Pro plan cost?", "Is there a student discount?", "How long are backups kept on the Pro plan?" and "What are the API rate limits on the Pro plan?". Searched separately, the backup question ranks `security#3` first and the rate-limit question ranks `api_rate_limits#1` first. Now fuse the four lists with RRF. `product_faq#3`, the free-trial chunk, appears in all four lists at ranks 1, 2, 3 and 4, so it scores 1/61 + 1/62 + 1/63 + 1/64 = 0.0640 and comes first. `security#3` appears in one list at rank 1 and scores 1/61 = 0.0164, which places it 12th of 21, outside the top 6 the script keeps.

RRF rewards agreement between lists. That is the right signal for multi-query, where every list answers the same need. It is the wrong signal for decomposition, where each list answers a different need and the chunk you want is by design absent from the others. Taking the top 2 of each sub-question instead gives `pricing#5`, `security#3` and `api_rate_limits#1` among six chunks. The Pro price chunk is still missing, because it ranks fourth for its own sub-question, which is a ranking problem for Day 09 and not a query problem.

## What it costs and where it breaks

Every technique here adds one model call before retrieval starts, and the user waits for it. Multi-query and decomposition also multiply the searches: n queries mean n embedding calls and n index lookups, which is cheap against a local index and adds up against a hosted one. The transformed query can be worse than the original. A paraphrase can drop the one identifier that mattered, and a HyDE passage about a topic the model knows nothing about (your internal product names, for instance) contains confident wrong specifics that pull retrieval toward the wrong chunks.

The first-time mistakes follow from applying a technique everywhere. Decomposing a simple question produces sub-questions that retrieve noise. Using HyDE for a lookup of an exact code or SKU replaces a precise query with a vague paragraph. Dropping the original question from the fusion removes the only query the user actually wrote. And adding all six techniques at once makes it impossible to say which one helped, so add one, measure it with the Day 14 harness, and keep it only if the numbers move.

## In production

HyDE comes from Gao et al., 2022, "Precise Zero-Shot Dense Retrieval without Relevance Labels". They generated a hypothetical document with an instruction-following language model and embedded it with Contriever, an encoder trained without relevance labels. Their argument for why invented facts do not ruin the search is that the encoder's fixed-size vector acts as a lossy filter: it keeps the topic and phrasing of the passage and loses most of the false detail. HyDE clearly outperformed the same encoder used on the raw query.

The gain was measured on a retriever with no task-specific training, which is where the query-document gap is widest. With a strong retrieval-tuned embedding model the gain is smaller, so test HyDE against your own baseline before paying a model call per query for it.

## Run it

```bash
python days/day-10-query-transformation/query_transform.py
```

It prints what plain retrieval finds for the compound question, then the generated queries and fused results for multi-query, the first 150 characters of the HyDE passage with its hits, and the sub-questions from decomposition with their fused top 6. Check the last list against the four chunks named above and count how many of them survived the fusion.

## Exercises

1. Combine HyDE + original query in one RRF fusion.
2. Add a router: decide with one LLM call whether a question needs decomposition at all.
3. Evaluate each technique with the Day 14 harness - which wins on *your* data?
