---
name: handoff
description: Use when you want another session to continue this work, or before you compact a long one.
argument-hint: "What should the next session focus on?"
disable-model-invocation: true
---

Write a note that lets someone who hasn't seen this conversation continue the work. If the owner gave a focus, tailor it to that. Aim for under 1,500 tokens, but never drop a permission or limit to get there.

- **Goal:** what the owner asked for, how we'll know it's done, and their latest corrections
- **Permissions:** what the owner approved, refused or limited, quoted. A suggestion they haven't answered is not an approval
- **State:** this thread, repo, worktree, branch, commit, PRs and uncommitted edits
- **Decisions and dead ends:** what was settled or ruled out, and why
- **Checks:** what ran, on which commit, the result, and what's untested
- **Still open:** unanswered questions, and running jobs, helpers and watches with their IDs and who owns them
- **Next step:** one action already authorized, and the skills to use. If nothing is authorized, say so

Mark guesses as guesses. Link to files, specs, PRs and logs instead of copying them. Leave out secrets and personal data. Start with the date and time you wrote it, and tell the next agent to check the current state before acting.

Save the note in the temporary directory (`$TMPDIR`, else `/tmp`; `%TEMP%` on Windows) and give the owner its path. Open a new thread only if they ask.
