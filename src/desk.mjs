// Support desk: a triage agent and specialist agents share one context layer.
// Flow per ticket: triage searches shared memory -> reuse an approved fix, or solve and propose a fix.
// A proposed fix stays pending until a human reviewer approves it. Only approved fixes are reused.

import { similarity } from "./memory.mjs";

export const REUSE_THRESHOLD = 0.45;

// Cost model used for the offline measurement. Steps are agent actions; tokens are counted from text.
export const SOLVE_STEPS = 6; // read ticket, search docs, diagnose, try fix, verify, write reply
export const REUSE_STEPS = 3; // read ticket, search memory, apply known fix

export function countTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

export class SupportDesk {
  constructor(memory, { specialists = ["billing", "login", "sync", "mobile"], clock = () => Date.now() } = {}) {
    this.memory = memory;
    this.specialists = specialists;
    this.clock = clock;
    this.pending = [];
    this.log = [];
  }

  route(ticket) {
    return this.specialists.includes(ticket.area) ? ticket.area : "general";
  }

  async findApprovedFix(ticket) {
    const found = await this.memory.contextSearch(ticket.subject + " " + ticket.body, { limit: 5 });
    let best = null;
    for (const m of found.memory) {
      const parsed = m.issue ? m : null;
      if (!parsed || m.status !== "approved") continue;
      const score = similarity(ticket.subject + " " + ticket.body, m.issue);
      if (!best || score > best.score) best = { ...m, score };
    }
    return best && best.score >= REUSE_THRESHOLD ? best : null;
  }

  /**
   * Handle one ticket. solver(ticket) stands for the specialist working it out from scratch.
   * Returns the outcome with steps and tokens used.
   */
  async handle(ticket, solver) {
    const started = this.clock();
    const specialist = this.route(ticket);
    let steps = 1;
    let tokens = countTokens(ticket.subject + ticket.body);
    const fix = await this.findApprovedFix(ticket);
    steps += 1;
    let outcome;
    if (fix) {
      steps += REUSE_STEPS - 2;
      tokens += countTokens(fix.fix) + 40;
      outcome = { ticket: ticket.id, specialist, path: "reused", fix: fix.fix, reusedFrom: fix.learnedBy, memoryId: fix.id, correct: fix.issueKey === ticket.issueKey };
    } else {
      const solved = solver(ticket);
      steps += SOLVE_STEPS - 2;
      tokens += solved.tokensUsed;
      const proposal = { id: "P" + (this.pending.length + 1), issueKey: ticket.issueKey, issue: ticket.subject + " " + ticket.body, fix: solved.fix, learnedBy: specialist, status: "pending", fromTicket: ticket.id };
      this.pending.push(proposal);
      outcome = { ticket: ticket.id, specialist, path: "solved", fix: solved.fix, proposal: proposal.id, correct: solved.correct !== false };
    }
    outcome.steps = steps;
    outcome.tokens = tokens;
    outcome.ms = this.clock() - started;
    await this.memory.conversationAdd({ ticket: ticket.id, agent: specialist, path: outcome.path });
    await this.memory.trace({ ticket: ticket.id, agent: "triage", routedTo: specialist, path: outcome.path, memoryId: outcome.memoryId || null });
    this.log.push(outcome);
    return outcome;
  }

  /** Human review. Approving saves the fix to shared memory; rejecting drops it. */
  async review(proposalId, approve, reviewer = "reviewer") {
    const p = this.pending.find((x) => x.id === proposalId);
    if (!p) return { ok: false, reason: "No such proposal." };
    if (p.status !== "pending") return { ok: true, status: p.status, already: true };
    p.status = approve ? "approved" : "rejected";
    p.reviewer = reviewer;
    if (approve) await this.memory.memoryAdd({ issueKey: p.issueKey, issue: p.issue, fix: p.fix, learnedBy: p.learnedBy, status: "approved", approvedBy: reviewer });
    return { ok: true, status: p.status };
  }

  async approveAll(reviewer = "reviewer") {
    for (const p of this.pending) if (p.status === "pending") await this.review(p.id, true, reviewer);
  }
}

/** Baseline desk without shared memory: every ticket is solved from scratch. */
export class NoMemoryDesk {
  constructor() {
    this.log = [];
  }

  async handle(ticket, solver) {
    const solved = solver(ticket);
    const outcome = { ticket: ticket.id, path: "solved", steps: SOLVE_STEPS, tokens: countTokens(ticket.subject + ticket.body) + solved.tokensUsed, correct: solved.correct !== false };
    this.log.push(outcome);
    return outcome;
  }
}
