// Fails CI if any locale is missing a key that English has (or has extras).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "messages");
const flatten = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flatten(v, `${p}${k}.`) : [`${p}${k}`]));
const load = (f) => new Set(flatten(JSON.parse(readFileSync(join(dir, f), "utf8"))));
const base = load("en.json");
let failed = false;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "en.json")) {
  const keys = load(f);
  const missing = [...base].filter((k) => !keys.has(k));
  const extra = [...keys].filter((k) => !base.has(k));
  if (missing.length || extra.length) {
    failed = true;
    console.error(`${f}: missing ${missing.length} [${missing.join(", ")}], extra ${extra.length} [${extra.join(", ")}]`);
  } else console.log(`${f}: OK (${keys.size} keys)`);
}
process.exit(failed ? 1 : 0);
