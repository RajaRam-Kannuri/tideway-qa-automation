---
description: Audit a change (PR number, base branch, or local diff) against the repository rules via the pr-auditor subagent
argument-hint: "[PR number | base branch] (default: local changes against main)"
---

Review **$ARGUMENTS** using the pr-auditor. Pass it the diff, changed files, and instructions below.

- For a PR number, get `headRefOid`, base, and files with `gh pr view`, and fetch the patch with `gh pr diff`. Run local checks only if HEAD matches that SHA and the checkout is clean. Otherwise review the patch and report the checks as unverified.
- For a base branch, review `git diff <base>...HEAD`. Run checks only on a clean checkout.
- With no argument, include `git diff main...HEAD`, `git diff HEAD`, and the contents of relevant untracked files listed by `git ls-files --others --exclude-standard`.
- Report findings with file and line, the affected behavior, and a fix. Include the exact revision or working tree checked and measured check outcomes. Keep the review local and read-only.
