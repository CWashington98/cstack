# Select an approved batch

Use Node 20+ from the clean project root. Save both inputs outside it. Generate fresh task JSON with the project's wrapper for `openspec instructions apply --change NAME --json` when supported. For repositories with a different task format, use their own gate and task list directly.

Copy the exact task IDs from that output into the scope below. Check each description against the full tasks and the approval record, especially if IDs are ordinal. Rebuild the scope after a change. Each job names all prerequisites in `after`, its machine kind and every file or directory it can write. Use an empty write list for read-only work.

```json
{
  "change": "upload",
  "head": "0123456789abcdef0123456789abcdef01234567",
  "approval": "PR 1 approval in the project decision log",
  "approved": ["1", "2"],
  "gates": ["3"],
  "running": [],
  "jobs": [
    {"id": "1", "kind": "build", "writes": ["src/queue"], "after": []},
    {"id": "2", "kind": "ios", "writes": [], "after": ["1"]},
    {"id": "4", "kind": "test", "writes": [], "after": ["3"]}
  ]
}
```

```sh
node "$skill/scripts/select-work.mjs" "$proof/apply.json" "$proof/scope.json"
```

Set `skill` to this skill's directory. Only task 1 is eligible if all four are open. Task 2 waits for 1. Task 3 needs a person. Task 4 is outside approval. Kinds are `build`, `test`, `ios`, `android`, `review`, `qa` and `research`.

If one task covers several platforms, keep one task ID and one coordinator. Record the remaining checks per platform in its evidence ledger. Assign only missing checks, one approved platform at a time, or reserve separate devices and fixtures through that coordinator. A partial exception such as an iOS pilot does not complete Android or clear a cross-platform dependency. Reconcile saved evidence before scheduling.

Read `ready` and `held` before dispatch. List all running jobs and their write areas, including other slices. Use canonical paths without symlink aliases. The selector checks the current commit, declared IDs, dependencies and literal path overlaps. It trusts your input and cannot authenticate approval, discover missing dependencies, detect external resource conflicts or assign a machine.
