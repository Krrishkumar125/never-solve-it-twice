// Runs the same ticket stream with and without shared memory and compares first-time and repeat tickets.
import { LocalMemory } from "./memory.mjs";
import { NoMemoryDesk, SupportDesk } from "./desk.mjs";
import { KNOWLEDGE, buildTickets, solverFor } from "./tickets.mjs";

function summarize(log, tickets) {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const groups = { first: [], repeat: [] };
  for (const o of log) groups[byId.get(o.ticket).occurrence === 1 ? "first" : "repeat"].push(o);
  const avg = (arr, k) => (arr.length ? arr.reduce((s, o) => s + o[k], 0) / arr.length : 0);
  const fmt = (arr) => ({ tickets: arr.length, avg_steps: +avg(arr, "steps").toFixed(2), avg_tokens: +avg(arr, "tokens").toFixed(0), reused: arr.filter((o) => o.path === "reused").length, correct: arr.filter((o) => o.correct).length });
  return { first_time: fmt(groups.first), repeat: fmt(groups.repeat), total_tokens: log.reduce((s, o) => s + o.tokens, 0) };
}

export async function measure({ repeats = 3, memory = null, approve = true } = {}) {
  const tickets = buildTickets({ repeats });
  const solver = solverFor();

  const baseline = new NoMemoryDesk();
  for (const t of tickets) await baseline.handle(t, solver);

  const store = memory || new LocalMemory();
  await store.addKnowledge(KNOWLEDGE);
  const desk = new SupportDesk(store);
  const learnedBy = new Map();
  for (const t of tickets) {
    const o = await desk.handle(t, solver);
    if (o.path === "solved" && approve) await desk.review(o.proposal, true, "support lead");
    if (o.path === "reused") learnedBy.set(o.ticket, o.reusedFrom);
  }
  const crossAgent = [...learnedBy.entries()].filter(([id, from]) => from).length;

  return {
    context_layer: store.name,
    tickets: tickets.length,
    distinct_issues: new Set(tickets.map((t) => t.issueKey)).size,
    without_shared_memory: summarize(baseline.log, tickets),
    with_shared_memory: summarize(desk.log, tickets),
    reused_fixes: crossAgent,
    pending_left: desk.pending.filter((p) => p.status === "pending").length,
    memory_calls: store.calls,
  };
}
