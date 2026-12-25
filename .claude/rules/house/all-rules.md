<!-- house-managed v0.32.0 generated=rules-list DO NOT EDIT: house render writes this list from the rule files beside it; "rulesList": false in house.json turns it off -->
Each line is a rule this repo follows that `AGENTS.md` does not list; that file names the rest. The full text is in `.claude/rules/house/`.

### claude-code.md
- Put only what Claude would get wrong without it in the root file
- Keep the auto-memory index to hooks, and hold it under its cap
- Give a domain rule a paths list that resolves, and never leave a rule file unscoped
- Make a procedure a skill, not a rule
- Keep a skill body short, its references one level deep, and its name equal to its directory
- Disable model invocation on a skill with side effects

### claude-code-hooks.md
- Make a must-hold rule a hook, fail it closed, and test it with real payloads
- Keep the committed settings narrow and the local settings local

### claude-code-sessions.md
- Set the model explicitly on every subagent and workflow agent
- Run adversarial review in a fresh subagent with a named lens
- Plan when the approach is uncertain, and clear the context after two failed corrections
- Keep a session to one task, and start fresh rather than resume a large idle one
- Treat git state as shared across sessions
- Hand off through the repo, not a standing issue
- Check for a peer session before driving shared external state
