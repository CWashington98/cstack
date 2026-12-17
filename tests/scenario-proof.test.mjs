import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/verify/scenario-proof.mjs", import.meta.url));
const sha = s =>
  createHash("sha256")
    .update(s)
    .digest("hex");
function project(t) {
  const dir = mkdtempSync(join(tmpdir(), "scenario-proof-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, content) => writeFileSync(join(dir, name), content);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q");
  put(".gitignore", "proof*\n");
  const spec =
    "#### Scenario: SAVE-1.1 Upload\n- **THEN** saved\n#### Scenario: SAVE-1.2 Later\n- **THEN** done\n";
  put("spec.md", spec);
  git("add", ".");
  function commit() {
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qam",
      "fixture",
      "--allow-empty"
    );
  }
  commit();
  const call = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  function ok(...args) {
    const r = call(...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  const plan = ok("plan", "spec.md", "SAVE-1.1");
  assert.deepEqual(
    plan.scenarios.map(x => x.id),
    ["SAVE-1.1"]
  );
  Object.assign(plan.scenarios[0], {
    observable: "Upload reaches the server",
    tests: ["retry", "save"],
    live: ["api"],
    forbid: ["manual upload"]
  });
  put("proof.json", JSON.stringify(plan));
  function run(name, cases, exit = 0) {
    const data = {
      success: true,
      numTotalTests: cases.length,
      testResults: [{ assertionResults: cases.map(([fullName, status]) => ({ fullName, status })) }]
    };
    return call(
      "run",
      "proof.json",
      name,
      "--",
      process.execPath,
      "-e",
      "require('fs').writeFileSync(process.argv[1],JSON.stringify(" +
        JSON.stringify(data) +
        "));process.exit(" +
        exit +
        ")",
      "{results}"
    );
  }
  const summary = (...files) => ok("report", "proof.json", ...files);
  return { spec, plan, call, ok, put, run, summary, commit, git, dir };
}

test("PLAN-1 scopes headings and rejects unknown, duplicate and changed scenarios", t => {
  const { call, put, spec, summary } = project(t);
  assert.equal(summary().rows[0].status, "missing");
  assert.notEqual(call("plan", "spec.md", "SAVE-9").status, 0);
  put("spec.md", spec + spec);
  assert.notEqual(call("plan", "spec.md", "SAVE-1.1").status, 0);
  put("spec.md", spec.replace("saved", "lost"));
  assert.match(call("report", "proof.json").stderr, /spec changed/i);
});

const good = [
  ["new words [SAVE-1.1/save]", "passed"],
  ["[SAVE-1.1/retry]", "passed"]
];
test("RUN-1 reports each check separately even with a passing sibling", t => {
  const { run, summary } = project(t);
  for (const [name, status, expected] of [
    ["skip", "pending", "skipped"],
    ["fail", "failed", "failed"],
    ["absent", null, "missing"]
  ]) {
    const cases = [good[0], status ? [good[1][0], status] : ["[SAVE-1.1/retry-extra]", "passed"]];
    const file = "proof-" + name;
    const result = run(file, cases, status === "failed" ? 1 : 0);
    assert.equal(result.status, status === "failed" ? 1 : 0, result.stderr);
    const row = summary(file).rows[0];
    assert.equal(row.tests.retry, expected);
    assert.equal(row.tests.save, "passed");
    assert.equal(row.status, status === "failed" ? "failed" : "partial");
  }
});

test("RUN-1 refuses reused output, dirty source and a changed plan or commit", t => {
  const { run, call, put, plan, commit } = project(t);
  assert.equal(run("proof-run", good).status, 0);
  assert.notEqual(run("proof-run", good).status, 0);
  put("proof-other", JSON.stringify({ ...plan, extra: true }));
  assert.match(call("report", "proof-other", "proof-run").stderr, /plan/i);
  commit();
  assert.match(call("report", "proof.json", "proof-run").stderr, /head/i);
  put("new-source", "untracked");
  assert.match(run("proof-dirty", good).stderr, /clean/i);
});

test("REPORT-1 execution failure, duplicate and empty results cannot count as complete", t => {
  const { run, summary, call } = project(t);
  assert.notEqual(run("proof-bad", good, 1).status, 0);
  assert.equal(summary("proof-bad").runnerFailed, true);
  assert.notEqual(run("proof-zero", []).status, 0);
  assert.equal(run("proof-ok", good).status, 0);
  assert.notEqual(call("report", "proof.json", "proof-ok", "proof-ok").status, 0);
  assert.notEqual(run("proof-duplicate", [...good, good[0]]).status, 0);
});

test("LIVE-1 accepts a matching capture, separates variants and refuses stale or altered evidence", t => {
  const { put, run, summary, call } = project(t);
  assert.equal(run("proof-run", good).status, 0);
  const r = summary("proof-run");
  assert.equal(r.rows[0].status, "partial");
  put("proof-data", "read back");
  const live = {
    head: r.head,
    planSha256: r.planSha256,
    observations: [
      {
        check: "SAVE-1.1/api",
        artifact: "proof-data",
        sha256: sha("read back"),
        status: "variant",
        deviations: []
      }
    ]
  };
  put("proof-live", JSON.stringify(live));
  assert.equal(summary("proof-run", "proof-live").rows[0].live.api, "variant");
  live.observations[0].status = "observed";
  put("proof-live", JSON.stringify(live));
  assert.equal(summary("proof-run", "proof-live").rows[0].live.api, "unverified");
  const data = { head: r.head, check: "SAVE-1.1/api", status: "observed", deviations: [] };
  function capture(value) {
    const bytes = JSON.stringify(value);
    put("proof-data", bytes);
    live.observations[0].sha256 = sha(bytes);
    put("proof-live", JSON.stringify(live));
  }
  capture({ ...data, synthetic: true });
  assert.equal(summary("proof-run", "proof-live").complete, 0);
  capture(data);
  const report = summary("proof-run", "proof-live");
  assert.equal(report.complete, 1);
  assert.equal(report.sources[1].checks[0].artifact, "proof-data");
  assert.equal(report.sources[1].checks[0].sha256, sha(JSON.stringify(data)));
  put("proof-live", JSON.stringify({ ...live, head: "a".repeat(40) }));
  assert.match(call("report", "proof.json", "proof-run", "proof-live").stderr, /head/i);
  put("proof-live", JSON.stringify(live));
  put("proof-data", "changed");
  assert.match(call("report", "proof.json", "proof-run", "proof-live").stderr, /artifact/i);
});

test("LIVE-1 an observed result with a forbidden shortcut never proves the planned path", t => {
  const { put, run, summary, plan, call } = project(t);
  plan.scenarios[0].allow = ["different locale"];
  put("proof.json", JSON.stringify(plan));
  assert.equal(run("proof-run", good).status, 0);
  const { head, planSha256 } = summary("proof-run");
  put("proof-data", "read back");
  const observe = deviations => {
    const bytes = JSON.stringify({ head, check: "SAVE-1.1/api", status: "observed", deviations });
    put("proof-data", bytes);
    put(
      "proof-live",
      JSON.stringify({
        head,
        planSha256,
        observations: [
          {
            check: "SAVE-1.1/api",
            artifact: "proof-data",
            sha256: sha(bytes),
            status: "observed",
            deviations
          }
        ]
      })
    );
  };
  for (const [deviations, expected] of [
    [["manual upload"], "excluded"],
    [["different locale"], "allowed"],
    [["unknown change"], "variant"]
  ]) {
    observe(deviations);
    const report = summary("proof-run", "proof-live");
    assert.equal(report.rows[0].live.api, expected);
    assert.equal(report.complete, Number(expected === "allowed"));
  }
  observe(undefined);
  assert.notEqual(call("report", "proof.json", "proof-run", "proof-live").status, 0);
});

test("Approval pin from outside the working plan detects removed checks before any receipts", t => {
  const { call, put, plan, summary } = project(t);
  const { planSha256 } = summary();
  assert.equal(JSON.parse(call("report", "proof.json", "--approved", planSha256).stdout).pinned, true);
  plan.scenarios[0].live = [];
  put("proof.json", JSON.stringify(plan));
  const r = call("report", "proof.json", "--approved", planSha256);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /approved plan/i);
});

test("A shortcut present in structured capture cannot be dropped from its receipt", t => {
  const { put, run, summary, call } = project(t);
  assert.equal(run("proof-run", good).status, 0);
  const { head, planSha256 } = summary();
  const artifact = JSON.stringify({
    head,
    check: "SAVE-1.1/api",
    deviations: ["manual upload"],
    status: "observed"
  });
  put("proof-capture.json", artifact);
  put(
    "proof-live",
    JSON.stringify({
      head,
      planSha256,
      observations: [
        {
          check: "SAVE-1.1/api",
          artifact: "proof-capture.json",
          sha256: sha(artifact),
          status: "observed",
          deviations: []
        }
      ]
    })
  );
  assert.notEqual(call("report", "proof.json", "proof-run", "proof-live").status, 0);
});

test("Native OpenSpec tags keep the capability and requirement, without renaming tests", t => {
  const { dir, put, ok, call, run, summary, git, commit } = project(t);
  const file = "specs/billing/checkout/spec.md";
  mkdirSync(join(dir, "specs/billing/checkout"), { recursive: true });
  put(
    file,
    "### Requirement: own-flow\n#### Scenario: owner\n### Requirement: other-flow\n#### Scenario: owner\n"
  );
  git("add", ".");
  commit();
  const id = "billing/checkout:own-flow/owner";
  assert.notEqual(call("plan", file, "owner").status, 0);
  const plan = ok("plan", file, id);
  Object.assign(plan.scenarios[0], { observable: "own flow", tests: ["scenario"] });
  put("proof.json", JSON.stringify(plan));
  assert.equal(run("proof-other", [["[billing/checkout:other-flow/owner]", "passed"]]).status, 0);
  assert.equal(summary("proof-other").complete, 0);
  assert.equal(run("proof-own", [["[" + id + "]", "passed"]]).status, 0);
  assert.equal(summary("proof-own").complete, 1);
});
