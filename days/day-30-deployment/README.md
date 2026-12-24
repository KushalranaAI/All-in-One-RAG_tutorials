# Day 30 - Deployment, monitoring and the capstone

**Goal:** ship it. Package the API and the MCP server, keep the index fresh, and know what to monitor.

A RAG service that works on your laptop depends on things the laptop supplies without being asked: your Python version, a `.env` file, the documents as they were when you last built the index, and you, reading every answer. Deployment replaces each of those with something explicit. A container image fixes the runtime, the environment supplies the secrets, a scheduled job keeps the index in step with the documents, and monitoring stands in for the person who was checking the answers. The last replacement is the hard one, because a RAG system can return a wrong answer with status 200.

## What you deploy

**Docker** packs an application and everything it needs to run into an **image**, and a running instance of an image is a **container**. The `Dockerfile` in this folder starts from `python:3.12-slim`, installs the course requirements, copies the repository, and sets a default command that starts the Day 27 API with uvicorn on port 8000. `docker-compose.yml` starts two containers from that one image: `api`, which keeps the default command, and `mcp`, which overrides it to run the Day 20 server over streamable HTTP on port 8001. One image for two services means one build and identical dependency versions in both.

Data and secrets stay outside the image. Both services mount the host's `data` folder at `/app/data`, so documents can change without a rebuild. Each service builds its index in memory when it starts, the API in its lifespan function and the MCP server in `DocsIndex`, so a changed document reaches users only after that container restarts. The API key enters through `env_file` at run time. Read the diagram for the two entry points: users reach the API on port 8000, and MCP hosts reach the same documents through the second container.

```
            ┌──────────── docker compose ────────────┐
users ────► │ api (FastAPI, Day 27)        :8000     │──► Anthropic API
MCP hosts ─►│ mcp (docs server, Day 20)    :8001/mcp │
            │ volume: ./data  (documents)            │
            └────────────────────────────────────────┘
```
Files in this folder:
- `Dockerfile` - one image for both services.
- `docker-compose.yml` - runs the API and the MCP server over streamable HTTP.
- `refresh_index.py` - **incremental** re-indexing: only re-embeds documents whose hash changed.

```bash
cp .env.example .env    # add ANTHROPIC_API_KEY
docker compose -f days/day-30-deployment/docker-compose.yml up --build
python days/day-30-deployment/refresh_index.py           # run on a schedule (cron / CI)
```

Once both containers are up, `GET /health` on port 8000 returns the number of chunks the API loaded, 32 for the sample handbook. That number is your first check that the volume is mounted and the documents were read.

## Keeping the index fresh

Documents change after the index is built, and the direct response, rebuild everything, repeats the most expensive step of indexing for text that did not change. For the seven handbook files that takes a moment, and for 100,000 documents it can take hours. **Incremental indexing** embeds only what changed. `refresh_index.py` does it with a **manifest**, a JSON file that maps each document's source path to the SHA-256 hash of its text. On each run it loads the documents, hashes them and compares. A document whose hash differs from the manifest, or that has no entry, is changed. A manifest entry with no document behind it is removed. The script drops every chunk whose `source` is changed or removed, chunks and embeds the changed documents again, saves the index and writes the new manifest.

Deletions are the part a first version leaves out. An index that only ever adds keeps answering from a policy that was withdrawn months ago, and nothing reports an error. Removing by `source` works only because every chunk carries its source in metadata (Day 11). The script hashes content and does not compare modification times, because copying a folder or checking out a repository changes every timestamp and no content. Libraries package the same idea: LangChain's indexing API keeps a hash per document in a record manager and has explicit cleanup modes that delete what is no longer present.

## Worked example: four refreshes

These lines are the script's output on a copy of the sample handbook, seven Markdown files, with an empty index folder at the start. The script was run four times, with one edit to the documents before the third run and one before the fourth. Each output line reports three numbers: how many documents were treated as changed, how many were removed, and how many chunks the index holds afterwards.

The script does not print the number that sets the cost, the count of chunks sent to the embedder. It is the chunk count of the changed documents after the edit. Before reading the output, predict it for run 3, where one section is appended to one file.

```
run 1, no manifest yet            re-indexed 7 changed, removed 0; index now has 32 chunks
run 2, nothing edited             index is up to date
run 3, a section added to
       refund_policy.md           re-indexed 1 changed, removed 0; index now has 33 chunks
run 4, onboarding.md deleted      re-indexed 0 changed, removed 1; index now has 29 chunks
```

The first run embeds all 32 chunks. The second embeds nothing. In the third, `refund_policy.md` goes from 4 chunks to 5, and those 5 are the only ones embedded: the other 28 vectors are copied across, so the run does 5 ÷ 33 = 15% of the work of a rebuild. In the fourth, the 4 chunks of the deleted file leave the index.

