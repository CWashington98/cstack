---
name: verify
description: Use when checking whether the agreed examples actually work, reporting evidence or deciding if a PR is ready.
---

# verify

Tests prove that code passes tests. They don't prove that the product works. This skill says what counts as proof, and how to plan it before the work starts.

## Before building: plan the proof

For OpenSpec work, use the examples agreed during `/grill-spec`. Follow the repository’s task, coverage, approval and review formats. Use the [advisory scenario report](scenarios.md) where it fits. The planning conventions below are defaults for projects without their own format.

Read [planning.md](planning.md). In short:

- Every spec scenario gets a "Proved by" line: where it is checked, the evidence, and what passing looks like.
- Every plan item ends with `Evidence:` naming what will show it is done. Tick it only when that evidence exists.
- Every pull request in a plan has three proof boxes: verify unit, verify live, and verify performance when speed or size could change.
- The plan has a "Done when:" line with a count, fixed before work starts and never relaxed.

## While proving: the standard

Read [proof-standard.md](proof-standard.md) before any live check, and before claiming anything works. Its ten rules apply to every check, by every agent.

## After proving: the status

If a scenario plan exists, run its report on the reviewed commit. Include the gaps and artifact paths in the proof. A complete report alone cannot establish live verification.

Each pull request gets exactly one status, tied to its latest commit. A new commit clears it.

| Status | Meaning |
|---|---|
| verified live | Proven on the running app, on the surface the change touches |
| verified by tests | Unit or integration tests prove it. Allowed only for changes with no user-facing behavior. |
| type check only | Not enough for any behavior change |
| blocked | The check couldn't run. This is never a pass. |
| failed | The check ran and the work didn't hold |

"Inconclusive" counts as failed. So does a check run on the wrong surface, such as a unit test for a screen change.

If the repository has an app verification skill (for example `.claude/skills/verify-<app>/`), run live checks through it.

## Publishing the proof on the pull request

On GitHub, publish the proof as a pull request artifact. It appears on the PR's Artifacts tab and is tied to the commit it proves, and a later push hides it, the same way a new commit clears the status.

The artifact replaces screenshot hosting. Don't push screenshots to proof branches or asset repositories, and don't repeat the full report in the body. The body keeps the short record, which still shows to people who haven't turned on the preview and stays on the PR after a merge:

- the status line, with the commit it was proved on
- the commands that were run and their results, in a line each
- the artifact link the script prints

A repository's own rules for the body come first. If they still require screenshots in the body, follow them there until they are changed.

1. For each head commit, put the proof in one folder:
   - `head.txt`, holding the output of `git rev-parse HEAD`
   - `proof.md`, holding the status line, the commands and their results, the reviewers' verdicts, and the screenshots linked by relative path, like `![after](after.png)`. Use Markdown images only, never HTML `<img>` tags.
   - `README.md` (optional), saying where the proof ran and what data it shows
   - the screenshots and videos (png, jpg, gif, webp, mp4, mov). Every one in the folder is attached, and any the report doesn't show is added at the end, so keep only proof in the folder.
2. After pushing, run `node <this skill's folder>/scripts/pr-proof-artifact.mjs <pr> <folder>`. Add `--require-readme` when the repository has a data rule for proof. The repository's rules on where proof may be captured still apply, because the artifact lives on the PR.
3. Put the artifact link in the body, and give it to the user.
4. After a new commit, capture again into a new folder and publish again. The script refuses a folder captured for any other commit, and it refuses when the report shows an image it can't attach. After publishing, it reads the artifact back. If an image didn't link, it undoes the publish and refuses. Either way it says which image and why.

It needs `gh extension install github/gh-pr-artifact`. To see the tab: profile picture > Feature preview > Pull Request Artifacts. If the script can't publish (missing extension, the preview unavailable), report it and put the full proof, screenshots included, in the body as before.

## Sizing the checks to the risk

| Risk | Example | What to run |
|---|---|---|
| Low | Copy, styling, docs, tooling | Scope check and fast checks |
| Standard | Most features and fixes | Those, plus a failing test first, live proof, and an independent review (the `claims-auditor` agent) for bigger changes |
| High | Customer data, money, sign-in, consent, security | Everything, including mutation testing (deliberately breaking the code to see whether the tests notice) on changed files |

A repository can name its own high-risk paths in its CLAUDE.md or AGENTS.md.
