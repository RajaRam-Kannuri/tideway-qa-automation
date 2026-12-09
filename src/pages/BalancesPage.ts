import { Locator } from '@playwright/test';
import { BasePage } from './BasePage';

/** The Balances view. */
export class BalancesPage extends BasePage {
  protected readonly path = '/';
  protected async ready(): Promise<void> {
    await this.table().waitFor();
  }
  table(): Locator {
    return this.page.getByRole('table', { name: 'Available balance by currency' });
  }
  /** The balance shown for one currency. */
  balance(currency: string): Locator {
    return this.table()
      .getByRole('row', { name: new RegExp(`^${currency}\\b`) })
      .getByRole('cell');
  }
  /** A saved card, found by its "Remove <card>" button, e.g. savedCard('Visa •••• 4242'). */
  savedCard(name: string): Locator {
    return this.page.getByRole('button', { name: `Remove ${name}`, exact: true });
  }
}
