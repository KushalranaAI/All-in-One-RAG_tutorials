# Day 02 - Embeddings and semantic similarity

**Goal:** understand how text becomes vectors, and how "closeness" of vectors measures meaning.

Keyword search fails when the question and the document use different words: "money back" never matches a page that only says "refund". An **embedding** is a fixed-length vector of numbers computed from a piece of text so that texts with similar meaning get vectors that point in similar directions. Search then becomes geometry: embed the question, and return the chunks whose vectors are closest to it.

## What is an embedding?

An **embedding model** is a neural network that maps a text to a vector, for example 384 floating-point numbers. Internally it does three things. It splits the text into tokens, runs them through a transformer encoder that produces one vector per token, and then **pools** those token vectors into one (the model used in this course takes their mean). The result is usually scaled to length 1. The number of values in the vector is its **dimension**; the individual values have no readable meaning on their own.

What makes the vectors useful is the training objective. The model is trained on a very large set of text pairs known to be related (a question and its answer, a title and its body, two paraphrases) with a **contrastive** loss: the two vectors of a related pair are pulled together and the vectors of unrelated texts in the same batch are pushed apart. After training, two sentences land close together when they would have been a plausible pair, whether or not they share a word. The sketch below shows the effect to look for: the first two sentences have no content word in common and still end up close.

```text
"How do I get my money back?"     ──►  [0.12, -0.40, 0.33, ...]  ┐ close
"Refund policy for monthly plans" ──►  [0.10, -0.38, 0.29, ...]  ┘
"Rate limits for the API"         ──►  [-0.51, 0.22, 0.07, ...]    far
```

## Measuring similarity

Closeness needs a definition. The standard one is **cosine similarity**, the cosine of the angle between two vectors: 1.0 when they point the same way, 0 when they are at right angles, and -1 when they point in opposite directions. It ignores vector length, which is what you want, because length mostly reflects how the model scaled its output and not what the text is about.

```text
cos(a, b) = (a · b) / (|a| |b|)
```

Here `a · b` is the **dot product** (multiply matching components and add them up) and `|a|` is the length of `a` (the square root of `a · a`). When every vector has been **normalised** to length 1, the denominator is 1 and cosine similarity is the dot product alone. That is why `rag_common/vectorstore.py` can score a whole index with one matrix multiplication, `self.vectors @ query_vector`, and why the embedders in `rag_common/embeddings.py` normalise before they return.

## Worked example: cosine by hand

Take three 3-dimensional vectors, chosen so that each has length 3: `a = (1, 2, 2)`, `b = (2, 1, 2)` and `c = (2, -2, 1)`. Check one length: `|a| = sqrt(1 + 4 + 4) = sqrt(9) = 3`. The dot products are `a · b = 2 + 2 + 4 = 8`, `a · c = 2 - 4 + 2 = 0` and `b · c = 4 - 2 + 2 = 4`. Dividing each by `3 × 3 = 9` gives the similarities: `cos(a, b) = 0.889`, `cos(a, c) = 0` and `cos(b, c) = 0.444`. If `a` is the query, the ranking is `b` first, `c` last.

Now normalise first, the way the code does. `a` becomes `(0.333, 0.667, 0.667)` and `b` becomes `(0.667, 0.333, 0.667)`. Their dot product is `0.222 + 0.222 + 0.444 = 0.889`, the same number with no division at the end. Real embeddings differ from this example in two ways only: they have hundreds of dimensions, and for one model the scores of unrelated texts cluster in a narrow band above zero instead of spreading over the whole range from -1 to 1. A score therefore means something only relative to other scores from the same model.

## Which embedding model?

Claude generates text and does not produce embeddings, so a RAG system pairs it with a separate embedding model. The choice has three axes. Quality decides how often the right chunk is ranked first. Dimension decides storage: a 384-dimension vector of 32-bit floats takes 384 × 4 = 1,536 bytes, so one million chunks need about 1.5 GB, and a 1,024-dimension model needs 4.1 GB for the same chunks. Hosting decides who sees your text: a local model keeps it on your machine, a hosted API sends every chunk and every query to a provider and bills per token.

This course uses `sentence-transformers/all-MiniLM-L6-v2`: 6 transformer layers, about 22 million parameters, 384 dimensions, small enough to run on a laptop CPU. `rag_common.get_embedder()` loads it when `sentence-transformers` is installed and otherwise falls back to `HashingEmbedder`, which builds a 1,024-dimension vector by hashing each word, each 4-character piece of a word and each pair of adjacent words into a slot. The fallback captures shared wording only, so every lesson still runs offline, with worse retrieval.

| Option | Notes |
| --- | --- |
| `sentence-transformers/all-MiniLM-L6-v2` | free, local, 384 dims, fast; used in this course |
| `BAAI/bge-*`, `intfloat/e5-*`, `nomic-embed` | stronger open models |
| Voyage AI (`voyage-3`, `voyage-code-3`) | hosted; the provider Anthropic's embedding guide points to |

## What it costs and where it breaks

An embedding is one vector for the whole input, and the input has a hard limit. MiniLM truncates anything beyond 256 tokens by default, without an error, so the second half of a long passage contributes nothing to its vector. This is one reason documents are cut into chunks (Day 04). Compression has a second cost: a single vector blurs detail. Exact identifiers such as an error code, a SKU or a version number are represented weakly, and two passages that differ only in a number can be nearly indistinguishable. Day 08 adds keyword search to cover that gap.

Three mistakes account for most broken first indexes. Embedding documents with one model and queries with another gives vectors from two unrelated spaces, and the search returns noise without raising an error; changing models means re-embedding everything. Some models expect a prefix on the input, such as `query: ` and `passage: ` for the e5 family, and lose accuracy without it, so read the model card. And a similarity threshold tuned on one model ("accept above 0.7") is meaningless on another, because each model has its own score distribution.

## In production

Muennighoff et al., 2022, built the Massive Text Embedding Benchmark (MTEB) to compare embedding models across 8 task types and 58 datasets. Their headline finding was that no single model was best across all tasks: a model that leads on sentence similarity can be mediocre at retrieval, and the reverse.

So do not pick a model by its overall leaderboard rank. Shortlist by the retrieval score on data that resembles yours (short queries against longer passages, your language, your domain), then decide with your own evaluation set, which you build on Day 14. A swap that looks like a gain on a public benchmark is only a gain for you if your own numbers move.

## Run it

```bash
python days/day-02-embeddings/embeddings_demo.py
```

The script embeds six sentences, prints the 6 × 6 cosine similarity matrix and each sentence's nearest neighbour, then ranks the sentences against the query "what happens if I send too many API calls?".

With MiniLM, "How do I get my money back?" is closest to "Refunds are available within 14 days of the first payment." at about 0.49, the two rate-limit sentences pair up at about 0.53 and the two vacation sentences at about 0.61, while unrelated pairs score between about 0.0 and 0.2.

Run it a second time with `RAG_EMBEDDER=hashing` and compare. With the hashing embedder the nearest neighbour of the money-back question is "How much holiday leave do staff receive?" at about 0.24, because both contain "how" and "do"; the refund sentence scores 0.00. A lexical method matched the function words and missed the meaning, which is the gap a trained embedding model closes.

## Exercises

1. Add five sentences of your own and find the closest pair.
2. Embed the same sentence in English and in another language. How similar are they?
3. Plot the vectors in 2-D with PCA (`sklearn.decomposition.PCA`) and colour by topic.
