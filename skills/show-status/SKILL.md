---
name: show-status
description: Use when you want to see progress, proof, blockers or merge order without changing anything. Ask for visual to see a compact chart.
---

# Show status

Read only. Never edit tasks, update branches, start jobs, post comments, change reviews or invoke `/catch-up` to answer a status question. Keep any ongoing work separate.

Read the scoped change, work in progress, PRs and evidence. Check the exact current head, target, required reviews and checks before calling a PR ready. Mark stale proof and unavailable sources. Verify that a linked artifact is accessible from the PR before calling it attached. Show the time of the snapshot when state can change.

- **One item.** Lead with the outcome and state. Give one concrete example, the strongest direct proof link, what remains unverified and the next action. For a decision only the owner can make, state the options and recommend one.
- **Multiple items or `visual`.** Show a compact visual grouped by ready, waiting and blocked. Use a labeled progress bar or counts with the denominator, task or PR links, proof links, blockers and merge order. For PRs include target, head and review state. For fleet work include machine and assignment. Use T3 `html_preview` then `html_render` when available, otherwise a chat table. Keep the result inline and redact private details. Never start a server.
- **Deeper walkthrough.** Use `/owner-brief` if installed for design decisions or architecture. For a catch-up that the owner explicitly requested separately, summarize actions already taken using this same format.

Separate tasks checked off, behavior observed, approvals, merge and release. A green test on another commit leaves this head unverified.
