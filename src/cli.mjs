import { writeFileSync } from "node:fs";
import { MekoMemory } from "./memory.mjs";
import { measure } from "./measure.mjs";

const cmd = process.argv[2] || "measure";
const useMeko = process.argv.includes("--meko");

function table(r) {
  const rows = [
    ["without shared memory", "first time", r.without_shared_memory.first_time],
    ["without shared memory", "repeat", r.without_shared_memory.repeat],
    ["with shared memory", "first time", r.with_shared_memory.first_time],
    ["with shared memory", "repeat", r.with_shared_memory.repeat],
  ];
  const lines = ["| Desk | Tickets | Count | Avg steps | Avg tokens | Reused | Correct |", "|---|---|---|---|---|---|---|"];
  for (const [desk, kind, g] of rows) lines.push("| " + [desk, kind, g.tickets, g.avg_steps, g.avg_tokens, g.reused, g.correct].join(" | ") + " |");
  return lines.join("\n");
}

if (cmd === "measure" || cmd === "demo") {
  let memory = null;
  if (useMeko) {
    if (!process.env.MEKO_API_KEY) {
      console.error("MEKO_API_KEY is not set. Set it in the environment, never in a file.");
      process.exit(2);
    }
    memory = new MekoMemory();
  }
  const r = await measure({ memory });
  console.log("Context layer: " + r.context_layer + ", tickets: " + r.tickets + ", distinct issues: " + r.distinct_issues);
  console.log(table(r));
  if (cmd === "measure") {
    const out = new URL("../results/measure-" + r.context_layer + ".json", import.meta.url);
    writeFileSync(out, JSON.stringify(r, null, 2) + "\n");
    console.log("Wrote " + out.pathname);
  }
} else {
  console.error("Usage: node src/cli.mjs measure|demo [--meko]");
  process.exit(1);
}
