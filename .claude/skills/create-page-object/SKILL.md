---
name: create-page-object
description: Add a Tideway page object (src/pages/<Name>Page.ts extending BasePage) or component object (src/components/<Name>.ts extending BaseComponent), with role/label/text locators only, and expose it to tests through AppPage (the `ui` of the app fixture) and src/testkit.ts. Use when a browser test needs a screen, region, control or visible text that no page object offers yet.
---

# Create a page or component object

Read first: `src/pages/BasePage.ts`, `src/components/BaseComponent.ts`, `src/pages/AppPage.ts` (how pages are
composed and reached by tests), `src/pages/ConvertPage.ts` (a small page), `src/components/CardForm.ts` (a component
with label constants and masking).

## Page or component?
- **Page** (`src/pages/<Name>Page.ts`, extends `BasePage`): a whole view, with a `path` and a `ready()` condition.
- **Component** (`src/components/<Name>.ts`, extends `BaseComponent`): a region inside a view (form, dialog,
  timeline, list), scoped to a `root` locator, reused by pages.

## Checklist
1. Locators: `getByRole`, `getByLabel`, `getByText` only (plus `BasePage.valueOf(term)` for `<dt>/<dd>` pairs). If a
   control cannot be found by role or label, that is an accessibility defect to report, not a reason for CSS.
2. Scope: components search inside `this.root`; pages scope to a landmark (`getByRole('main')`) when a name repeats.
3. `ready()` waits on something a user sees (a heading, or `this.appReady()` for the app's `data-ready` signal).
4. Methods speak business vocabulary (`getQuote()`, `add(card)`), return `Locator`s for assertions, and never
   assert outcomes themselves except in `ready()`. Actions do not assume success (see `CardForm.submit`).
5. Visible text that tests match (labels, headlines) is declared once as an exported `as const` object beside the
   object (`CARD_FIELDS`, `HEADLINES`) and exported through `src/testkit.ts`. Closed sets become a union type
   (`SummaryTerm`, `ProgressStep`).
6. Anything that can show card data or tokens is returned from a `sensitive(): Locator[]` and added to
   `AppPage.sensitive()` so failure screenshots mask it.
7. Expose it: a view becomes a `readonly` field of `AppPage` (constructed in its constructor), so tests reach it as
   `app.ui.<name>`; a component becomes a field of the page that contains it. Export the class from
   `src/testkit.ts` only if tests must construct it themselves (as `AppPage`/`SendMoneyPage` are, for the standalone
   build); export its text constants and types.

## Template: component (based on src/components/CardForm.ts)

```ts
import { Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';

/** How the page labels each field, in the order the form shows them. */
export const <NAME>_FIELDS = {
  name: '<Visible label>',
  amount: '<Visible label>',
} as const;
export type <Name>Field = (typeof <NAME>_FIELDS)[keyof typeof <NAME>_FIELDS];

/** <What this region is, in the customer's words>. */
export class <Name> extends BaseComponent {
  field(label: <Name>Field): Locator {
    return this.root.getByLabel(label);
  }
  /** Fills the form and presses "<Button>", without assuming the page accepts it. */
  async submit(values: Record<keyof typeof <NAME>_FIELDS, string>): Promise<void> {
    for (const key of Object.keys(<NAME>_FIELDS) as (keyof typeof <NAME>_FIELDS)[]) await this.field(<NAME>_FIELDS[key]).fill(values[key]);
    await this.root.getByRole('button', { name: '<Button>' }).click();
  }
}
```

## Template: page (based on src/pages/ConvertPage.ts)

```ts
import { expect, Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { <Name> } from '../components/<Name>';

/** The <View> view: <one line on what the customer does here>. */
export class <View>Page extends BasePage {
  protected readonly path = '/';
  readonly form: <Name>;

  constructor(page: Page) {
    super(page);
    this.form = new <Name>(page.getByRole('main'));
  }
  protected async ready(): Promise<void> {
    await expect(this.page.getByRole('heading', { name: '<View heading>' })).toBeVisible();
  }
  /** The result, announced as a status message. */
  status(): Locator {
    return this.page.getByRole('status');
  }
}
```

Wire it in `src/pages/AppPage.ts`: `readonly <view>: <View>Page;` and `this.<view> = new <View>Page(page);` in the
constructor; if it is reached from the main navigation, add its name to `View` in `src/components/Navigation.ts`.
In `src/testkit.ts`: `export { <NAME>_FIELDS, type <Name>Field } from './components/<Name>';`.

## Where each piece goes
| Piece | Place |
|---|---|
| A view | `src/pages/<View>Page.ts`, field on `AppPage` |
| A region | `src/components/<Name>.ts`, field on its page |
| Visible text / label set | `as const` export beside the object, re-exported by `src/testkit.ts` |
| Network predicates and route faults | `src/helpers/ui-network.helper.ts` (not in a page object) |

## Forbidden
- CSS ids/classes, XPath, `nth()` on unscoped generic selectors, `data-testid` that the product does not ship.
  (The only non-role locators in use are `body` as the app root and `BasePage.valueOf`'s `following-sibling::dd`.)
- Importing `src/data`, `src/helpers`, `src/fixtures` or `src/testkit` from pages; components additionally may not
  import pages (lint, `eslint.config.mjs`). Only `@playwright/test`, `src/utils`, `src/lib` and components below.
- `waitForTimeout`, sleeps, retry loops; `expect` assertions about outcomes inside action methods.
- Hard-coded test data or amounts; product source imports.

## Verify
```sh
npm run typecheck
npm run lint
npx prettier --check src/pages/<View>Page.ts src/components/<Name>.ts src/pages/AppPage.ts src/testkit.ts
npx playwright test tests/e2e/<spec using it>.spec.ts --repeat-each=3
```
A page object ships with the journey that uses it (`create-ui-test`): new behaviour needs a test.
