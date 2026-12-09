# CLAUDE.md

All project instructions live in AGENTS.md, which every coding agent reads. Claude Code loads it through this import:

@AGENTS.md

After each product run (including failed runs), use the same `REPORTS_DIR` and `TEST_RESULTS_DIR` for `npm run artifacts:redact` and then `npm run artifacts:scan`. Complete both successfully before inspecting or handing off reports, screenshots or traces. This applies to subagent runs as well.
