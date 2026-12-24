# Day 05 - Vector databases

**Goal:** store embeddings and find the nearest ones fast; understand what a vector DB actually does.

Once every chunk has a vector, answering a query means finding the stored vectors with the highest cosine similarity to the query vector. For a few thousand chunks that is one matrix multiplication. For a hundred million it is too slow and too large for memory, and a **vector database** exists to solve that: it stores vectors with their text and metadata, and it answers nearest-neighbour queries through an index that avoids comparing the query with every row.

## What a vector DB stores

A record has four parts: an `id`, the `vector`, the original `text`, and a `metadata` dictionary. The id lets you update or delete one chunk when its document changes. The text is kept because the vector cannot be turned back into words, and the prompt needs words. The metadata carries the source, title and whatever else you captured on Day 03, so a hit can be cited and a query can be restricted.

The query is always the same shape: return the k records whose vectors are nearest to this one, optionally only among records whose metadata matches a condition. This is **k-nearest-neighbour search**. Everything else a vector database offers (persistence to disk, replication, access control, hybrid keyword search) is ordinary database engineering around that one operation. Keep that in mind when choosing one: the differences between products are mostly operational, not algorithmic.

## Build one in 40 lines

`rag_common/vectorstore.py` is a complete vector store, and reading it removes the mystery. `add()` embeds the texts and stacks the new vectors under the existing ones in one numpy array of shape `(n, dim)`. `search()` embeds the query and computes every similarity at once:

```python
scores = self.vectors @ query_vector      # cosine similarity (vectors are normalised)
order  = np.argsort(-scores)              # best first
```

It then walks `order`, skips records whose metadata fails the `where` filter, and stops after k hits. This is **exact** search, also called brute force or a flat index: every vector is compared, so the true nearest neighbours are always returned. `save()` writes the array to `vectors.npy` and the texts and metadata to `records.json`, and `load()` reads them back, which is all that persistence means at this scale.

## Worked example: when brute force stops being enough

The cost of exact search can be computed directly. One query against n vectors of dimension d takes n × d multiplications and additions, and the index occupies n × d × 4 bytes as 32-bit floats. For the handbook, n = 32 and d = 384: 12,288 multiplications and 49 KB. For 100,000 chunks it is 38.4 million multiplications and 154 MB; measured on one laptop CPU with numpy, that query takes about 9 ms. For 1,000,000 chunks it is 384 million multiplications, 1.5 GB and about 84 ms. Expect the same order of magnitude on your machine.

So exact search is a sound choice up to roughly a million vectors in one process, well beyond most internal knowledge bases. The curve is linear, though. At 100 million vectors the same scan is 154 GB of memory and several seconds per query, per core. At that point you stop comparing against every vector and accept an **approximate nearest neighbour (ANN)** index: a data structure that examines a small fraction of the vectors and returns most of the true neighbours. The quality of an ANN index is its **recall**: of the true top k, the fraction it returned.

## ANN indexes in one table

Three ideas cover almost every index in use. **HNSW** (hierarchical navigable small world, Malkov and Yashunin) builds a graph in which each vector links to a number of near neighbours, set by a parameter usually called `M`, with a few sparse upper layers of long-range links. A search enters at the top layer and repeatedly moves to whichever neighbour is closer to the query, descending a layer when it can no longer improve. It visits a number of nodes that grows roughly with the logarithm of n. The price is memory for the links and slower inserts.

**IVF** (inverted file) clusters the vectors with k-means at build time and, at query time, scans only the few clusters whose centres are nearest the query; the number of clusters scanned is the recall and latency knob. **PQ** (product quantisation) is compression, not search: it splits each vector into sub-vectors and replaces each with the index of its nearest entry in a small codebook, so a 1,536-byte vector can shrink to a few dozen bytes at the cost of approximate distances. IVF and PQ are often combined.

