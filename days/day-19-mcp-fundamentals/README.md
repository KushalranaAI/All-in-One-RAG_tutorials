# Day 19 - MCP fundamentals: the Model Context Protocol

**Goal:** understand what MCP is, why it exists, and its three building blocks.

The tools you wrote on Days 15 and 16 are Python functions inside your own script. Nobody else's application can call them, and your script cannot call the tools someone else wrote for theirs. The **Model Context Protocol (MCP)** is an open standard, published by Anthropic in November 2024, that defines how an AI application discovers and calls capabilities provided by a separate program. A retriever written once as an MCP server can be used from Claude Desktop, Claude Code, an IDE or your own agent without changing a line of it.

## The problem MCP solves

Before a shared protocol, every pairing of application and data source needed its own connector. A chat app that wanted Slack, a database and a document store wrote three integrations against three APIs, each with its own way of describing functions, passing arguments and reporting errors. A second app repeated all three. With N applications and M sources, the ecosystem maintains up to N × M integrations: 4 applications and 6 sources are 24 connectors.

A protocol turns the product into a sum. Each source is wrapped once as a server and each application implements the client side once, so the same 4 applications and 6 sources need 4 + 6 = 10 implementations, and adding a seventh source is one piece of work that all four applications gain at once. This is the arrangement the Language Server Protocol brought to editors and programming languages, and the MCP specification names it as an inspiration. What the protocol standardises is narrow: how capabilities are listed, how they are invoked, and how results and errors come back. It says nothing about which model you use.

## Architecture

MCP has three roles. The **host** is the application the user talks to, the thing that contains the model and the conversation: Claude Desktop, Claude Code, an IDE, or the agent you write on Day 21. A **server** is a program that exposes capabilities. A **client** is the component inside the host that holds a connection to one server; a host connected to three servers runs three clients. The model never speaks MCP. The host lists the servers' capabilities, presents them to the model as ordinary tool definitions (Day 15), and translates the model's `tool_use` blocks into protocol calls.

Messages are **JSON-RPC 2.0**: a request is a JSON object with an `id`, a `method` name and `params`, and the response carries the same `id` with a `result` or an `error`. A session opens with an `initialize` exchange in which the two sides state the protocol version and the capabilities they support. After that the client calls methods such as `tools/list` and `tools/call`. The second of these, for the `add` tool in `hello_server.py`, looks like this on the wire:

```json
{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "add", "arguments": {"a": 2, "b": 40}}}
{"jsonrpc": "2.0", "id": 2, "result": {"content": [{"type": "text", "text": "42.0"}], "isError": false}}
```

```text
┌────────────── Host (Claude Desktop / Claude Code / your app) ──────────────┐
│   LLM  ◄──►  MCP client ─────┐   MCP client ───────┐                       │
└──────────────────────────────│─────────────────────│───────────────────────┘
                     stdio or HTTP            stdio or HTTP
                               ▼                     ▼
                      MCP server: handbook    MCP server: database
                      (tools, resources,      (tools: run_sql, ...)
                       prompts)
```

## The three primitives

A server can expose three kinds of capability, and the difference between them is who decides to use each. **Tools** are functions the model decides to call, with a name, a description and a JSON Schema for the input, exactly as on Day 15. They are the primitive that matters most for RAG: a `search_docs(query)` tool is retrieval offered to any agent. Because the model chooses when to call them, tools can have side effects, and hosts typically ask the user before running one.

**Resources** are pieces of data identified by a URI, such as `info://today` in the demo or `handbook://pricing`, that the application or the user attaches to the conversation. The model does not fetch them on its own initiative; the host decides what to load. **Prompts** are reusable message templates with arguments, which the user picks explicitly, often from a slash-command menu. `hello_server.py` shows one of each in about 30 lines: a decorated function for the tool `add`, one for the resource and one for the prompt `explain(topic)`. The SDK derives each tool's input schema from the function's type hints and its description from the docstring.

| Primitive | Controlled by | Example | RAG use |
| --- | --- | --- | --- |
| **Tools** | the model (it decides to call them) | `search_docs(query)` | retrieval as a tool (agentic RAG) |
| **Resources** | the application/user (attached as context) | `handbook://pricing` | expose documents to read |
| **Prompts** | the user (picked from a menu, like slash commands) | `answer_with_citations` | reusable RAG prompt templates |

## Transports

The protocol is independent of how the bytes travel, and two transports are standard. With **stdio**, the host launches the server as a child process and exchanges messages over its standard input and output. There is no network, no port and no authentication, because the server runs on the user's machine with the user's permissions. It is the default for local tools, and `mcp.run()` at the bottom of `hello_server.py` uses it.

With **Streamable HTTP**, the server is a web service at a URL. Many clients can connect, the server can be remote, and it can require authorisation, for which the specification uses OAuth. Choose stdio for anything that reads local files or is used by one person, and HTTP when a team shares one deployment of the server or the data must stay behind a service boundary. The server code is the same in both cases; only the `run` call changes, as Day 20 shows.

## What it costs and where it breaks

MCP adds a process boundary and a serialisation step to every tool call, which is negligible next to a model call. The cost that matters is context. A host loads the definitions of every tool from every connected server into the model's prompt on every request. Five servers with ten tools each, at about 150 tokens per definition, are 7,500 input tokens before the user has typed a word, and a model choosing among fifty tools picks the wrong one more often than a model choosing among five.

The other costs are operational and security-related. A stdio server is a program you run locally with your own permissions, so installing one means trusting its author as you would any executable. Tool descriptions and tool results are text that enters the model's context, so a malicious or compromised server can use them to carry instructions (Day 29). The first-time mistakes are milder: writing to standard output from a stdio server, which corrupts the protocol stream; exposing a thin wrapper per API endpoint instead of a few task-level tools; and using a tool where a resource fits, so the model must decide to fetch something the application always needs.

## In production

MCP's wire format follows a design that had already worked once. The specification states that it takes inspiration from the Language Server Protocol, which standardised how editors talk to language tooling so that one language server serves every editor. As with LSP, the value came from adoption on both sides: Anthropic published the specification with SDKs and reference servers in November 2024, and other model providers, including OpenAI in March 2025, added client support to their own agent tooling.

The practical consequence is a default. When you need to give a model access to a system, look for an existing MCP server first, and when you write the integration yourself, write it as an MCP server. The same code then works in every host you use now and later.

## Run it

```bash
python days/day-19-mcp-fundamentals/inspect_server.py
```

This connects an MCP client in-process to the server in `hello_server.py`. It prints the tool with its generated input schema, the resource URIs and the prompt names, then calls `add(2, 40)`, reads `info://today` and renders the `explain` prompt. To watch the JSON-RPC traffic, open the server in the official inspector: `npx @modelcontextprotocol/inspector python days/day-19-mcp-fundamentals/hello_server.py`.

> This course uses the official Python SDK, `mcp` v2 (`from mcp.server.mcpserver import MCPServer`).
> In v1 the same class was called `FastMCP`, and older tutorials online use that name.

## Exercises

1. Add a tool `word_count(text)` and a resource `notes://today`.
2. Add a prompt that takes a `topic` argument and returns a two-message conversation.
3. Read the JSON-RPC messages: run the server with the inspector and watch the traffic.
