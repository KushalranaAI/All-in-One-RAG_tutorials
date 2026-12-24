# Day 08 - Hybrid search: keywords + vectors

**Goal:** combine BM25 keyword search with dense vector search so you catch both *exact terms* and *meaning*.

Vector search finds text that means the same thing as the query. It is much weaker at finding text that contains the same string. A user who types `SEV1` or error `409` wants the chunk with that exact token, and an embedding model has compressed that token into a vector along with everything else in the passage. **Hybrid search** runs a keyword ranker and a vector ranker side by side and merges their result lists, so a chunk can be found either because it says the same thing or because it contains the same word.

## Why dense search alone isn't enough

**Dense retrieval** is the embedding search of Days 02 to 06: one vector per chunk, ranked by cosine similarity. Its strength is paraphrase, "money back" against "refund". Its weakness follows from the same compression. Exact identifiers such as error codes, region names like `ap-south`, product SKUs and function names carry little meaning the model could have learned, so two chunks that differ only in such a token get nearly the same vector. Rare words the model never saw in training are split into sub-word pieces and represented poorly. And short keyword-style queries give the model almost no context to embed.

**Sparse retrieval** scores a chunk by the query words it contains. It is called sparse because a text is represented as counts over the whole vocabulary, almost all of them zero. The standard scoring function is **BM25**. It is exact where dense search is vague and blind where dense search is strong: a chunk that says "refund" scores zero for the query "money back", because no word matches. The two fail on different queries, which is the argument for running both.

## BM25 in one formula

BM25 adds up, over each query term t, how informative the term is times how prominent it is in the document d:

```text
score(q, d) = Σ_t  IDF(t) · tf(t,d)·(k1+1) / (tf(t,d) + k1·(1 - b + b·|d|/avg|d|))
```

**IDF**, inverse document frequency, is large for terms that appear in few documents and small for terms that appear in most; `rag_common/retrieval.py` computes it as `ln(1 + (n - f + 0.5) / (f + 0.5))` for a term found in f of n documents. **tf** is the number of times the term occurs in this document. The fraction makes repeated occurrences count with diminishing returns: the parameter `k1` (1.5 here) sets how fast the gain flattens. The `|d| / avg|d|` part is length normalisation, controlled by `b` (0.75 here): a long document that mentions a term once is less about that term than a short one that mentions it once, so its score is reduced.

The whole implementation is about 30 lines. `BM25.__init__` tokenises every text with a lower-casing regular expression, counts terms, and precomputes the IDF table. `scores()` applies the formula to every document, and `search()` returns the top k with a score above zero.

## Worked example: BM25 by hand

Take three documents: d1 "error 409 conflicting deployment" (4 tokens), d2 "error 429 rate limit exceeded" (5 tokens) and d3 "refunds are available within 14 days" (6 tokens). The average length is 5. The query is "error 409". "error" appears in 2 of 3 documents, so its IDF is ln(1 + 1.5 / 2.5) = ln 1.6 = 0.470. "409" appears in 1 of 3, so its IDF is ln(1 + 2.5 / 1.5) = ln 2.667 = 0.981: the rarer term is worth about twice as much.

For d1 each query term occurs once (tf = 1) and the length term is 1.5 × (0.25 + 0.75 × 4/5) = 1.275, so each term contributes IDF × 2.5 / (1 + 1.275) = IDF × 1.099. The score is (0.470 + 0.981) × 1.099 = 1.594. For d2 only "error" matches, the length term is 1.5 × (0.25 + 0.75) = 1.5, and the score is 0.470 × 2.5 / 2.5 = 0.470. d3 matches nothing and scores 0. BM25 ranks d1 first by a factor of more than three, entirely because of the token "409".

## Fusing two rankings: Reciprocal Rank Fusion (RRF)

BM25 scores are unbounded sums and cosine similarities lie between -1 and 1, so adding them is meaningless without normalisation. **Reciprocal Rank Fusion** avoids the problem by discarding the scores and using only each document's position in each list:

```text
RRF(d) = Σ_rankers 1 / (60 + rank_r(d))
```

A document's fused score is the sum, over the rankers that returned it, of one over 60 plus its rank, where the best rank is 1. Suppose dense search returns [A, B, C] and BM25 returns [C, A, D]. A scores 1/61 + 1/62 = 0.03252. C scores 1/63 + 1/61 = 0.03227. B scores 1/62 = 0.01613 and D scores 1/63 = 0.01587. The fused order is A, C, B, D: documents found by both rankers come first, and among those the better combined position wins. The constant 60 flattens the curve so that rank 1 is not worth vastly more than rank 5. The alternative, weighted score fusion (`α·dense + (1-α)·bm25` after min-max normalisation), gives you a knob to favour one ranker and a parameter you must tune.

## What it costs and where it breaks

Hybrid search doubles the retrieval work: two indexes to build and keep in sync, two searches per query. BM25 is cheap, so latency rises little, but it brings its own configuration: tokenisation, stemming, stopwords, and the language of the text. The benefit also depends on the corpus. On the 32-chunk handbook, dense search already ranks the right chunk first for "error 409"; the gap opens on larger corpora where dozens of chunks are about error codes and only one contains the code you asked for.

Fusion is not guaranteed to help, and `hybrid.py` shows a case where it hurts. For "how do I get my money back", dense search returns three `refund_policy` chunks. BM25 returns `product_faq#4` ("How do I contact support?") first, because it matches the words "how", "do" and "I". RRF trusts both lists equally, so the fused top three keeps one refund chunk and adds two FAQ chunks. Removing stopwords from the tokeniser is only a partial repair: BM25 then matches the single word "back" in "back off exponentially", and that chunk still takes first place. RRF ignores how weak a match is; a rank of 1 is worth 1/61 whether the score was 10 or 0.1. The usual first mistake is to assume hybrid is better everywhere. Measure it on your questions (Day 14) and rerank the fused list (Day 09).

## In production

RRF comes from Cormack, Clarke and Büttcher, 2009, "Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods". They fixed the constant at 60 after pilot experiments and reported that the method, with no training and no tuning, beat the individual rankers it combined. Search engines adopted it largely unchanged: Elasticsearch's RRF uses a rank constant that defaults to 60.

Start with RRF at 60 and do not spend your first week tuning the constant. Spend it on the inputs: a tokeniser that handles your identifiers and language, and a candidate depth of 20 or more from each ranker, because a chunk that neither ranker returns cannot be fused into the result.

## Run it

```bash
python days/day-08-hybrid-search/hybrid.py
```

It prints the top 3 from dense, BM25 and hybrid for four queries. For "error 409" BM25 returns exactly one chunk, `api_rate_limits#3`, the only one containing the token. For "Mumbai region" hybrid keeps the regions FAQ first and adds a chunk BM25 found through the word "region". For "how do I get my money back", compare the three lists and find the two FAQ chunks that fusion let in.

## Exercises

1. Implement weighted fusion and sweep `α` from 0 to 1 using the Day 14 eval set.
2. Add stemming to `tokenize` (e.g. `nltk.PorterStemmer`). Does BM25 improve?
3. Try `rank_bm25.BM25Okapi` and check it ranks the same as ours.
