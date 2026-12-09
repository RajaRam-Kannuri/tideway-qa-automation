import { Locator, Page } from '@playwright/test';

/** Component Object base: one reusable region of a page (a form, a dialog, a timeline), scoped to its root. */
export abstract class BaseComponent {
  constructor(readonly root: Locator) {}

  get page(): Page {
    return this.root.page();
  }
}
