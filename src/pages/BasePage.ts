import { expect, Locator, Page } from '@playwright/test';
import { escapeRegExp } from '../utils/text';

/**
 * Page Object base. Subclasses describe a screen in business vocabulary using accessible locators only
 * (role, label, visible text): if a control cannot be found by its label, that is an accessibility defect to report,
 * not a reason to reach for a CSS id. Every wait is on a condition a user would see; there are no sleeps.
 */
export abstract class BasePage {
  constructor(readonly page: Page) {}

  /** Path relative to the configured baseURL. */
  protected abstract readonly path: string;

  /** What "the page is usable" means for this screen. */
  protected abstract ready(): Promise<void>;

  async open(): Promise<this> {
    await this.page.goto(this.path);
    await this.ready();
    return this;
  }

  /** The value shown next to a label in a definition list (<dt>label</dt><dd>value</dd>) inside `scope`. */
  valueOf(term: string, scope: Locator | Page = this.page): Locator {
    return scope
      .getByRole('term')
      .filter({ hasText: new RegExp(`^${escapeRegExp(term)}`) })
      .locator('xpath=following-sibling::dd[1]')
      .first();
  }

  /** The customer app's own "ready" signal: it sets body[data-ready="true"] once it has loaded its data. */
  protected async appReady(): Promise<void> {
    await expect(this.page.locator('body')).toHaveAttribute('data-ready', 'true');
  }

  alert(): Locator {
    return this.page.getByRole('alert').filter({ hasText: /\S/ });
  }

  async expectHeading(name: string | RegExp): Promise<void> {
    await expect(this.page.getByRole('heading', { name })).toBeVisible();
  }
}
