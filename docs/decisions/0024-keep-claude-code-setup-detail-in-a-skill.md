---
status: accepted
date: 2026-12-16
---

# Keep Claude Code setup detail in a skill, and add nothing to a rule by default when Claude Code updates

## Context and problem statement

The three rule files about Claude Code itself held 3,360 words at v0.15.1 and 5,516 after the trims under [ADR 0022](0022-trim-rule-text-in-small-reviewed-steps.md) and the merges under [ADR 0023](0023-merge-rules-that-overlap-and-load-together.md). Much of the growth came from adapting to Claude Code releases: how a setting resolves, which event can block, what a sandbox leaves open. A session needs that only while it configures Claude Code, and each release can make it wrong. ADR 0022 cut statements of tool behaviour but kept anything phrased as an instruction, so most of this stayed. Where should it live, and what should a new release add?

The owner also ruled on 2026-12-16 that the floor for keeping or dropping a rule is the lower model, working upward. That replaces ADR 0022's test that every model in use must follow a rule without its text.

## Decision drivers

* Setup detail goes stale with Claude Code, and rule text ships to every adopter.
* A skill costs a session one description until it is opened. A rule file loads whole whenever a matching file is touched.
* A rule loads by itself and a skill has to be opened, so anything a session must act on unprompted stays a rule.
* Three hook details in these files were each followed in ten of ten Opus runs with no rules loaded, and a fourth was not followed with the rules either (`research/ablation/2026-12-15-native-load.md`).

## Considered options

* Leave the detail in the rules and keep trimming sentences.
* Move it to the handbook only.
* Move it to a skill, with a pointer from the rules.

## Decision outcome

Chosen option: "Move it to a skill, with a pointer from the rules". The owner approved it on 2026-12-16.

* The rules keep what changes how a session does ordinary work. No rule is removed or renamed.
* `plugins/house/skills/configure-claude-code/SKILL.md` holds only setup traps that fail without a message or that the official docs leave out. The rest is dropped, because the docs state it.
* No hook brings the skill in. The hooks rule loads by itself when a project's settings files or its `.claude/hooks` folder are opened, and its introduction names the skill. A repo that writes a plugin adds that plugin's hooks folder to `claudeHookGlobs`, as this one now does. User settings and shell variables match no path, so there the skill's own description and the bootstrap skill are what lead to it. The instructions that must not be missed (fail closed, set `onFailure`, use a managed deny rule for sessions with no hooks) stay in that rule. A hook that ran on each edit would speak too late, one that ran on each read would cost every adopter a process per read, and the owner keeps hooks for expensive or wasteful actions.
* A Claude Code release adds nothing to a rule by default. `.claude/skills/adapting-to-harness-updates/references/dispositions.md` says where a new fact goes.
* A rule, or an instruction in one, may be proposed for removal when Sonnet follows it without the text, on a task that does not give the answer away. A stronger model passing alone is never enough. This replaces the "every model in use" test in ADR 0022; the rest of that record stands.

### Consequences

* Good, because the rule files say how to work, and the part that ages with Claude Code is in one place.
* Good, because a release no longer makes the rules longer by default.
* Bad, because a session that changes a setting without opening the skill misses the detail. The hooks rule loads on the settings files and opens with the pointer to soften this.
* Bad, because dropped facts rest on the official docs staying as they are.

### Confirmation

`research/rule-organization/2026-12-16-claude-code-setup.md` says where each removed line went. A reviewer who did not write the change compares it with the old text. The harness-update pull request names any clause it adds to a rule and what a session would get wrong without it.

## More information

Issue #821 holds the wider work.
