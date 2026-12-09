import { expect, Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';
import { escapeRegExp } from '../utils/text';

export type DevTab = 'Network' | 'Console' | 'Ledger' | 'Test controls' | 'Test data' | 'States and API';

/**
 * "Developer tools": the page's own network log, ledger, test controls and test fixtures. Not part of the customer
 * screens. Root: the complementary region "Developer and test tools". Tests drive the sandbox through the API
 * fixtures, so this component is for asserting what the page itself records and keeps out of customer view.
 */
export class DeveloperTools extends BaseComponent {
  async open(tab?: DevTab): Promise<void> {
    const toggle = this.page.getByRole('button', { name: 'Developer tools', exact: true });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(this.root).toBeVisible();
    if (tab) await this.root.getByRole('tab', { name: tab, exact: true }).click();
  }

  /** One entry of the network log, e.g. call('POST', '/v1/fx/conversions'). The newest comes first. */
  call(method: string, path: string): Locator {
    return this.root.getByRole('button', { name: new RegExp(`^${method} ${escapeRegExp(path)}(?=[?\\s\\d…])`) }).first();
  }

  /**
   * The detail of the selected call: request line, headers, body and response.
   * Accessibility finding: this <pre> has no accessible name, so it is found by the text every detail contains.
   */
  callDetail(): Locator {
    return this.root.getByText(/— Response/);
  }

  /** "Ledger entries" table rows that hold an entry (header row excluded). */
  ledgerEntries(): Locator {
    return this.root
      .getByRole('table', { name: 'Ledger entries' })
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell') });
  }

  /** "Test cards" table rows that hold a card (header row excluded). */
  testCards(): Locator {
    return this.root
      .getByRole('table', { name: 'Test cards' })
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell') });
  }
}
