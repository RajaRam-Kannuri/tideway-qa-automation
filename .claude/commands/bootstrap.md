---
description: Check prerequisites, install dependencies and the browser, verify the framework, and run the product preflight
---

Bootstrap this checkout. Follow AGENTS.md and keep setting values out of the report.

1. Compare `node --version` with the package engine requirement. Use `.nvmrc` for the recommended version.
2. If absent, copy `.env.example` to `.env` without overwriting an existing file. Run `npm run setup` and `npm run verify`.
3. Check presence only using Node's dotenv loader, which preserves shell overrides:
   ```sh
   node --env-file=.env -e 'for (const key of ["BASE_URL", "CONTRACT_URL", "WEBHOOK_SECRET"]) console.log(key, process.env[key]?.trim() ? "set" : "missing")'
   ```
4. If all three settings are present, run `npx playwright test --project=setup`. This checks reachability, fixed rates and the published contract in one step.
5. Report measured outcomes and any missing setting names. Omit raw error output containing configured values.
