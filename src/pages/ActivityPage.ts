import { Locator } from '@playwright/test';
import { BasePage } from './BasePage';
import { escapeRegExp } from '../utils/text';

/** The Activity view: one entry per transfer. */
export class ActivityPage extends BasePage {
  protected readonly path = '/';
  protected async ready(): Promise<void> {}
  /** The newest entry for a recipient. */
  entryFor(recipient: string): Locator {
    return this.page.getByRole('button', { name: new RegExp(escapeRegExp(recipient)) }).first();
  }
  /**
   * Every entry in the list, newest first.
   * Accessibility finding: the activity list has no accessible name, so it is reached from its "Activity" heading.
   */
  entries(): Locator {
    return this.page.getByRole('heading', { name: 'Activity', level: 2 }).locator('xpath=following-sibling::ul[1]').getByRole('button');
  }
}
