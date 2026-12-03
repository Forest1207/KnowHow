import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";

const dir = path.join(projectRoot, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject");
let file;
try {
  file = readdirSync(dir).find((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
} catch {}
if (!file) throw new Error("No local D1 database yet. Start `npm run dev` once and open the app.");

const db = new DatabaseSync(path.join(dir, file));
const applied = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspaces'").get();
if (!applied) {
  const migrations = path.join(projectRoot, "drizzle");
  for (const name of readdirSync(migrations).filter((n) => n.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(path.join(migrations, name), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) db.exec(statement);
    }
  }
}
// This additive migration also upgrades existing local workspaces.
db.exec(readFileSync(path.join(projectRoot,'drizzle/0008_whiteboards.sql'),'utf8'));
db.exec(readFileSync(path.join(projectRoot,'drizzle/0009_research_dialogue.sql'),'utf8'));
const id = "local_seedy", now = Date.now();
db.prepare("INSERT OR IGNORE INTO auth_settings(key,value) VALUES('owner',?)").run(id);
db.prepare("INSERT OR IGNORE INTO members(id,role,active,created_at) VALUES(?,'owner',1,?)").run(id, now);
db.prepare("INSERT OR IGNORE INTO identities(id,member_id,provider,subject,email) VALUES(?,?,'chatgpt',?,?)")
  .run("chatgpt:" + id, id, id, "seedy@sites.test");
console.log(applied ? "Local identity registered." : "Migrations applied; local identity registered.");
