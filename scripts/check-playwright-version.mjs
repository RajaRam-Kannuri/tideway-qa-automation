// CI guard: the Playwright the CI image ships must be the Playwright package.json pins, or browsers and test runner
// silently disagree.   node scripts/check-playwright-version.mjs <image-playwright-version>
import fs from 'fs';
import path from 'path';
import { ROOT } from './run-conventions.mjs';

const image = process.argv[2];
const pinned = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).devDependencies['@playwright/test'];
if (!image) {
  console.error('Usage: node scripts/check-playwright-version.mjs <image-playwright-version>');
  process.exit(2);
}
if (image.replace(/^v/, '') !== pinned) {
  console.error(`The CI image ships Playwright ${image}, but package.json pins @playwright/test ${pinned}. Change one to match.`);
  process.exit(1);
}
console.log(`CI image Playwright ${image} matches package.json.`);
