---
name: grill-spec
description: Use when you want to turn an idea or prototype into an OpenSpec change, or challenge an existing spec before building.
---

# Grill the spec

For OpenSpec work, use this interview in place of a general grilling session. Start with what a person can do today and what they should be able to do afterwards. A discussion stays in chat. When asked to write a change, use the repository's OpenSpec commands and templates.

1. Read the repo rules, active changes, relevant requirements, code, tests and prototype findings. Resume a named change in place. For a regression against an agreed requirement, cite it and use the lightest permitted regression path.
2. Summarize what is settled. For each decision that could change the outcome, show two examples with different consequences and recommend one. Ask the highest-impact unresolved question first. If seeing the result would help, use `/prototype` and bring the finding back here. Preserve previous approvals and record open questions where the project allows.
3. Capture the trigger, result, allowed variations and a plausible shortcut that would give a misleading pass. Keep the project's scenario IDs. Cover applicable errors, permissions, recovery and shared state. State the observation that distinguishes the right behavior from the shortcut.
4. Map each proposed PR to one outcome, its scenarios, dependencies, allowed scope and release conditions. Agree on the failing example, exact checks, live action and independent read-back. Put commands and capture details in the project's task or evidence format. Reuse its coverage checker. See [proof planning](../verify/planning.md) for defaults.
5. Validate what the current stage permits. Link the change, summarize decisions and open items, then give PR order and how the owner can check each outcome. Follow required approval steps. Grilling by itself grants no implementation, delegation, publication or merge permission. Carry the approved examples into `/verify` at the end.

**Example.** A worker selects Hausa offline. Should the server receive it automatically on reconnect? If yes, leave Sync Now untouched and read the worker record afresh after the agreed trigger. A tap proves manual sync. If the trigger is unsettled, leave that decision open.

**Hermes.** Use `/change` and its wrapper. Follow proposal → prototype → harvest → specs and design → interview → approval → tasks. Resolve interview items before approval. Keep native scenario slugs, risk zones, obligations and approval records.

**OneHeart.** Record tier and guardrails in the proposal. Write observable Given/When/Then scenarios. Put test paths, device steps and read-backs in tasks. Keep human decisions separate from implementation tasks.