Run 3 also shows the unit of work. The hash covers a whole document, so one added section re-embeds all five of that file's chunks, including the four that did not change. For a 300-page manual a one-word correction re-embeds every chunk of the manual. Hashing each chunk is finer, and it requires chunk ids that stay stable when text is inserted above them.

## What to monitor

Three kinds of numbers come from the service itself. Request rate, error rate and p95 latency are the same as for any API, with time to first token added for the streaming endpoint (Day 27). Tokens per request and spend per day (Day 28) need an alert on a daily budget, since a retry loop or a longer prompt can multiply the bill without producing a single error. Freshness is the third: record when the refresh job last succeeded and how many chunks are loaded, and alert when the job has not succeeded for a day or the count falls sharply.

None of those detects a wrong answer, so quality needs its own two mechanisms. Before a deploy, the **eval set**, a fixed list of real questions with their expected sources (Day 14), runs in CI on every change to the prompt, the retriever, the chunking or the model, and a drop blocks the release. After a deploy, the traces from Day 29 let you sample live answers for grounding checks (Day 17) and follow two rates: thumbs-down feedback and "I don't know" answers. A rise in refusals right after a refresh usually means documents went missing. A fall to zero can mean the refusal path stopped working.

## What it costs and where it breaks

The image is where secrets leak. `COPY . .` copies the whole build context, and the context here is the repository root, which contains your `.env`. Unless a `.dockerignore` at the root lists `.env`, the key is written into an image layer and anyone who can pull the image can read it, whatever `env_file` does at run time. List `.git`, `.rag_index` and `web/node_modules` there as well, or every build uploads them. The compose file also publishes ports 8000 and 8001 with no authentication, which is acceptable on a laptop and not on a server: put the proxy and auth from Day 29 in front. Memory is the other cost. Each container loads the embedding model and its own copy of the index.

The refresh script has four limits to fix before you rely on it. The manifest hashes text only, so a change of embedding model or chunk size goes unnoticed and the index ends up holding vectors from two models whose scores cannot be compared; record both settings in the manifest and rebuild fully when they change. Manifest keys are source paths, so mounting the documents at a different path makes every file look new. The save writes vectors, records and manifest one after another, so a crash or a reader in between sees files that do not match; write to a new directory and switch with a rename. And the two services do not read this saved index. They rebuild from the documents at startup, so wiring the refreshed index into them, and telling them to reload, is work the script leaves to you.

## In production

In Moffatt v. Air Canada (2024 BCCRT 149), British Columbia's Civil Resolution Tribunal ruled on a customer-service chatbot that gave a wrong answer. The bot told a customer he could claim a bereavement fare refund after travelling, within 90 days. The airline's own policy page said the opposite. Air Canada argued that the chatbot was a separate entity responsible for its own statements. The tribunal rejected that, held the airline responsible for all information on its website, and awarded the customer 650.88 Canadian dollars in damages. Put the questions whose wrong answers cost money, refunds, pricing, cancellations, into the eval set that gates every deploy, show the cited source beside each answer, and treat a failed grounding check as an incident.

## Capstone

Build **Project 15 - the enterprise multi-agent RAG platform** in `projects/15-enterprise-rag-platform`. It is one assistant reachable over an HTTP `/chat` endpoint and as an MCP tool, and its request path uses most of the course: guardrails (Day 29), conversation memory (Day 24), a semantic cache (Day 28), a router that respects the user's role, specialist agents for documents, SQL data and support tickets running in parallel (Days 22 and 23), a synthesiser, and a critic that checks the answer against its sources (Day 17). Every step writes to a trace.

Build it along that path, one stage at a time, and run the Day 14 harness after each addition so that you know which stage changed the score. Then pick three projects from `projects/` and move them onto your own documents. The sample handbook has 7 files and 32 chunks, which is too small to show the problems that decide real systems: duplicated and outdated versions of the same document, access rules, and questions the corpus cannot answer.

## Production checklist
**Quality**
- [ ] Eval set of 50+ real questions; run it in CI on every prompt/retriever change (Day 14)
- [ ] Grounding check or citations shown to users (Day 07, 17)
- [ ] "I don't know" path tested with unanswerable questions

**Data**
- [ ] Incremental indexing with document hashes; deletions handled
- [ ] Metadata: source, updated_at, tenant/ACL on every chunk (Day 11, 29)
- [ ] PII policy applied before indexing

**Ops**
- [ ] Secrets from the environment / a secret manager, never in the image
- [ ] Traces per request (retrieval ids, tokens, latency), dashboards, alerts on error rate and p95 latency
- [ ] Retries with backoff (the SDK retries 429/5xx by default) and timeouts
- [ ] Cost per day tracked; caching and routing in place (Day 28)

**Security**
- [ ] Auth on the API and MCP server (OAuth for remote MCP)
- [ ] Tenant filters at retrieval time, read-only tools, approval for writes
- [ ] Prompt-injection scanning on ingested content
