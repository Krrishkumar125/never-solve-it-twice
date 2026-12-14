import assert from "node:assert/strict";
import test from "node:test";
import { LocalMemory, MekoMemory, parseFixText, similarity } from "../src/memory.mjs";
import { SupportDesk } from "../src/desk.mjs";
import { buildTickets, solverFor } from "../src/tickets.mjs";
import { measure } from "../src/measure.mjs";

const solver = solverFor();

test("ticket set has 36 synthetic tickets and repeated issues", () => {
  const t = buildTickets();
  assert.equal(t.length, 36);
  assert.equal(new Set(t.map((x) => x.issueKey)).size, 12);
  assert.equal(t.filter((x) => x.occurrence > 1).length, 24);
});

test("similarity is high for reworded versions of the same issue", () => {
  assert.ok(similarity("Reset email never arrives", "Help: reset email never arrives") > 0.6);
  assert.ok(similarity("Reset email never arrives", "Sync stuck at 99 percent") < 0.3);
});

test("a fix is not reused until a reviewer approves it", async () => {
  const desk = new SupportDesk(new LocalMemory());
  const [first, second] = buildTickets().filter((t) => t.issueKey === "I04");
  const a = await desk.handle(first, solver);
  assert.equal(a.path, "solved");
  const b = await desk.handle(second, solver);
  assert.equal(b.path, "solved", "pending fix must not be reused");
  await desk.review(a.proposal, true);
  const third = buildTickets().filter((t) => t.issueKey === "I04")[2];
  const c = await desk.handle(third, solver);
  assert.equal(c.path, "reused");
  assert.equal(c.fix, a.fix);
});

test("a rejected fix is never reused", async () => {
  const desk = new SupportDesk(new LocalMemory());
  const same = buildTickets().filter((t) => t.issueKey === "I07");
  const a = await desk.handle(same[0], solver);
  await desk.review(a.proposal, false);
  const b = await desk.handle(same[1], solver);
  assert.equal(b.path, "solved");
});

test("review is idempotent and unknown proposals are refused", async () => {
  const desk = new SupportDesk(new LocalMemory());
  const a = await desk.handle(buildTickets()[0], solver);
  await desk.review(a.proposal, true);
  const again = await desk.review(a.proposal, false);
  assert.equal(again.already, true);
  assert.equal(again.status, "approved");
  assert.equal((await desk.review("P999", true)).ok, false);
});

test("a different specialist reuses a fix another specialist learned", async () => {
  const memory = new LocalMemory();
  const deskA = new SupportDesk(memory);
  const deskB = new SupportDesk(memory);
  const same = buildTickets().filter((t) => t.issueKey === "I10");
  const a = await deskA.handle(same[0], solver);
  await deskA.review(a.proposal, true);
  const b = await deskB.handle(same[1], solver);
  assert.equal(b.path, "reused");
  assert.equal(b.reusedFrom, "mobile");
});

test("shared memory cuts steps and tokens on repeat tickets without losing correctness", async () => {
  const r = await measure();
  assert.equal(r.tickets, 36);
  assert.ok(r.with_shared_memory.repeat.avg_steps < r.without_shared_memory.repeat.avg_steps);
  assert.ok(r.with_shared_memory.repeat.avg_tokens < r.without_shared_memory.repeat.avg_tokens);
  assert.equal(r.with_shared_memory.repeat.reused, 24);
  assert.equal(r.with_shared_memory.repeat.correct, 24);
  assert.equal(r.with_shared_memory.first_time.reused, 0);
});

test("without approval nothing is reused", async () => {
  const r = await measure({ approve: false });
  assert.equal(r.with_shared_memory.repeat.reused, 0);
  assert.equal(r.pending_left, 36);
});

test("Meko client needs a key and parses stored fix text", () => {
  const saved = process.env.MEKO_API_KEY;
  delete process.env.MEKO_API_KEY;
  assert.throws(() => new MekoMemory({}), /MEKO_API_KEY/);
  if (saved) process.env.MEKO_API_KEY = saved;
  const parsed = parseFixText("[fix][approved][I04] issue: Reset email never arrives | fix: Check spam | by: login");
  assert.deepEqual(parsed, { status: "approved", issueKey: "I04", issue: "Reset email never arrives", fix: "Check spam", learnedBy: "login" });
});

test("Meko client sends bearer auth and the datapack id over MCP", async () => {
  const seen = [];
  const fake = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, headers: init.headers, body });
    const reply = body.method === "tools/call" ? { jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify({ memory: [] }) }] } } : { jsonrpc: "2.0", id: body.id, result: {} };
    return new Response(body.id === undefined ? "" : JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "s1" } });
  };
  const m = new MekoMemory({ apiKey: "placeholder-not-a-key", datapackId: "dp1", fetchImpl: fake });
  await m.contextSearch("reset email");
  const call = seen.find((s) => s.body.method === "tools/call");
  assert.equal(call.body.params.name, "context_search");
  assert.equal(call.body.params.arguments.datapack_id, "dp1");
  assert.equal(call.headers.authorization, "Bearer placeholder-not-a-key");
  assert.equal(call.headers["mcp-session-id"], "s1");
});

test("triage routes a ticket to the specialist for its area", () => {
  const desk = new SupportDesk(new LocalMemory());
  assert.equal(desk.route({ area: "billing" }), "billing");
  assert.equal(desk.route({ area: "unknown" }), "general");
});
