# Day 24 - Memory and conversational RAG

**Goal:** build a chatbot that handles follow-ups ("and on Pro?") and remembers things about the user.

Every pipeline so far answered one question and forgot it. A chat product cannot do that: the second message of a conversation usually depends on the first, and a returning user expects the bot to know their plan. Today you add the two pieces that turn single-shot RAG into a conversation: a rewrite step that makes each message searchable on its own, and a memory that carries facts about the user from turn to turn.

## Why a follow-up breaks retrieval

The model API is stateless. Each request contains only what your code puts in it, so "the conversation" is a list of messages that you keep and resend. That solves half the problem: if you resend the earlier turns, the model can read "And on Enterprise?" and work out that the topic is backups. Generation copes with follow-ups as long as the history is in the request.

Retrieval does not. The retriever embeds the text you hand it and nothing else. "And on Enterprise?" contains no word about backups, so its embedding lands near every chunk that mentions Enterprise and near none in particular. The model then receives sources about rate limits and onboarding, and a grounded prompt correctly forbids it from answering beyond them. The user sees "I don't know" for a question whose answer is one line in the handbook. The failure is in the search query, not in the model.

## Condensing the question

The fix is **query condensation**: before retrieval, a fast model reads the recent history and the latest message and writes a **standalone question**, one that names every entity the message only pointed at. Pronouns, "that", "the other one" and elliptical follow-ups are all resolved against the history.

```text
history + "And on Enterprise?"
        │  fast model, structured output
        ▼
"How long are backups kept on the Enterprise plan?"  ──►  retrieve  ──►  answer
```

In `chat.py`, `condense()` sends the last four history messages plus the latest one to `FAST_MODEL` and parses the reply into a `Condensed` object with two fields: `standalone_question` and `new_user_facts`. One call does both jobs, which keeps the per-turn overhead to a single cheap request. The standalone question is used only for search. The answering call still receives the user's original wording, so a lossy rewrite can cost you a retrieval hit but cannot change what the user is understood to have asked.

## Three kinds of memory

**Short-term memory** is the recent conversation, resent on every request. `chat.py` keeps the full history in a list and sends the last six messages, which is three exchanges (the parameter is named `history_turns`, but it slices messages). The window bounds cost: without it, every turn resends everything before it, and input tokens per request grow linearly with conversation length. The script also stores only the user's plain message in history, not the `<sources>` block that was attached to it. A sources block is about 1,000 characters here, so three remembered user turns would otherwise carry 3,000 characters of stale chunks into every request.

A fixed window forgets abruptly. **Summary memory** softens that: when the history passes a threshold, a model call compresses the older turns into a short summary that stays at the top of the message list, and only the last few turns are kept verbatim. The Claude API offers server-side compaction that does this for you; exercise 2 has you write the manual version. **Long-term memory** is different in kind. It stores durable facts about the user ("user is on the Pro plan"), extracted by a model, embedded, and retrieved by similarity on later turns or in later sessions. It is RAG over the user's own statements, built from the same vector store you wrote on Day 5.

| Memory type | Holds | In `chat.py` |
| --- | --- | --- |
| Short-term | recent messages, verbatim | `history[-6:]` |
| Summary | older turns, compressed | not implemented (exercise 2) |
| Long-term | facts about the user | `SimpleVectorStore`, top 3 by similarity, added to the system prompt |

Packaged options exist for the long-term tier. Anthropic's memory tool (`memory_20250818`) lets Claude issue file commands such as view, create and delete against a `/memories` directory; your application executes them, so storage stays on your side. Mem0 and Zep are libraries that bundle fact extraction and retrieval. A table keyed by user id in your existing database is often enough.

## Worked example: the four-turn demo

The demo script sends four messages. The retrieval scores below were measured against the handbook index with the MiniLM embedder; the condensed questions are what the rewrite step is expected to produce.

```text
1  Hi! We're a small team on the Pro plan.
2  How long are backups kept for us?
3  And on Enterprise?
4  What's the rate limit on my plan?
```

Turn 1 contains no question, but it states two facts. The condense call extracts them and the script adds them to the memory store. Turn 2 is already searchable: its top hit is `security#3` at 0.712, the chunk that says daily backups are kept 7 days on Starter, 30 on Pro and 90 on Enterprise. Retrieval alone cannot pick among the three numbers, because "for us" names no plan. The remembered fact in the system prompt does, and the answer is 30 days.

Turn 3 is where condensation earns its call. Searched as typed, "And on Enterprise?" returns `api_rate_limits#1` at 0.283, then onboarding, FAQ and runbook chunks between 0.25 and 0.27. The backups chunk is not in the top four. Rewritten as "How long are backups kept on the Enterprise plan?", the same search returns `security#3` at 0.687, and the answer is 90 days. Turn 4 tests long-term memory: the question retrieves the limits table at 0.567, and against the memory store "user is on the Pro plan" scores 0.281 while "user is part of a small team" scores 0.009. With the plan in the prompt, the model can read the Pro row: 600 requests per minute, burst 100.

## What it costs and where it breaks

Condensation adds one fast-model call to every turn, including turns that did not need it, and it runs before retrieval, so its latency is added to the time before the first answer token. The rewrite can also be wrong. If the user changes topic and the rewriter drags the old topic along, retrieval is pointed at the wrong documents with a confident, well-formed query. Print the rewritten question in development, as the demo does, and include follow-up questions in your Day 14 evaluation set, because single-turn test questions never exercise this step.

Long-term memory fails more quietly. Facts go stale: a user who upgrades to Enterprise still has "user is on the Pro plan" stored, and now two contradictory facts are retrieved together. Extraction can record something the user asked about as something true of them. With only two memories and `k=3`, `chat.py` returns every stored fact on every turn; similarity only starts to filter once the store grows. Engineers building this for the first time usually store too much and never delete. Give every memory a timestamp and a user id, let newer facts replace older ones on the same subject, and provide a way to forget, which is exercise 3. Memory also holds personal data, so it needs the same access control and retention rules as the rest of your user records.

## In production

LangChain's `ConversationalRetrievalChain` is the widely copied form of this design. It runs two model calls per turn: a "condense question" prompt that rephrases the follow-up as a standalone question, then retrieval and answering. Its `rephrase_question` option defaults to true, which means the rewritten question, not the user's words, is what the answering step receives.

That default has a cost. Any detail the rewriter drops or alters is gone for the rest of the turn, and a rewriter that paraphrases a precise identifier or a quoted error message changes the question being answered. The design in `chat.py` makes the other choice: the rewrite feeds the retriever only, and the answering model sees the original message with the history. When you adopt a conversational chain from any library, find out which text reaches the answering step, and prefer the user's own.

## Run it

```bash
python days/day-24-memory-conversational-rag/chat.py          # interactive
python days/day-24-memory-conversational-rag/chat.py --demo   # scripted 4-turn conversation
```

In the demo, notice the rewritten queries and that the bot later remembers the user's plan.

## Exercises

1. Persist long-term memories to disk per user id.
2. Summarise history once it exceeds 6 turns; keep only the summary + last 2 turns.
3. Let the user say "forget that" - delete matching memories.
