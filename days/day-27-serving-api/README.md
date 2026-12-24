# Day 27 - Serving RAG as an API with streaming

**Goal:** turn your pipeline into a web service: a JSON endpoint, a streaming endpoint, and a tiny UI.

Until now every lesson ran as a script: start Python, build the index, answer one question, exit. A product needs the pipeline to stay running and answer many callers over HTTP. Today you wrap retrieval and generation in a FastAPI application with two ways to get an answer: one JSON response for programs, and a stream of partial text for people who are watching the screen.

## From script to service

A script pays its setup cost on every run. On the laptop used for these lessons, importing the libraries, loading the embedding model and embedding the 32 handbook chunks took about 14 seconds, and a hybrid search after that took about 10 milliseconds. In a script those 14 seconds are an annoyance. In a web handler they would be added to every request, and the embedding model would be loaded again each time.

A service separates the two costs. Work that depends only on the documents happens once when the process starts, and work that depends on the question happens per request. `app.py` does this with FastAPI's `lifespan` function: the code before `yield` runs at startup and stores a `HybridIndex` in a module-level `state` dictionary, and each handler reads the index from there. The same rule applies to the model client. One shared client reuses its HTTP connections; a client created per request opens a new connection every time.

## Endpoints

The application exposes four routes. `POST /ask` is the plain form: it takes a JSON body with `question` and an optional `k` (default 4), retrieves, calls the model, waits for the full answer and returns it with the ids of the chunks used and the measured latency. This is the endpoint for other programs, tests and evaluation runs, where nobody is watching the text arrive and one complete response is easier to handle.

`GET /ask/stream` returns the same answer as a stream of events and is what the browser page uses. `GET /` serves that page, a single HTML string with a few lines of JavaScript. `GET /health` reports that the process is up and how many chunks are loaded, which gives a load balancer something cheap to poll and gives you a quick check that the index is not empty.

| Method | Path | Returns |
| --- | --- | --- |
| `POST` | `/ask` with `{"question": "...", "k": 4}` | `{"answer", "sources": [chunk ids], "latency_ms"}` |
| `GET` | `/ask/stream?q=...` | Server-Sent Events: a `sources` event, then text deltas, then `done` |
| `GET` | `/` | a one-file HTML chat page using `EventSource` |
| `GET` | `/health` | `{"status": "ok", "chunks": N}` |

## Why stream?

A model generates its answer one token at a time, and a long answer takes several seconds to finish. If the server waits for the last token before responding, the user looks at a spinner for the whole duration. **Streaming** sends each piece of text as soon as it is generated. The total time does not change. What changes is **time to first token**, the delay before the user sees any output, and that is the delay people perceive as speed.

Streaming also changes what failure looks like. A non-streaming request that dies after eight seconds returns nothing. A stream that dies has already shown part of an answer, so the client needs to know whether the text it has is complete; that is the purpose of the final `done` event. With the Anthropic SDK the stream is a context manager whose `text_stream` yields text deltas, and `rag_common.stream_text` wraps it as a generator.

```python
with client.beta.messages.stream(...) as stream:
    for text in stream.text_stream:
        yield text
```

## How the event stream is built

The transport is **Server-Sent Events** (SSE), a small standard for one-way server-to-browser streaming over an ordinary HTTP response. The response has the media type `text/event-stream` and stays open. Each event is a few lines of text, an optional `event:` name and a `data:` payload, ended by a blank line. In the browser, an `EventSource` object opens the connection and fires a callback per event.

The `events()` generator in `app.py` emits three kinds of event. First a named `sources` event carrying the chunk ids as JSON, so the page can show where the answer will come from before any text exists. Then one unnamed event per text delta, which the browser delivers to `onmessage`. Each delta is passed through `json.dumps`, because a raw newline inside a delta would be read as the end of the `data:` line and corrupt the stream; encoded, it travels as the two characters `\n`. Last comes a named `done` event. The page closes the connection when it sees `done`, and that line is required: `EventSource` reconnects automatically when a connection ends, so without the close the browser would send the same question again.

## Worked example: one request on a timeline

Take the question "Which plan has SSO?" with `k=4`. The measured parts are these: hybrid retrieval takes about 10 ms and returns `security#2` first, and the assembled prompt is 1,037 characters. The generation figures are assumptions chosen for round numbers, since they depend on the model and the load: first token after 1 second, then 200 output tokens at 50 tokens per second, which is 4 more seconds.

On `POST /ask` the caller receives nothing until about 5.0 seconds, then the whole JSON body. On `/ask/stream` the `sources` event arrives at about 10 ms, the first words at about 1.0 second, and `done` at about 5.0 seconds. Both finish together. The streaming user has been reading for four of those five seconds.

Now compare with the script design, where the index is built inside the handler. Add the 14-second setup and the first word arrives at about 15 seconds on either endpoint. Building the index at startup saves more time per request than streaming does, which is why it comes first.

## Production notes

The handlers are declared with plain `def`, not `async def`. FastAPI runs such handlers in a thread pool, so a slow model call occupies one worker thread and does not freeze the event loop for other requests. If you change a handler to `async def` and keep a blocking call inside it, every other request waits behind that call. This is the most common mistake in a first FastAPI service that calls a model.

Scaling out has a memory cost. Each worker process started by `gunicorn -w 4` runs the lifespan function itself, so four workers load four copies of the embedding model and four copies of the index, and startup takes four times the work. That is acceptable for 32 chunks and a reason to move to a shared vector database (Day 5) when the index is large. The streaming endpoint takes the question in the URL because `EventSource` can only send GET requests and cannot set headers; URLs are written to access logs, so treat those logs as containing user questions.

- Build the index once at startup, never per request.
- Share one model client across requests.
- Send sources first so the page can show them while the answer streams.
- Put authentication, rate limiting and request ids in front of `/ask` (Day 29).

## In production

The Anthropic Messages API delivers its own streaming responses as Server-Sent Events, so your service is relaying one SSE stream as another. The failure that catches most first deployments is not in either end. It is in the proxy between them. Nginx buffers proxied responses by default (`proxy_buffering on`): it holds upstream output in memory and forwards it when a buffer fills or the response ends. The stream works on `localhost`, and behind the proxy a short answer arrives in one piece after several seconds, as if streaming were off. Nothing errors.

The fix is to disable buffering for that route, either with `proxy_buffering off` in the nginx location or by sending the response header `X-Accel-Buffering: no` from the application. Compression middleware can cause the same symptom. Test streaming through the complete deployed path, with `curl -N` against the public URL, and look for text arriving in increments before you call the feature done.

## Run it

```bash
pip install fastapi uvicorn
uvicorn app:app --app-dir days/day-27-serving-api --reload
# open http://localhost:8000  or:
curl -s localhost:8000/ask -H 'content-type: application/json' -d '{"question":"Which plan has SSO?"}'
curl -N "localhost:8000/ask/stream?q=How+do+refunds+work"
```

## Exercises

1. Add `/ask` request logging with a request id and latency.
2. Add a `top_k` query parameter with validation (1-10).
3. Deploy behind `gunicorn -k uvicorn.workers.UvicornWorker -w 4`.
