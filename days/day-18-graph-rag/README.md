# Day 18 - Graph RAG: knowledge graphs for connected questions

**Goal:** answer questions that need *relationships* across documents, not only similar passages.

Vector search returns passages that resemble the question. Some questions are not answered by any passage: "which features are available only on Enterprise?" is answered by collecting one fact from each of several documents and comparing them. **Graph RAG** prepares for such questions at index time. A model reads every chunk and extracts the facts in it as small structured statements, the statements are linked into a graph by the entities they share, and a question is answered by looking up its entities and reading the facts attached to them.

## Where vector search struggles

Three kinds of question defeat top-k retrieval. The first is the scattered answer. In the handbook, seven chunks in five documents mention the Enterprise plan: pricing, rate limits, support, refunds, certifications, authentication and backups. Ask "Which features and guarantees do Enterprise customers get that Pro customers don't?" and the dense top 4 holds two of the seven, alongside the discounts and free-trial chunks; the Enterprise pricing section itself ranks sixth. No k that you would send to a model collects all seven, because each one is individually only loosely similar to the question.

The second kind is the **multi-hop** question, where the link between two facts is an entity that the question does not name: "what connects SEV1 incidents to the Enterprise SLA?" requires finding what the incident runbook and the pricing page have in common. The third is the **global** question, such as "summarise the main themes of this corpus", for which every chunk is equally relevant and no small subset is the answer. Agentic search (Day 16) can work through the first two with many calls. A graph answers them with one lookup, at the price of building the graph first.

## Graph RAG in three steps

Step one is **extraction**. `extract_triples()` sends each chunk to the fast model and asks for facts as **triples**: a subject, a relation and an object, such as `(Enterprise plan) -[INCLUDES]-> (SAML SSO)` or `(Pro plan) -[HAS_BACKUP_RETENTION]-> (30 days)`. The reply is validated against a Pydantic `Triples` schema, and each triple is stored with the id of the chunk it came from. The prompt asks for "short canonical entity names" and gives examples, because the graph only connects two facts when their entity strings match. The result is cached in `.rag_index/graph.json`, so the model calls happen once.

Step two is **building**. `KnowledgeGraph` is a dictionary from each entity name, lower-cased, to the list of triples in which it appears as subject or object: nodes are entities, edges are relations, and each edge remembers its source chunk. Step three is **querying**. `answer()` asks the fast model which entities the question mentions, `neighbourhood()` collects every triple touching a matching entity (one hop, up to 40 triples), and the main model answers from those facts alone, citing the source ids.

```text
question ─► entity linking ─► graph neighbourhood ─► triples + source ids ─► Claude ─► answer
```

## Worked example: the Enterprise question as a lookup

Suppose extraction produced triples of this kind from the seven chunks: `(Enterprise plan) -[INCLUDES]-> (SAML SSO) [pricing#3]`, `(Enterprise plan) -[HAS_UPTIME_SLA]-> (99.99%) [pricing#3]`, `(HIPAA BAA) -[AVAILABLE_ONLY_ON]-> (Enterprise plan) [security#0]`, `(Enterprise plan) -[HAS_BACKUP_RETENTION]-> (90 days) [security#3]`, `(Pro plan) -[HAS_BACKUP_RETENTION]-> (30 days) [security#3]`, `(Enterprise plan) -[HAS_RATE_LIMIT]-> (6,000 requests per minute) [api_rate_limits#1]` and `(Pro plan) -[HAS_RATE_LIMIT]-> (600 requests per minute) [api_rate_limits#1]`. The question names two entities, "Enterprise plan" and "Pro plan". The lookup returns every triple attached to either node, from all five documents at once.

Compare the prompt sizes. Seven triples of about 15 tokens each are roughly 105 tokens of evidence. The seven source chunks, at about 200 characters each, are roughly 350 tokens, and vector search did not find them. The facts arrive already aligned for comparison: both plans have a `HAS_BACKUP_RETENTION` edge, with 90 days against 30, and only Enterprise has `INCLUDES SAML SSO`. The model's remaining job is to read two short lists and report the difference, with a chunk id beside every fact for verification.

## Variants

What this lesson implements is **local search**: start from the entities in the question and read their neighbourhood. It suits specific, connected questions and is cheap at query time. **Global search**, introduced by Microsoft's GraphRAG, handles corpus-wide questions: it partitions the graph into communities of densely connected entities, writes a summary of each community with an LLM in advance, and answers a global question by querying the summaries and combining the partial answers.

A **hybrid** approach puts both kinds of evidence in one prompt: passages from vector search for wording and nuance, triples from the graph for the facts that must be complete. In production the graph usually lives in a graph database such as Neo4j, Memgraph or Kùzu and is queried with Cypher, which gives you multi-hop traversal and filters that a Python dictionary does not.

## What it costs and where it breaks

The cost is at index time, and it is large. Extraction is one model call per chunk: 32 calls for the handbook, 100,000 calls for a corpus of 100,000 chunks, repeated for any chunk whose document changes. Global search adds a summarisation call per community, at several levels of granularity. Query time is cheap by comparison, two model calls here. Graph RAG is therefore a poor fit for a corpus that changes hourly and a reasonable one for a stable body of interlinked material.

Quality is bounded by extraction, and it fails in two directions. Facts the extractor skipped do not exist in the graph, and the answer will be confidently incomplete. Entities named inconsistently do not connect: "Pro", "Pro plan" and "the Pro tier" are three nodes unless you normalise them. This script's loose substring match hides part of that problem and creates another. An entity "Pro" matches any node whose name contains those letters, including "prorated refund" and "projects", so the neighbourhood fills with unrelated triples. The first-time mistake is to build a graph for a corpus whose questions are all single-passage lookups, where it adds cost and nothing else.

## In production

Edge et al., 2024, "From Local to Global: A Graph RAG Approach to Query-Focused Summarization", is the Microsoft GraphRAG paper. Its pipeline extracts an entity graph with an LLM, detects communities with the Leiden algorithm, and pre-generates a summary for each community; a global question is answered by map-reduce over those summaries. On corpora of about a million tokens, the authors reported more comprehensive and more diverse answers to global questions than a vector RAG baseline.

Their claim is specific to global, sense-making questions, and the indexing cost is the trade. Before you build a graph, sort a sample of your real questions into lookups, multi-hop and global. Build the graph only if the last two groups are large enough to pay for it.

## Run it

```bash
python days/day-18-graph-rag/graph_rag.py
```

The first run extracts triples from all 32 chunks with the fast model and caches them to `.rag_index/graph.json`; later runs load the file. It prints the number of triples and entities, the entities it found in the question, how many facts the lookup returned, and the answer. Open the JSON file afterwards and look for the same entity written two ways.

## Exercises

1. Normalise entity names (lower-case, merge "Pro" and "Pro plan") before building the graph.
2. Add 2-hop expansion and compare answers.
3. Load the triples into `networkx` and visualise the graph.
