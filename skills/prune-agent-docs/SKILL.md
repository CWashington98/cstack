---
name: prune-agent-docs
description: Audit and prune agent-facing docs, rules, and skills into executable lints and tests, then run a blinded ablation eval so only text that earns its context window survives. Use when asked to audit or prune AGENTS.md/CLAUDE.md/rules/skills, convert prose rules into lints/tests, or test whether agent instructions actually help.
---

# prune-agent-docs

Unstructured agent prose accumulates sediment: restatements of code, generic advice models already know, stale contradictions, and rules that belong in a linter. Replace what machines can check with executable code, then prove empirically what remaining prose earns its context window.

Work on a dedicated branch off the default branch.

## 1. Inventory and classify

List every tracked agent-facing file and its exact byte size: `AGENTS.md`, `CLAUDE.md`, `.claude/**`, `.agents/**`, `.codex/**`, `.cursor*`, `.github/skills/**`, and architecture, testing, or spec markdown docs (excluding test fixtures).

Classify every file and every concrete claim inside it into one of three buckets:

| Bucket | Test | Action |
| --- | --- | --- |
| **Restates code or types** | Already defined by source code, types, package scripts, or an existing linter/hook | Delete |
| **Mechanically enforceable** | Prose rule an AST lint, compiler flag, typed API, or test can check | Convert into code first, then delete the prose |
| **Irreducible judgment call** | Non-inferable domain invariant, hardware/environment quirk, or trade-off | Candidate to keep only if concise and proven in Phase 3 |

Flag stale or contradictory docs immediately (for example, docs referencing removed commands, incompatible libraries, or opposite behavior from shipped code).

**Done when:** every tracked doc, rule, and skill file is accounted for with exact byte sizes, bucket assignments, and a concrete list of executable enforcers to build in Phase 2.

## 2. Enforce before pruning

Convert every **Mechanically enforceable** claim into executable checks before deleting any prose:

- Prefer AST lint rules, compiler/type checks, import-boundary tests, and config guard tests over regexes or prose warnings.
- Record pre-existing legacy violations in shrink-only baselines (such as ESLint suppressions or a shrink-only allowlist test that fails if a migrated file stays listed) so new violations fail immediately while existing debt only shrinks.
- Add unit tests proving each new rule goes _red_ on a violation and passes on valid code.
- Check repo-specific test registration or lint-config rules (for example, flat-config rule composition so new rules do not clobber existing ones).

Commit these executable enforcers cleanly on your working branch. This commit is **Condition A** (full existing text + new enforcers).

**Done when:** all new lints and guardrail tests pass, typecheck passes, and Condition A is committed cleanly.

## 3. Prove remaining prose with a blinded ablation eval

Before keeping any remaining instructions, rules, or skills, prove they earn their tokens. Read [ablation.md](ablation.md) and run the full 3-condition × 3-replicate blinded evaluation:

- **A (Full):** Condition A commit (all current instructions, rules, and skills).
- **B (Domain-only):** Concise root instructions + only irreducible domain rules; zero generic/third-party skills, zero restated or mechanically enforced prose.
- **C (Minimal root):** Minimal root `AGENTS.md` / `CLAUDE.md` only (commands and hard safety pointers); zero extra rules, zero skills.

Pre-register the task, scoring rubric, and prune rule before launching any replicate. Audit every transcript for leaks and opened-vs-unopened files. Grade blinded, randomized diffs plus automated stress probes using a separate judge model.

**Done when:** all 9 replicates are graded on both automated probes and the blinded judge rubric, transcripts are audited, and the unblinded condition medians are computed.

## 4. Apply the prune rule and close failure modes

Apply the pre-registered prune rule mechanically without post-hoc exceptions:

- Delete every file in any larger text set that fails to beat the smaller set's median by the pre-registered margin (default: `+2.0` points on a 100-point scale).
- Delete every non-CI-required doc or skill opened in `0/3` replicates of the larger condition.
- Turn every recurring failure mode observed across replicates (≥2 replicates, or any safety/authz defect) into a new executable lint or test — never into new prose.
- Clean up temporary ablation branches, run the repo's verification suite (`format`, `lint`, `typecheck`, targeted tests), and commit the final pruned state and failure-mode enforcers.

**Done when:** the final branch contains the initial enforcers, the empirically winning text set, and the post-ablation failure-mode enforcers with all checks green, and you deliver the scorecard, opened-vs-never-opened audit, and concrete before/after byte and line counts.
