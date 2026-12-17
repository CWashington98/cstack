---
name: run-on-fleet
description: Use during development when independent approved tasks can run in parallel or a job needs a specific machine.
---

# Run on the fleet

One coordinator owns the plan, task updates and integration. Follow the owner's placement defaults when delegation is permitted. Run independent tasks concurrently if it saves time. Keep tiny changes, shared edits and unpublished dependencies local. Respect an explicit local-only request. A dry run ends with proposed roles and platforms. Name a machine only after a live capacity check. Never reserve resources or start work during a dry run.

1. Read the approved scope, native scenario IDs, dependencies, evidence already collected and active assignments. Check the approval record, permitted actions, requested stopping point and reviewer identities. An OpenSpec `ready` state only describes available artifacts. Hold owner decisions and all dependent work.
2. For an OpenSpec batch, use the [read-only selector](selection.md). For a single known job, check the same conditions directly. Give each write area one owner. Settle shared interfaces first. Reserve shared devices and fixtures separately. Keep unpublished work local until the same authorized revision is available remotely.
3. Read `/fleet-dispatch` and check live capacity before assigning work. Run its `scripts/fleet-status --pick --kind KIND REPO` for each assignment. Classify by the heaviest operation. A review needing a simulator is a device job. A QA build is a build. Respect platform, project access and memory limits. Account for newly assigned work before the next capacity snapshot. Use the returned environment and project IDs with T3. If routing tools or capacity are missing, report the held jobs and continue eligible local work.
4. Use T3 delegation for remote work. Follow host and repository rules for isolation, provider, runtime and reviewer roles. Give each worker the same exact starting commit, its task, scenario and spec links, file limits, dependencies, checks, evidence location, permitted actions and stopping point. Ask it to verify the commit before work. Record the assignment before sending the next job. Wait for completion events. Avoid duplicate dispatch.
5. Integrate compatible results once. Run deterministic checks before independent reviews. Provide the required reviewers one immutable packet for the final head and base. Recheck changed code and review coverage after integration. Report progress, blockers and proof per job using `/show-status` if available. Fleet selection grants no permission to publish, merge or deploy.
