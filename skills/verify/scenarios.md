# Try an executable OpenSpec plan

Use this advisory check for an approved slice with Jest-compatible results. It needs Git and Node 20+. Keep the repository's approval, testing and live proof rules. Run from the project root. Set `verify` to this skill's directory.

## During /grill-spec

Prefer the repository’s own coverage and approval tools. For a native slug under `specs/domain/capability/spec.md`, pass `domain/capability:requirement/scenario` to `plan`. Keep the existing test name tag `[domain/capability:requirement/scenario]` and use `["scenario"]` for one matching Jest case. If several cases share the same tag, or the runner uses another format, use the project’s coverage and individual runner results. Never rename existing tests just to use this helper.

1. Name the observable that settles each scenario. Ask which variations count and which actions would defeat the claim. For automatic delivery, require a fresh server read after reconnect and exclude a manual upload.
2. In projects using numbered IDs, give each example a stable heading like `#### Scenario: SYNC-1.1 Reconnect`. Select every ID in the planned slice. Compare that list with the approved tasks. Run once per spec file. Keep plans and redacted evidence in the slice's evidence directory outside the checkout.
3. Generate the draft, fill it in and show it with the plan before implementation. Keep the approved copy and its digest with the review packet. Pass the same file to each worker.

```sh
proof=$(mktemp -d)
runner="$verify/scenario-proof.mjs"
node "$runner" plan openspec/changes/upload/specs/sync/spec.md SYNC-1.1 > "$proof/plan.json"
```

Example completed entry in the generated `scenarios` list

```json
{
  "id": "SYNC-1.1",
  "title": "Reconnect",
  "observable": "A fresh server read returns the queued edit after reconnect.",
  "allow": ["different-locale"],
  "forbid": ["manual-upload"],
  "tests": ["queue", "retry"],
  "live": ["android", "ios"]
}
```

Before implementation, record the SHA-256 of the completed plan in the independent approval record. Compare its IDs with the approved slice first. At verification set `approved` from that record. Recomputing it from the current file cannot detect a dropped scenario.

Use a separate check name for each case that must run. Preserve the spec digest. A changed spec or plan needs a fresh review of the relevant expectations and new results.

## During implementation

For numbered scenarios, tag the test names with stable tokens, for example `[SYNC-1.1/queue]` and `[SYNC-1.1/retry]`. Each token identifies one executed case. A test may carry several tokens if its assertions cover each claim. Run the failing example first. For evidence, use a clean committed checkout. Keep separate receipts for each run.

```sh
node "$runner" report "$proof/plan.json" > "$proof/before.json"
node "$runner" run "$proof/plan.json" "$proof/unit.json" -- \
  pnpm exec jest --runTestsByPath test/sync.test.js --runInBand --json '--outputFile={results}'
```

The wrapper gives the runner a fresh file and checks the commit before and after. It preserves runner failure and records individual statuses when JSON exists. A failed run with no JSON has no receipt. Use the repository's own command and keep its redacted log.

## During verification

Use the repository's live checks. Save a receipt next to the redacted evidence. Use the verified build's Git revision, the approved plan's SHA-256 from the initial report, and the SHA-256 of the artifact bytes. Example shape with placeholders

```json
{
  "head": "<tested build commit>",
  "planSha256": "<approved plan digest>",
  "observations": [
    {"check":"SYNC-1.1/android", "status":"observed", "deviations":["manual-upload"],
     "artifact":"reconnect.json", "sha256":"<capture digest>"}
  ]
}
```

Use `observed`, `failed`, `skipped` or `variant`. List actual deviations, using the agreed names, or an empty array for an exact run. Omit checks without evidence. Point each observation at a JSON capture made by the check itself. Include the tested `head`, `check`, `status` and ordered `deviations` alongside the actual observations and redacted recording links. Compare the steps, fixture identity and read-back. An inconsistent receipt is rejected. A raw screenshot, incomplete record or capture marked `synthetic: true` cannot establish a live pass. Hashes establish file integrity only. The checker trusts the reported actions and cannot judge the assertions or authenticate a build.

```sh
node "$runner" report "$proof/plan.json" --approved "$approved" "$proof/unit.json" "$proof/live.json" > "$proof/report.json"
```

Supply only receipts from this revision and plan. An absent receipt can be left off the command. A valid report exits zero even with gaps. Reports with `pinned: false` are exploratory. Inspect `runnerFailed`, the counts and each row. Only passing tests and observed live checks with exact or explicitly allowed inputs count. A forbidden shortcut is excluded and an unrecognized variation remains partial. The example above leaves automatic recovery unproved.

Include gaps and links alongside the usual proof. After the first feature, record one issue this caught, any false alarms and setup time before deciding whether to keep it.
