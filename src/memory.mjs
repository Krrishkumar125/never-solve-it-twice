// Context layer interface used by the agents.
// LocalMemory is an in-process stand-in with the same operations, used by tests and offline runs.
// MekoMemory talks to Meko Cloud over MCP (https://mcp.mekodata.ai/mcp) with MEKO_API_KEY and MEKO_DATAPACK_ID.

const STOP = new Set("a an the is are was were be to of in on for and or it its this that with my i we you our your can not no do does did how what why when from at as by me please hi hello".split(" "));

export function tokens(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w));
}

export function similarity(a, b) {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter += 1;
  return inter / Math.sqrt(A.size * B.size);
}

export class LocalMemory {
  constructor() {
    this.name = "local";
    this.memories = [];
    this.knowledge = [];
    this.conversations = [];
    this.traces = [];
    this.calls = { context_search: 0, memory_add: 0, conversation_add_message: 0, knowledgebase_upload: 0 };
  }

  async addKnowledge(docs) {
    this.calls.knowledgebase_upload += 1;
    for (const d of docs) this.knowledge.push({ id: "K" + (this.knowledge.length + 1), ...d });
  }

  async contextSearch(query, { limit = 3 } = {}) {
    this.calls.context_search += 1;
    const score = (text) => similarity(query, text);
    const memory = this.memories
      .map((m) => ({ ...m, score: score(m.issue + " " + m.fix + " " + (m.tags || []).join(" ")) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    const knowledge = this.knowledge
      .map((k) => ({ ...k, score: score(k.title + " " + k.text) }))
      .filter((k) => k.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return { memory, knowledge_base: knowledge, conversation: [] };
  }

  async memoryAdd(record) {
    this.calls.memory_add += 1;
    const m = { id: "M" + (this.memories.length + 1), status: "approved", ...record };
    this.memories.push(m);
    return m;
  }

  async conversationAdd(turn) {
    this.calls.conversation_add_message += 1;
    this.conversations.push(turn);
  }

  async trace(event) {
    this.traces.push({ at: new Date().toISOString(), ...event });
  }
}

/** Minimal MCP client over Streamable HTTP, JSON responses or SSE data lines. */
export class MekoMemory {
  constructor({ apiKey = process.env.MEKO_API_KEY, datapackId = process.env.MEKO_DATAPACK_ID, url = process.env.MEKO_MCP_URL || "https://mcp.mekodata.ai/mcp", fetchImpl = fetch } = {}) {
    if (!apiKey) throw new Error("MEKO_API_KEY is not set");
    this.name = "meko";
    this.apiKey = apiKey;
    this.datapackId = datapackId;
    this.url = url;
    this.fetch = fetchImpl;
    this.sessionId = null;
    this.nextId = 1;
    this.ready = null;
    this.calls = {};
  }

  headers() {
    const h = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: "Bearer " + this.apiKey,
      "user-agent": "meko-mcp-installer/1.0",
    };
    if (this.sessionId) h["mcp-session-id"] = this.sessionId;
    return h;
  }

  async rpc(method, params, notify = false) {
    const body = notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: this.nextId++, method, params };
    const res = await this.fetch(this.url, { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    if (!res.ok) throw new Error("Meko MCP " + method + " failed: HTTP " + res.status);
    if (notify) return null;
    const text = await res.text();
    if ((res.headers.get("content-type") || "").includes("text/event-stream")) {
      const line = text.split(/\r?\n/).find((l) => l.startsWith("data:"));
      return line ? JSON.parse(line.slice(5).trim()) : null;
    }
    return text ? JSON.parse(text) : null;
  }

  async init() {
    if (!this.ready) {
      this.ready = (async () => {
        await this.rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "never-solve-it-twice", version: "0.1.0" } });
        await this.rpc("notifications/initialized", {}, true);
      })();
    }
    return this.ready;
  }

  async callTool(name, args) {
    await this.init();
    this.calls[name] = (this.calls[name] || 0) + 1;
    const withPack = this.datapackId ? { datapack_id: this.datapackId, ...args } : args;
    const res = await this.rpc("tools/call", { name, arguments: withPack });
    if (res && res.error) throw new Error("Meko tool " + name + " error: " + JSON.stringify(res.error).slice(0, 300));
    const result = res && res.result;
    if (result && result.isError) throw new Error("Meko tool " + name + " returned an error: " + JSON.stringify(result.content).slice(0, 300));
    return MekoMemory.parseContent(result);
  }

  static parseContent(result) {
    if (!result) return null;
    if (result.structuredContent) return result.structuredContent;
    const text = (result.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    try { return JSON.parse(text); } catch { return { text }; }
  }

  static list(parsed, keys) {
    if (!parsed) return [];
    if (Array.isArray(parsed)) return parsed;
    for (const k of keys) if (Array.isArray(parsed[k])) return parsed[k];
    return [];
  }

  async contextSearch(query, { limit = 3 } = {}) {
    const parsed = await this.callTool("context_search", { query, limit });
    const memory = MekoMemory.list(parsed && parsed.memory, ["results", "memories", "items"]).map((m) => ({
      id: m.id || m.memory_id,
      issue: m.issue || "",
      fix: m.fix || m.memory || m.text || m.content || "",
      status: m.status || (m.metadata && m.metadata.status) || "approved",
      score: m.score ?? m.relevance ?? 0,
      raw: m,
    }));
    const knowledge = MekoMemory.list(parsed && (parsed.knowledge_base || parsed.knowledge), ["results", "items"]);
    return { memory, knowledge_base: knowledge, conversation: MekoMemory.list(parsed && parsed.conversation, ["results"]) };
  }

  async memoryAdd(record) {
    // The record is stored as text with a small header so it can be read back by any agent.
    const text = "[fix][" + record.status + "][" + record.issueKey + "] issue: " + record.issue + " | fix: " + record.fix + " | by: " + record.learnedBy;
    return this.callTool("memory_add", { text, metadata: { status: record.status, issue_key: record.issueKey, learned_by: record.learnedBy } });
  }

  async conversationAdd(turn) {
    return this.callTool("conversation_add_message", turn);
  }

  async addKnowledge() {
    // Knowledge base documents are uploaded in the Meko portal for the demo datapack.
    return null;
  }

  async trace(event) {
    this.lastTrace = event;
  }
}

/** Reads back a fix stored by memoryAdd on Meko. */
export function parseFixText(text) {
  const m = String(text || "").match(/^\[fix\]\[(approved|pending|rejected)\]\[([^\]]*)\] issue: (.*?) \| fix: (.*?) \| by: (.*)$/s);
  if (!m) return null;
  return { status: m[1], issueKey: m[2], issue: m[3], fix: m[4], learnedBy: m[5] };
}