| Index | Idea | Used by |
| --- | --- | --- |
| **HNSW** | multi-layer "small world" graph; greedy walk toward the query | Chroma, Qdrant, Weaviate, pgvector, Milvus, FAISS |
| **IVF** | cluster vectors (k-means), search only the nearest clusters | FAISS, Milvus, pgvector |
| **PQ** | compress vectors into short codes; trades accuracy for memory | FAISS, Milvus |

## Choosing a vector DB

Choose by where your data already lives and who will operate the system, because the search quality of the mainstream options is close when they are configured alike. If you run Postgres, `pgvector` keeps vectors next to the rows they describe, with transactions and SQL filters, and removes a sync job between two stores. If you have nothing yet, an embedded library such as Chroma or FAISS runs inside your process with no server. A dedicated server (Qdrant, Weaviate, Milvus) or a managed service (Pinecone) earns its operational cost when you need horizontal scale, replication or many concurrent writers.

Do not choose by benchmark tables alone. Published ANN benchmarks measure speed at a fixed recall on fixed datasets, and your workload adds metadata filters, updates and deletes, all of which change the picture. The cheaper mistake is to start with the smallest option and move later: records are `id`, `vector`, `text` and `metadata` everywhere, so migrating is an export and an import, as long as you kept the texts.

| DB | When to pick it |
| --- | --- |
| In-memory numpy / FAISS | prototypes, tests, under about 1M vectors, single process |
| **Chroma** | local-first, no configuration, good for learning (used below) |
| **pgvector** | you already run Postgres; transactions and SQL filters |
| Qdrant / Weaviate / Milvus | dedicated servers, filtering, scale-out, hybrid search |
| Pinecone / managed services | no operations work, pay per use |

## What it costs and where it breaks

An ANN index trades three things against each other: recall, query latency, and memory plus build time. Raising the HNSW search breadth improves recall and slows queries; raising `M` improves recall and grows the index. Because the result is approximate, a relevant chunk can be missing from the top k with no error, which is invisible unless you measure recall against exact search on a sample of queries. Deletes and updates are also harder than in a flat array: graph indexes mark deleted nodes and need periodic rebuilding or compaction.

The first-time mistakes: reaching for a distributed vector database to hold ten thousand chunks; mixing distance metrics, for example building the index for Euclidean distance and reading the scores as cosine; reading a **distance** as a similarity (Chroma's cosine distance is 1 minus the similarity, so smaller is better); and storing vectors without the text or the embedding model's name, which makes the index impossible to migrate or debug.

## In production

The pgvector documentation is direct about the default: without an index, a query performs exact nearest-neighbour search with perfect recall, and adding an HNSW or IVFFlat index trades some recall for speed. Its HNSW defaults are `m = 16` and `ef_construction = 64`, with a query-time `hnsw.ef_search` of 40.

Follow the same order in your own system. Ship exact search first, and record its results on a set of real queries. Add an approximate index only when measured latency requires it, then compare its top k with the exact results and raise the search parameter until recall is where you need it.

## Run it

```bash
python days/day-05-vector-databases/simple_store_demo.py   # our numpy store: add, search, filter, save, load
pip install chromadb
python days/day-05-vector-databases/chroma_demo.py         # the same with Chroma (persistent, HNSW)
```

The first script indexes the 32 handbook chunks and searches for "Is my data encrypted?". With the MiniLM embedder the top hit is `security#1`, the data encryption section, at about 0.50, well clear of the second hit at about 0.21. The same query restricted to `title='pricing'` returns scores near 0.11: the filter guarantees the source, not the relevance. The second script builds the same index in Chroma, which persists to a `chroma_db` folder and reports distances instead of similarities.

## Exercises

1. Time `search()` on 1k, 10k and 100k random vectors. Where does brute force become too slow?
2. Add a `delete(where=...)` method to `SimpleVectorStore`.
3. Swap Chroma's default embedding function for `rag_common.get_embedder()` so both stores use the same model.
