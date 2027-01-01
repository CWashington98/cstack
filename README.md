# cstack

The agent skills Crishon uses every day, in every project. They work in Claude Code and Codex.

cstack is a list of skills and nothing else. A few are written here. The rest come from other people's stacks and are installed from their repositories at a pinned commit.

## From an idea to a reviewed PR

- **Before coding**, use `/grill-spec` to settle the examples and proof in the project's OpenSpec flow. Use `/prototype` if trying an example would settle a choice. A discussion stays in chat.
- **When splitting approved work**, use `/run-on-fleet`. Where the shared configuration makes this the default, agents can select machines without a separate request. Its [batch selector](skills/run-on-fleet/selection.md) works locally with Node 20+. Remote assignment needs T3 and the owner's fleet-dispatch setup.
- **At the end**, use `/verify` to compare what ran with the agreed examples. The optional [scenario report](skills/verify/scenarios.md) flags missing, skipped and inconsistent evidence.
- **Choose a stopping point**. Ask for `/full-stop` to leave a reviewed PR open for you. Explicitly request `/full-send` to include the merge once all gates pass. The installer applies [these changes](delivery.patch) to the pinned delivery skills. “Full stop” used as punctuation starts nothing.
- **Any time**, use `/show-status` for a read-only update. Add `visual` for a chart. Several PRs get a visual with blockers, proof links and merge order automatically.

## Skills

### Written here

| Skill | Say | When to use it |
|---|---|---|
| `grill-spec` | "grill the spec" | When an idea or existing OpenSpec change needs decisions before coding. |
| `run-on-fleet` | "use the fleet" | When you need a particular machine or want to split approved tasks across machines. |
| `show-status` | "where are we?" | When you want progress and proof without taking action. |
| `plain` | "plain" | When readers need to understand the text without outside context. |
| `verify` | "prove it" | When checking agreed examples before declaring the work done. |
| `overnight` | "I'm going to sleep" | When leaving sessions running with a morning report. Requires T3 threads and scheduling. |
| `handoff` | `/handoff` | When another session will continue the work, or before you compact a long one. Only you can start it. |
| `prune-agent-docs` | "prune agent docs" | When agents miss rules or the same instructions appear in several places. |

### Agents

| Agent | What it does |
|---|---|
| `claims-auditor` | Checks whether work claimed as done is really done. It re-runs the tests itself, checks the scope and says ready or not ready. |
| `runner` | Runs tests, builds and searches on a small model and reports only what matters. |

### Picked from other stacks

Listed in [picks.txt](picks.txt), each pinned to a commit.

| From | Skills |
|---|---|
| [tstack](https://github.com/t3dotgg/tstack) (Theo Browne) | `full-send`, `full-stop`, `council`, `sol-loop`, `file-pr`, `takeover`, `babysit-pr`, `modernize`, `catch-up`, `leaving-pr-comments` |
| [pstack](https://github.com/cursor/plugins/tree/main/pstack) (Lauren Tan) | `unslop`, `typescript-best-practices`, `show-me-your-work` |
| [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (Cursor) | `verify-this` |
| [mattpocock/skills](https://github.com/mattpocock/skills) (Matt Pocock) | `tdd`, `grill-with-docs`, `improve-codebase-architecture`, `prototype`, `grilling`, `domain-modeling`, `codebase-design` |

[delivery.patch](delivery.patch) also corrects three picks for this setup: `sol-loop` starts reviewers with the `general` role, `council` names a current Gemini model, and `verify-this` no longer names tools that aren't installed. When you move a pin, check that the patch still applies.

Some picks call each other. For example, `full-stop` uses `full-send` for checks and `show-status` for the handoff.

Saying “catch me up” invokes `catch-up`. It can close obsolete work, post comments using `leaving-pr-comments`, clean up resources, or rebase and push an active branch with `--force-with-lease`. For a summary alone, ask for a read-only status report.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/CWashington98/cstack/main/install.sh | bash
```

Or from a clone: `bash install.sh`. Run it again to update.

It copies the skills into `~/.claude/skills` and `~/.codex/skills`, and the agents into `~/.claude/agents`. It honors `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. Before it replaces a skill that differs, it saves the old copy in `.cstack-backup/` in the same folder. Skills you added yourself under other names are never touched.

`babysit-pr` needs `python3`, and `council` and `sol-loop` need models from other providers (see tstack's README).

### Coming from the old plugin version

cstack used to be a Claude Code plugin marketplace. Remove it once:

```bash
claude plugin marketplace remove cstack
```

Then delete any `@cstack` entries under `enabledPlugins` and the `cstack` entry under `extraKnownMarketplaces` in each project's `.claude/settings.json`. The old version is kept at the git tag `archive/plugins-v4`.

## Changing cstack

- **Add a pick:** add a line to `picks.txt`. Check that the source has a license file first.
- **Update a pick:** change its commit in `picks.txt`, read what changed upstream, then run `bash tests/install.test.sh`.
- **Add our own skill:** a folder in `skills/` with a `SKILL.md`, written as plain instructions. Keep project-specific scripts in the project. Test shared helpers with `node --test tests/*.test.mjs`.
- **Project-specific skills** stay in that project's `.claude/skills/`.

## License

[MIT](LICENSE). Picked skills keep their own license, which the installer copies into each skill's folder. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
