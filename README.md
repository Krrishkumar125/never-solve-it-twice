# Never Solve It Twice

A support desk where a triage step and specialist agents share one context layer on Meko. Before working a ticket, the desk searches shared memory. If an approved fix for the same issue exists, it reuses it. If not, the specialist solves the ticket and proposes a fix, which stays pending until a human reviewer approves it. Only approved fixes are saved to shared memory, so a wrong fix does not spread.

Status: working core with a local stand-in for the context layer, plus a Meko MCP client. The Meko run has not been made yet because it needs a Meko API key.

## Run it

Requires Node.js 22 or newer. No packages to install.

```
npm test
npm run measure
```

`npm run measure` runs 36 synthetic tickets (12 issues, each asked 3 times in different words) twice: once with no shared memory, once with shared memory and approval. It writes `results/measure-local.json`.

## Run it against Meko

1. Create a free Meko account and a datapack.
2. Create an API key in the Meko portal under Settings, API Keys.
3. Put the key in the environment as `MEKO_API_KEY` and the datapack id as `MEKO_DATAPACK_ID`. Never write the key into a file.
4. Run `npm run measure:meko`.

The client connects to `https://mcp.mekodata.ai/mcp` and uses `context_search`, `memory_add` and `conversation_add_message`.

## Measurement note

The offline numbers use a fixed cost model: solving from scratch takes 6 steps and includes reading the runbook, and reusing a fix takes 3 steps. They show how the flow behaves, not measured model usage. The Meko run and a model-backed solver are needed for real token counts.

## Tests

`npm test` runs 10 tests: approval gating, rejection, idempotent review, reuse across two desks that share memory, the before and after measurement, and the Meko client's MCP request format.

## Data

All tickets are synthetic.

## License

MIT. See LICENSE.
