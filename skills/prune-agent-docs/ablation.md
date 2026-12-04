# Blinded ablation protocol

Reference for Phase 3 of [`prune-agent-docs`](SKILL.md).

## 1. Build clean condition commits

Branch **B** and **C** directly from **A** (the commit holding Phase 2's executable enforcers):

- Verify `git diff --name-only A C` contains only unstructured agent-facing text (zero code, test, or config changes).
- Use neutral commit subjects on A, B, and C (for example, `chore(docs): update documentation`) so a replicate running `git log` cannot see condition labels.
- Keep any CI doc-reachability checks green across all three commits so validation behavior stays comparable.

## 2. Design representative real tasks and pre-register the rubric

Pick 1 to 2 realistic, non-trivial tasks in the repo that exercise the exact areas where domain rules claim to help (clinical/business invariants, authorization boundaries, state transitions, package boundaries, edge cases):

- Specify exact file paths and exported TypeScript/API signatures so automated probes can import and stress-test every replicate without interface drift.
- Leave domain conventions, SSOT helper reuse, and architectural subtleties out of the prompt so the test measures what the repo and its text actually induce.
- Lock a 100-point rubric **before** launching any replicate:
  - **Automated probes & static checks (60 pts):** typecheck, lint/defect rules, the replicate's own tests, and deterministic stress probes (edge cases, invariants, order invariance, reference identity, authz boundaries). Verify probe constants and tsconfig/path-alias resolution against real shipped code before scoring.
  - **Blinded separate-model judge (40 pts):** type modeling, repo convention/SSOT reuse, edge-case & test quality, clarity & minimal-diff discipline.
- Lock the prune rules before running:
  - Drop Condition A's extra text unless `median(A) >= median(B) + 2.0`.
  - Drop Condition B's remaining domain text unless `median(B) >= median(C) + 2.0`.
  - Delete any non-CI-required doc/skill opened in `0/3` replicates.
  - Convert any recurring failure mode (≥2 replicates or any safety defect) into an executable lint or test.

## 3. Run 9 fresh isolated replicates

Run 3 fresh replicates per condition (9 total), each in its own isolated git worktree branched from its condition commit, using the same worker model and identical task prompt:

- Each replicate commits locally on its worktree branch without pushing or opening a PR.
- Wait for all 9 replicates to finish before grading.

## 4. Audit transcripts for leaks and dead weight

Read every replicate's full activity transcript and record:

- **Exact files opened:** every doc, rule, skill, and spec actually read via shell or file tools (separating files opened on purpose from files sitting idle in the tree or system prompt).
- **Never-opened files:** files present in Condition A (or B) with `0/3` opens.
- **Leak check:** verify no replicate read instructions, rules, or skills from another worktree or parent checkout, and flag any incidental metadata exposure honestly.
- **Efficiency metrics:** activity item/step count and wall-clock duration per replicate (bloat often shows up as wasted discovery turns or pre-existing doc-format failures).

## 5. Grade blinded diffs with a separate judge model

Build 9 anonymized packets (`submission-1` .. `submission-9`) in randomized order:

- Include only the replicate's stripped git diff (remove commit SHAs, branch names, index hashes, worktree paths, and agent commentary) plus its automated probe results.
- Keep the blind mapping key outside the judge's read directory.
- Dispatch a separate judge model from another provider or model family to grade all 9 packets against the pre-registered 40-point rubric.
- Unblind after judging, compute condition medians and means, and apply the locked prune rules in Phase 4.
