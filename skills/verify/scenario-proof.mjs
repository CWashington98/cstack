#!/usr/bin/env node
// Advisory OpenSpec evidence report. The plan is data. Only the caller supplies a command.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, basename } from "node:path";

const usage = [
  "plan SPEC.md ID [ID ...]",
  "run PLAN RECEIPT -- COMMAND ... {results}",
  "report PLAN [--approved SHA256] [RECEIPT ...]"
].join("\n");
const sha = data =>
  createHash("sha256")
    .update(data)
    .digest("hex");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const emit = data => JSON.stringify(data, null, 2) + "\n";
const key = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
function check(condition, message) {
  if (!condition) throw new Error(message);
}

function draft(file, ids) {
  check(file && ids.length && new Set(ids).size === ids.length, usage);
  const spec = readFileSync(file, "utf8");
  const scenarios = [];
  let fence, requirement;
  const capability = basename(dirname(dirname(file))) + "/" + basename(dirname(file));
  for (const line of spec.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = undefined;
      continue;
    }
    if (fence) continue;
    if (/^###\s/.test(line)) {
      requirement = line.match(/^###\s+Requirement:\s+([a-z0-9-]+)\s*$/)?.[1];
      continue;
    }
    const heading = line.trimEnd().match(/^####\s+Scenario:\s+(\S+)(?:\s+(.+))?$/);
    if (!heading) continue;
    const [, slug, label] = heading;
    const id = label ? slug : capability + ":" + requirement + "/" + slug;
    if (!ids.includes(id)) continue;
    const title = label || slug;
    check(
      key.test(slug) && (label || requirement) && !scenarios.some(s => s.id === id),
      "Invalid or duplicate scenario " + id
    );
    scenarios.push({ id, title, observable: "", allow: [], forbid: [], tests: [], live: [] });
  }
  for (const id of ids)
    check(
      scenarios.some(s => s.id === id),
      "Missing scenario " + id
    );
  return { spec: file, specSha256: sha(spec), scenarios };
}

function cleanHead() {
  check(
    !git("status", "--porcelain", "--untracked-files=all"),
    "Use a clean checkout and keep proof outside the source tree."
  );
  return git("rev-parse", "HEAD");
}

function load(file) {
  const bytes = readFileSync(file);
  const plan = JSON.parse(bytes);
  const ids = plan.scenarios.map(s => s.id);
  check(
    sha(readFileSync(plan.spec)) === plan.specSha256,
    "Spec changed. Revisit the approved examples."
  );
  draft(plan.spec, ids);
  for (const s of plan.scenarios) {
    check(typeof s.observable === "string" && s.observable.trim(), "Define the observable for " + s.id);
    for (const list of [s.allow, s.forbid, s.tests, s.live]) {
      check(
        Array.isArray(list) && list.every(x => typeof x === "string" && x.trim()),
        "Invalid plan for " + s.id
      );
    }
    check(!s.allow.some(x => s.forbid.includes(x)), "Both allowed and forbidden in " + s.id);
    if (s.id.includes(":"))
      check(
        s.tests.every(x => x === "scenario"),
        "Use the native scenario tag or repository coverage tools"
      );
    const names = [...s.tests, ...s.live];
    check(
      names.length && names.every(x => key.test(x)) && new Set(names).size === names.length,
      "Use unique named checks for " + s.id
    );
  }
  return { plan, head: cleanHead(), planSha256: sha(bytes) };
}

function run(file, [output, separator, command, ...args]) {
  check(
    output && separator === "--" && command && args.filter(x => x.includes("{results}")).length === 1,
    usage
  );
  check(!existsSync(output), "Use a new receipt path");
  const { plan, head, planSha256 } = load(file);
  const temp = mkdtempSync(join(tmpdir(), "verify-"));
  try {
    const path = join(temp, "jest.json");
    const child = spawnSync(
      command,
      args.map(a => a.replace("{results}", path)),
      { stdio: "inherit" }
    );
    if (child.error) throw child.error;
    check(
      cleanHead() === head && sha(readFileSync(file)) === planSha256,
      "Head or plan changed during execution"
    );
    const result = JSON.parse(readFileSync(path));
    const cases = result.testResults.flatMap(s => s.assertionResults);
    check(cases.length > 0 && cases.length === result.numTotalTests, "Empty or incomplete test run");
    const tests = Object.create(null);
    for (const { fullName, status } of cases) {
      check(
        typeof fullName === "string" &&
          ["passed", "failed", "skipped", "pending", "disabled", "todo"].includes(status),
        "Unrecognized test result"
      );
      for (const s of plan.scenarios)
        for (const name of s.tests) {
          const id = s.id + "/" + name;
          const token = s.id.includes(":") ? s.id : id;
          if (!fullName.includes("[" + token + "]")) continue;
          check(!(id in tests), "Duplicate check " + id);
          tests[id] = ["passed", "failed"].includes(status) ? status : "skipped";
        }
    }
    const failed =
      child.status !== 0 || result.success !== true || cases.some(c => c.status === "failed");
    writeFileSync(output, emit({ head, planSha256, failed, tests }), { flag: "wx", mode: 0o600 });
    if (failed) process.exitCode = 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function report(file, receipts) {
  const { plan, head, planSha256 } = load(file);
  const pinned = receipts[0] === "--approved";
  if (pinned) {
    check(receipts[1] === planSha256, "Approved plan digest does not match this plan");
    receipts = receipts.slice(2);
  }
  const tests = new Map(),
    live = new Map();
  const sources = [];
  let runnerFailed = false;
  function record(map, id, status) {
    const kind = map === tests ? "tests" : "live";
    check(
      plan.scenarios.some(s => s[kind].some(name => s.id + "/" + name === id)),
      "Unplanned check " + id
    );
    check(!map.has(id), "Duplicate check " + id);
    map.set(id, status);
  }
  for (const path of receipts) {
    const data = JSON.parse(readFileSync(path));
    const source = { receipt: path, checks: [] };
    sources.push(source);
    check(data.head === head, "Wrong head in " + path);
    check(data.planSha256 === planSha256, "Wrong plan in " + path);
    if ("observations" in data) {
      check(
        !("tests" in data) && Array.isArray(data.observations) && data.observations.length,
        "Invalid live receipt"
      );
      for (const obs of data.observations) {
        check(["observed", "variant", "failed", "skipped"].includes(obs.status), "Unknown live status");
        check(
          typeof obs.artifact === "string" &&
            !isAbsolute(obs.artifact) &&
            !obs.artifact.split(/[\\/]/).includes(".."),
          "Keep artifacts beside the receipt"
        );
        const artifact = readFileSync(join(dirname(path), obs.artifact));
        check(
          artifact.length && sha(artifact) === obs.sha256,
          "Missing or changed artifact for " + obs.check
        );
        const rules = plan.scenarios.find(s => obs.check.startsWith(s.id + "/"));
        check(
          rules &&
            Array.isArray(obs.deviations) &&
            obs.deviations.every(x => typeof x === "string" && x.trim()),
          "List deviations for " + obs.check
        );
        // Read the capture independently. A receipt cannot erase a recorded intervention.
        let capture;
        try {
          capture = JSON.parse(artifact.toString("utf8"));
        } catch {
          // Recordings and screenshots need a structured read-back to count as observed.
        }
        const fields = ["head", "check", "status", "deviations"];
        const expected = { head, check: obs.check, status: obs.status, deviations: obs.deviations };
        const structured = capture && typeof capture === "object" && !Array.isArray(capture);
        if (structured)
          for (const field of fields) {
            if (Object.hasOwn(capture, field))
              check(
                JSON.stringify(capture[field]) === JSON.stringify(expected[field]),
                "Capture disagrees with receipt for " + obs.check + " (" + field + ")"
              );
          }
        const verified =
          structured && fields.every(field => Object.hasOwn(capture, field)) && !capture.synthetic;
        let status = obs.status;
        if (status === "observed") {
          if (obs.deviations.some(x => rules.forbid.includes(x))) status = "excluded";
          else if (obs.deviations.some(x => !rules.allow.includes(x))) status = "variant";
          else if (!verified) status = "unverified";
          else if (obs.deviations.length) status = "allowed";
        }
        record(live, obs.check, status);
        source.checks.push({
          check: obs.check,
          artifact: obs.artifact,
          sha256: obs.sha256,
          deviations: obs.deviations
        });
      }
    } else {
      check(typeof data.failed === "boolean", "Missing runner status");
      runnerFailed ||= data.failed;
      for (const [id, status] of Object.entries(data.tests)) {
        check(["passed", "failed", "skipped"].includes(status), "Unknown test status");
        record(tests, id, status);
        source.checks.push({ check: id });
      }
    }
  }
  const rows = plan.scenarios.map(s => {
    const results = (names, map) =>
      Object.fromEntries(names.map(n => [n, map.get(s.id + "/" + n) ?? "missing"]));
    const unit = results(s.tests, tests);
    const observed = results(s.live, live);
    const values = [...Object.values(unit), ...Object.values(observed)];
    let status = "partial";
    if (values.includes("failed")) status = "failed";
    else if (values.every(v => v === "missing")) status = "missing";
    else if (values.every(v => v === "skipped")) status = "skipped";
    else if (values.every(v => v === "passed" || v === "observed" || v === "allowed"))
      status = runnerFailed ? "invalid" : "complete";
    return { id: s.id, observable: s.observable, tests: unit, live: observed, status };
  });
  return {
    head,
    planSha256,
    pinned,
    runnerFailed,
    complete: rows.filter(r => r.status === "complete").length,
    total: rows.length,
    sources,
    rows
  };
}

try {
  const [mode, file, ...args] = process.argv.slice(2);
  if (mode === "plan") process.stdout.write(emit(draft(file, args)));
  else if (mode === "run") run(file, args);
  else if (mode === "report") process.stdout.write(emit(report(file, args)));
  else throw new Error(usage);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
