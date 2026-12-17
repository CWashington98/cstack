import test from "node:test";
import assert from "node:assert/strict";
import { selectWork } from "../skills/run-on-fleet/scripts/select-work.mjs";

const head = "ab".repeat(20);
const input = {
  changeName: "upload",
  state: "ready",
  tasks: ["test", "app", "app/ui", "owner", "schema", "done", "ios"].map(id => ({
    id,
    description: id,
    done: id === "done"
  }))
};
const job = (id, writes = [], after = []) => ({ id, writes, after, kind: "test" });
const scope = {
  change: "upload",
  head,
  approval: "record-1",
  approved: ["test", "app", "app/ui", "done", "ios"],
  gates: ["owner"],
  jobs: [
    job("done"),
    job("test", [], ["done"]),
    job("app", ["src/app"]),
    job("app/ui", ["src/app/ui.tsx"]),
    job("schema", ["db"], ["owner"]),
    { ...job("ios"), kind: "ios" }
  ]
};
const pick = (plan = scope, tasks = input) => selectWork(tasks, plan, head);
test("plan selects independent approved tasks and reports why remaining work waits", () => {
  const r = pick();
  assert.deepEqual(
    r.ready.map(x => x.id),
    ["test", "app", "ios"]
  );
  assert.deepEqual(r.held.map(x => x.id).sort(), ["app/ui", "owner", "schema"]);
  assert.match(r.held.find(x => x.id === "app/ui").reason, /app/);
  assert.equal(r.ready.at(-1).kind, "ios");
});
test("OpenSpec ready cannot grant approval or release work behind a human decision", () => {
  const r = pick({ ...scope, approved: [...scope.approved, "schema", "owner"] });
  assert.ok(!r.ready.some(x => ["owner", "schema"].includes(x.id)));
  assert.throws(() => pick({ ...scope, approval: "" }));
  assert.throws(() => pick({ ...scope, head: "a".repeat(40) }));
  assert.throws(() => pick(scope, { ...input, changeName: "other" }));
  assert.throws(() => pick(scope, { ...input, state: "blocked" }));
});
test("unknown tasks, duplicates, escaping paths, unsupported roles and unfinished deps", () => {
  for (const x of [
    job("x"),
    job("test", [], ["typo"]),
    job("test", ["../z"]),
    job("test", ["/root"]),
    job("test", ["src/**"]),
    { ...job("test"), kind: "bad" }
  ]) {
    assert.throws(() => pick({ ...scope, jobs: [x] }));
  }
  assert.throws(() => pick({ ...scope, jobs: [job("app"), job("app")] }));
  assert.equal(pick({ ...scope, jobs: [job("test", [], ["app"])] }).ready.length, 0);
});
test("running jobs reserve their write paths and cannot be handed out twice", () => {
  const r = pick({ ...scope, running: ["app/ui"] });
  assert.deepEqual(
    r.ready.map(x => x.id),
    ["test", "ios"]
  );
  assert.throws(() => pick({ ...scope, running: ["unlisted"] }));
});
