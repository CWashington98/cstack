#!/usr/bin/env node
// Print a candidate batch. No network, writes, approvals or dispatch.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
const kinds = new Set(["review", "test", "build", "ios", "android", "qa", "research"]);
const text = v => typeof v === "string" && v.trim() !== "";
function validPath(path) {
  return (
    text(path) &&
    !/[\\:*?[\]{}\x00-\x1f]/.test(path) &&
    path.split("/").every(part => part.trim() === part && !["", ".", ".."].includes(part))
  );
}
function overlaps(a, b) {
  const x = a.normalize().toLowerCase() + "/";
  const y = b.normalize().toLowerCase() + "/";
  return x.startsWith(y) || y.startsWith(x);
}
export function selectWork(input, plan, head) {
  requireValue(
    input.state === "ready" && text(plan.change) && plan.change === input.changeName,
    "Wrong change or unavailable tasks"
  );
  requireValue(
    text(plan.approval) && /^[a-f0-9]{40}$/.test(head) && plan.head === head,
    "Check approval and exact commit"
  );
  const tasks = new Map(input.tasks.map(t => [t.id, t]));
  requireValue(
    tasks.size &&
      tasks.size === input.tasks.length &&
      input.tasks.every(t => text(t.id) && typeof t.done === "boolean"),
    "Invalid or duplicate task"
  );
  function ids(list) {
    requireValue(
      Array.isArray(list) && list.every(id => tasks.has(id)) && new Set(list).size === list.length,
      "Unknown or duplicate task ID"
    );
    return new Set(list);
  }
  const approved = ids(plan.approved),
    gates = ids(plan.gates),
    running = ids(plan.running ?? []);
  const jobs = new Map();
  for (const job of plan.jobs) {
    requireValue(
      tasks.has(job.id) && !jobs.has(job.id) && kinds.has(job.kind),
      "Unknown or duplicate job or kind"
    );
    requireValue(
      Array.isArray(job.writes) && job.writes.every(validPath),
      "Use literal repo-relative write paths"
    );
    ids(job.after);
    jobs.set(job.id, job);
  }
  const reserved = [],
    ready = [],
    held = [];
  for (const id of running) {
    requireValue(jobs.has(id), "Missing running job");
    reserved.push(jobs.get(id));
  }
  function holdReason(id, job) {
    if (gates.has(id)) return "Owner decision";
    if (running.has(id)) return "Already running";
    if (!approved.has(id)) return "Outside approved scope";
    if (!job) return "Missing job";
    const waiting = job.after.filter(dep => !tasks.get(dep).done);
    if (waiting.length) return "Waiting for " + waiting.join(", ");
    const owner = reserved.find(other => other.writes.some(a => job.writes.some(b => overlaps(a, b))));
    if (owner) return "Write area reserved by " + owner.id;
  }
  for (const { id, done } of tasks.values()) {
    if (done) continue;
    const job = jobs.get(id);
    const reason = holdReason(id, job);
    if (reason) held.push({ id, reason });
    else {
      ready.push(job);
      reserved.push(job);
    }
  }
  return { ready, held };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [input, scope] = process.argv.slice(2);
    requireValue(input && scope, "Usage: node select-work.mjs APPLY.json SCOPE.json");
    const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
    requireValue(!git("status", "--porcelain", "--untracked-files=all"), "Use a clean checkout");
    const read = path => JSON.parse(readFileSync(path, "utf8"));
    const head = git("rev-parse", "HEAD");
    const data = read(input);
    const result = selectWork(data, read(scope), head);
    console.log(JSON.stringify({ head, change: data.changeName, ...result }, null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
