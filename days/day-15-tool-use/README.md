# Day 15 - Tool use: letting Claude call your functions

**Goal:** understand the tool-use loop - the foundation of agents, agentic RAG and MCP.

Until now your code decided everything: it always retrieved once, with the user's question, and then called the model. **Tool use** reverses the control. You describe functions the model may call, and the model decides whether to call one, with what arguments, and what to do with the result. The model never executes anything. It emits a structured request, your code runs the function, and you send the result back. That request-and-reply cycle, repeated until the model stops asking, is the entire mechanism behind agents, agentic RAG (Day 16) and MCP (Day 19).

## How tool use works

A **tool** is a function described to the model by three things: a `name`, a `description` in plain language, and an `input_schema`, a JSON Schema that defines the arguments. You pass a list of these in the `tools` parameter of the request. The model reads them as part of its prompt. When it judges that a tool would help, it does not answer in text; the response comes back with `stop_reason == "tool_use"` and its `content` contains a `tool_use` block such as `{"id": "toolu_...", "name": "search_docs", "input": {"query": "refunds"}}`.

Your code now has a job. Append the assistant's response to the message list unchanged, look up the function by name, call it with the given input, and append a `user` message containing a `tool_result` block that carries the same `tool_use_id` and the function's output. Then call the API again with the whole list. The model reads the result and either requests another tool or writes its final answer, which arrives with `stop_reason == "end_turn"`. The API is stateless, so the growing message list is the only memory the conversation has.

```text
user ─► Claude ──tool_use──► your code runs search_docs() ──tool_result──► Claude ──► final answer
                 ▲                                                            │
                 └──────────────── may call more tools ◄──────────────────────┘
```

## Worked example: one question, three model calls

`manual_loop.py` asks "I'm a student. What would one year of the Pro plan cost me if I pay monthly?" with two tools, `search_docs` and `calculator`. A typical run goes like this. Call 1: the model returns a `tool_use` block for `search_docs` with a query about Pro pricing and student discounts. Your code returns the three best chunks, which include "Price: $79 per month" and "Students and non-profits receive 50% off the Pro plan". Call 2: the model returns a `tool_use` block for `calculator` with the expression `79 * 12 * 0.5`. Your code evaluates it and returns `474.0`. Call 3: the model writes the answer, $474 for the year, with `stop_reason == "end_turn"`.

Count the tokens, because every call resends everything before it. Assume 300 tokens for the system prompt and tool definitions, 30 for the question, 450 for the search result, and about 40 for each `tool_use` block. Call 1 sends 330 input tokens. Call 2 sends 330 + 40 + 450 = 820. Call 3 sends 820 + 40 + 10 = 870. The total is 2,020 input tokens and three round trips for a question that a fixed pipeline would answer in one call of about 800 tokens. The agent earned that cost here: it noticed that the question needed arithmetic and did not attempt it in its head.

## Writing good tools

The model chooses tools from their descriptions alone, so a description is a prompt and deserves the same care. State what the tool does, when to use it, what it returns and what it cannot do. "Search the Nimbus Cloud handbook. Returns the most relevant passages with their ids." tells the model both the purpose and the shape of the output. Keep inputs few and typed, and use an `enum` wherever the set of valid values is fixed, so that the model cannot invent a value. Setting `strict: true` on a tool definition makes the API guarantee that the input matches your schema exactly.

Results deserve equal care, because every result is appended to the conversation and paid for on each later call. Return the passage, not the whole document; return compact text or JSON, not a raw API payload. When a tool fails, do not let the exception crash the loop. Return a `tool_result` with `is_error: true` and a message that says what went wrong, as both `manual_loop.py` and `rag_common.run_tool_loop` do; the model can often correct its input and retry. Finally, the model may request several tools in one turn. Run them all and return all the results in a single `user` message, one `tool_result` per `tool_use_id`.

## Three ways to run the loop

The loop is about 20 lines, and you should write it by hand once, which is what `manual_loop.py` is for: a `while True` around `create(...)`, a check on `stop_reason`, a `for` over the content blocks, and one append per turn. `rag_common.run_tool_loop` is the same loop as a function, with two additions you will want in every real system: a `max_turns` limit (12 by default) that raises an error instead of looping forever, and a `verbose` flag that prints each call.

The Anthropic SDK also ships a **tool runner** that removes the loop from your code. In `tool_runner.py` you decorate a typed Python function with `@beta_tool`; the SDK builds the JSON Schema from the type hints and the description from the docstring, and `client.beta.messages.tool_runner(...)` returns an iterator that yields one message per model turn while running your functions in between. Use the runner by default in application code, and the manual loop when you need to intervene between steps, for example to ask a human to approve a call.

| Way | When |
| --- | --- |
| Manual loop (`manual_loop.py`) | learning, full control, human approval between steps |
| `rag_common.run_tool_loop` | the same loop as a reusable function (used in later days) |
| SDK **tool runner**: `client.beta.messages.tool_runner(tools=[...])` with `@beta_tool` functions | application code; the SDK runs the loop |

## What it costs and where it breaks

A tool loop costs one model call per step, and the input of each call includes all previous steps. For n steps with results of similar size, total input tokens grow roughly with n squared, and latency is the sum of n model calls plus the tools themselves. The number of steps is decided by the model at run time, so cost per question is variable where a pipeline's was fixed. Put a ceiling on turns, and log the count per request.

The first-time mistakes are mostly protocol errors. Appending only the text of the assistant's reply, and not the full `content` with its `tool_use` blocks, makes the next request invalid, because every `tool_result` must answer a `tool_use` in the preceding assistant message. Splitting parallel results across several messages teaches the model to stop calling tools in parallel. Matching on the serialised input string instead of reading the parsed `block.input` breaks when the escaping changes. And handing the model an `eval` or a shell without restriction is a security hole: `calculator` accepts only digits, arithmetic operators, parentheses, dots and spaces before it evaluates anything.

## In production

Anthropic's engineering post "Building effective agents" (December 2024) describes what its team learned building a coding agent for the SWE-bench benchmark: they spent more time optimising the tools than the overall prompt. One example is concrete. The model made mistakes with a tool that took relative file paths once the agent had changed directory, so they changed the tool to require absolute paths, and the model then used it without error.

Take the method from that story. When an agent misuses a tool, do not add a warning to the system prompt first. Read the failing calls, and change the tool's name, description or parameters so that the mistake cannot be expressed.

## Run it

```bash
python days/day-15-tool-use/manual_loop.py
python days/day-15-tool-use/tool_runner.py
```

The first script prints the `stop_reason` of every model call and each tool call with its JSON input, then the final answer; count the calls and compare with the trace above. The second answers a question about regions using the SDK's runner, printing each tool call and the text as the turns complete.

## Exercises

1. Add a `get_plan_price(plan: enum)` tool backed by a Python dict. Ask "What's 3 Pro seats for a year?"
2. Make a tool raise an exception and watch Claude react to the `is_error` result.
3. Print every message in the history to see exactly what goes over the wire.
