# Day 21 - MCP clients: connecting Claude to MCP servers

**Goal:** write the host side - your own app that connects Claude to one or many MCP servers.

Yesterday's server works in hosts that other people built. To put it into your own product you need the other half: code that connects to MCP servers, presents their tools to Claude, and carries each tool call from the model to the right server and back. There are two ways to get it. You can run the MCP client yourself, which works with any server, including local ones. Or, for servers reachable on the public internet, you can hand the server's URL to the Messages API and let Anthropic's platform make the connection.

## Option A: your own client (local or remote servers)

An MCP host does four jobs, and `rag_common/mcp_bridge.py` does each in a few lines. First it **connects**. `MCPServerSpec` describes how to reach a server in one of three ways: a command to launch as a stdio subprocess, a URL for Streamable HTTP, or an in-process server object for tests. `MCPToolbox.__aenter__` opens one `mcp.Client` per spec and keeps them open for the life of the toolbox. Second it **lists tools** on each connection and converts them into Claude tool definitions. The conversion is direct because an MCP tool already has a name, a description and a JSON Schema for its input, which are the three fields the Messages API wants.

Third it **namespaces**. Two servers can both expose a tool called `search`, and tool names sent to the model must be unique, so each tool is exposed as `server__tool` (for example `handbook__search_docs`), cut to the API's 64-character limit, and a routing table remembers which client and which original name it maps to. Fourth it **loops**. `run_mcp_agent` is the tool loop of Day 15 with one change: when Claude returns a `tool_use` block, the name is looked up in the routing table, the call is forwarded with `client.call_tool`, and the text of the result is sent back as a `tool_result`, with `is_error` set if the server reported a failure.

```python
servers = [MCPServerSpec.python("handbook", "days/day-20-build-mcp-server/rag_mcp_server.py")]
answer = asyncio.run(run_mcp_agent("What is the refund policy?", servers))
```

The bridge is 140 lines, and you should read it once to know what a host does. For application code, the Anthropic SDK ships helpers that do the conversion for you: `async_mcp_tool` from `anthropic.lib.tools.mcp` wraps an MCP tool so the SDK's tool runner (Day 15) can call it.

## Option B: let the API connect for you (remote servers only)

If the server is reachable over HTTPS, you do not need a client at all. The Messages API has an **MCP connector**: you pass the server's URL in `mcp_servers` and enable its tools with an `mcp_toolset` entry in `tools`, and Anthropic's platform connects to the server, lists the tools, executes the calls and runs the whole tool loop inside one API request. Both halves are required. A server listed in `mcp_servers` without a matching `mcp_toolset` is rejected as a validation error.

The connector removes code and adds two constraints. It cannot reach a stdio server or anything on `localhost` or a private network, because the connection is made from Anthropic's side. And the tool calls happen out of your sight, so you cannot insert an approval step or a permission check between the model's request and the tool's execution. Use Option B for public, read-only servers, and Option A whenever a tool is local, private or needs a guard. The request below is complete; note the dated beta flag, which the connector requires.

```python
client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=16000,
    betas=["mcp-client-2025-11-20"],
    mcp_servers=[{"type": "url", "url": "https://example.com/mcp", "name": "docs"}],
    tools=[{"type": "mcp_toolset", "mcp_server_name": "docs"}],   # both halves are required
    messages=[{"role": "user", "content": "Search the docs for ..."}],
)
```

## Worked example: two servers, one question

Run `mcp_agent.py --multi "How much is Pro for a year, and what's 15% of that?"`. The toolbox starts two subprocesses, the handbook server from Day 20 and `calculator_server.py`, and lists their tools. Claude is offered four: `handbook__search_docs`, `handbook__list_documents`, `handbook__get_document` and `calc__calculate`. Nothing in the question says which server to use; the model chooses from the names and descriptions.

A typical run takes three model turns. In turn 1, Claude calls `handbook__search_docs` with a query about the Pro plan's yearly price. The bridge strips the prefix, calls `search_docs` on the handbook client, and returns passages that include "Price: $79 per month, or $790 per year". In turn 2, Claude calls `calc__calculate` with `790 * 0.15`, which the bridge routes to the calculator client; the result is `118.5`. In turn 3, Claude answers: $790 per year, and 15% of that is $118.50, citing the pricing chunk. Two servers that know nothing about each other were combined by the model, and the only code involved was the routing table.

## What it costs and where it breaks

Connections are the new cost. Starting a stdio server means launching a process, and the handbook server builds its index at startup, so opening a fresh toolbox for every question pays that price every time. `run_mcp_agent` accepts an already-open `toolbox` for this reason: a long-running service should open its connections once and reuse them. Each connected server also adds all of its tool definitions to every request, as on Day 19, which is why the function takes `allowed_tools`, a set of exposed names that limits what a given agent may call.

The first-time mistakes are about the boundary between your code and someone else's server. Results from an MCP server are untrusted text: a document it returns may contain instructions aimed at the model, so treat tool output as data and keep destructive tools behind a confirmation (Day 29). Blocking the event loop is the second: the SDK call is synchronous, and the bridge runs it with `asyncio.to_thread` so that server connections stay responsive while the model is thinking. The third is forgetting the turn limit, 15 here, without which a confused agent loops until your budget ends. `calculator_server.py` also shows how to restrict `eval`: built-ins are removed and only six `math` names are allowed.

## In production

Claude Code is an MCP host you can inspect, and it makes the same choices as this bridge. It presents every MCP tool to the model under a namespaced name of the form `mcp__<server>__<tool>`, so two servers can never collide, and its permission settings allow or deny tools by those exposed names. A server's tools are therefore governed by rules the user writes against names the host controls, and not by anything the server says about itself.

Build your own host the same way. Namespace every tool at the point where you list it, make the exposed name the unit of permission (as `allowed_tools` does here), and decide per name which calls run automatically and which wait for a person.

## Run it

```bash
python days/day-21-mcp-client/mcp_agent.py "What's the refund policy for annual plans, and how do I request one?"
python days/day-21-mcp-client/mcp_agent.py --multi "How much is Pro for a year, and what's 15% of that?"
```

The first command connects one server and should cite two chunks, the refund rules and the request procedure. `--multi` connects two servers at once. In both, each `->` line shows the namespaced tool Claude chose and its JSON arguments.

## Exercises

1. Add a third server: the official filesystem server (`npx -y @modelcontextprotocol/server-filesystem <dir>`).
2. Run the Day 20 server with `--http` and connect with `MCPServerSpec(name="docs", url="http://localhost:8000/mcp")`.
3. Add a confirmation step before any tool whose name starts with `write_` or `delete_`.
