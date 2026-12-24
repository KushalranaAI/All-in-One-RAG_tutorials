# Day 20 - Build an MCP server for your knowledge base

**Goal:** package your RAG retriever as an MCP server, so *any* MCP host - Claude Desktop, Claude Code,
your own agents - can search your documents.

The hybrid retriever from Day 08 lives in a Python module that only your scripts import. Wrapping it in an MCP server changes who can use it: any MCP host can launch the server, discover its tools and search your documents, with no knowledge of embeddings, BM25 or this repository. Today you build that server in about 90 lines, test it without a model, and connect it to two real hosts.

## What the server exposes

The design question for a server is what the model on the other side needs in order to answer questions from your corpus, and the answer here is three tools. `search_docs(query, k=4)` is the retriever: hybrid search that returns up to k passages, each preceded by its chunk id so the model can cite it. `list_documents()` returns every title with the first line of the document, which tells the model what the corpus covers before it searches. `get_document(title)` returns one document in full for the cases where passages are not enough. These are the same three operations as Day 16's agent tools, now reachable by any host.

The server also uses the other two primitives from Day 19. A **resource template**, `docs://{title}`, exposes each document under a URI so that a host or user can attach a whole document to a conversation without the model asking. A **prompt**, `answer_with_citations(question)`, packages the instruction pattern from Day 07 ("research with `search_docs`, cite chunk ids, say so if the documents lack the answer") so a user can pick it from a menu instead of typing it.

| Type | Name | Purpose |
| --- | --- | --- |
| tool | `search_docs(query, k=4)` | hybrid search; returns passages with ids |
| tool | `list_documents()` | titles with one-line descriptions |
| tool | `get_document(title)` | full text of one document |
| resource | `docs://{title}` | each document as an attachable resource |
| prompt | `answer_with_citations(question)` | a ready-made RAG prompt template |

## How the server is built

`rag_mcp_server.py` has two parts. `DocsIndex` is plain retrieval code: it loads a folder with `load_directory`, chunks each file by headings, and builds a `SimpleVectorStore` and a `BM25` index over the same chunks. Its `search` method takes 20 candidates from each and fuses them with RRF. The index is built once, when the server starts, and the `--docs` flag points it at any folder of `.md`, `.txt` or `.pdf` files.

`build_server` creates the index and an `MCPServer`, then registers functions with decorators: `@mcp.tool()`, `@mcp.resource("docs://{title}")` and `@mcp.prompt()`. The SDK reads each function's signature and docstring to produce the schema and description the model will see, so the docstring of `search_docs` is prompt text and is written as such. Three details are worth copying. `search_docs` clamps `k` to between 1 and 10, because the caller is a model and may ask for 500. `get_document` raises `ToolError` with the list of valid titles when the title is unknown. And the one status line the server prints goes to `sys.stderr`.

## Worked example: a search and an error over the protocol

`test_server.py` connects a client to the server in-process and exercises it with no API key. On startup the server reports `indexed 7 docs / 32 chunks` on stderr. `list_tools` returns the three tool names. Calling `search_docs` with `{"query": "refund annual plan", "k": 2}` returns two passages: `[refund_policy#1]`, the refund rules, and `[refund_policy#0]`, the cancellation section. That text, 634 characters or about 160 tokens, is exactly what a model would receive as the tool result.

Then the script calls `get_document` with the title `"nope"`. The call does not raise in the client. The result comes back with `is_error` set to `True` and the text `Error executing tool get_document: Unknown document 'nope'. Available: api_rate_limits, incident_runbook, onboarding, pricing, product_faq, refund_policy, security`. A model that receives this can correct itself on the next turn, because the message contains the valid values. Had the function raised a generic exception instead, the SDK would treat it as a crash and keep the detail on the server, and the model would learn only that something failed.

## Connecting hosts

A local host starts the server itself, as a child process speaking stdio, so connecting means telling the host which command to run. In Claude Code that is one command; the part after `--` is the command line of the server, and the path must be absolute because the host does not start in your project directory:

```bash
claude mcp add handbook -- python /absolute/path/days/day-20-build-mcp-server/rag_mcp_server.py
# then in Claude Code: "search the handbook for the refund policy"
```

Claude Desktop reads the same information from `claude_desktop_config.json` (Settings, then Developer, then Edit Config). Each entry under `mcpServers` has a name, a `command` and its `args`; here the args also pass `--docs` to index a folder of your own. Restart the application after editing the file.

```json
{
  "mcpServers": {
    "handbook": {
      "command": "python",
      "args": ["/absolute/path/days/day-20-build-mcp-server/rag_mcp_server.py",
               "--docs", "/absolute/path/to/your/docs"]
    }
  }
}
```

To share one deployment between several users or machines, run the server as a web service instead. With `--http` the same server speaks Streamable HTTP, and clients connect to its `/mcp` URL:

```bash
python days/day-20-build-mcp-server/rag_mcp_server.py --http --port 8000   # http://localhost:8000/mcp
```

A stdio server inherits the trust of the user who launched it. An HTTP server does not: anyone who can reach the port can search your documents, so a deployed server needs authentication (the SDK supports OAuth token verification) and per-user metadata filters from Day 11.

## What it costs and where it breaks

The server itself is cheap to run: the index is built once at startup, and a search over 32 chunks takes milliseconds. Startup is the cost that grows. A stdio host launches the server on demand, and building an index over a large folder at launch can take long enough for the host to give up, so for a real corpus the server should load a saved index (Day 05). Every tool definition also occupies the model's context in every host that connects, so three well-described tools are better than fifteen thin ones.

The classic first mistake is printing. In a stdio server, standard output carries the protocol, and one stray `print()` corrupts the stream and disconnects the client with an error that does not mention printing. Log to stderr. The others: returning whole documents from a search tool, which floods the model's context; raising bare exceptions for expected failures instead of `ToolError` with a useful message; and exposing tools that write or delete under vague names, when hosts and users rely on the name and description to decide whether to approve a call.

## In production

The MCP specification's rule for the stdio transport is short: the server must not write anything to its standard output that is not a valid MCP message, and it may write logs to standard error. The specification also separates two kinds of failure. A protocol-level problem, such as an unknown method, is a JSON-RPC error. A failure inside a tool is returned as a normal result with `isError` set to true, so that the model can see it and react.

Design to both rules from the start. Send all logging to stderr and check that the libraries you import do the same; the embedding library's progress bars are safe here only because they are written to stderr. For every way a tool can fail, decide what the model should read, and put that sentence in the error.

## Run it

```bash
python days/day-20-build-mcp-server/test_server.py                 # in-process smoke test
npx @modelcontextprotocol/inspector python days/day-20-build-mcp-server/rag_mcp_server.py
```

The first command needs no API key and prints the tool list, the document list, the start of a search result and the error case. The second opens the server in the official inspector, a browser UI where you can call each tool by hand and read the JSON-RPC messages in both directions.

## Exercises

1. Add `add_document(title, text)` that indexes new text at runtime.
2. Add a `category` enum argument to `search_docs` (reuse Day 11's mapping).
3. Expose `eval_set.json` as a resource and write a prompt that runs a mini evaluation.
