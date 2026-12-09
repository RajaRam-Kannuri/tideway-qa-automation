import { expect, Locator } from '@playwright/test';
import { BasePage } from './BasePage';

/** The Convert view: a quote between two of the customer's balances, then convert or reverse the last conversion. */
export class ConvertPage extends BasePage {
  protected readonly path = '/';
  protected async ready(): Promise<void> {
    await expect(this.page.getByRole('heading', { name: 'Convert between your balances' })).toBeVisible();
  }

  async choose(from: string, to: string, amount: string): Promise<void> {
    const main = this.page.getByRole('main');
    // A <select> inside its <label> takes the selected option into its name ("From USD"), so names are matched by prefix.
    await main.getByRole('combobox', { name: /^From\b/ }).selectOption(from);
    await main.getByRole('combobox', { name: /^To\b/ }).selectOption(to);
    await main.getByRole('textbox', { name: 'Amount', exact: true }).fill(amount);
  }
  async getQuote(): Promise<void> {
    await this.page.getByRole('button', { name: 'Get quote' }).click();
  }
  convertButton(): Locator {
    // The main navigation also has a "Convert" button; this one is in the view.
    return this.page.getByRole('main').getByRole('button', { name: 'Convert', exact: true });
  }
  reverseButton(): Locator {
    return this.page.getByRole('button', { name: 'Reverse last conversion' });
  }
  /** The conversion's progress and result, announced as a status message. */
  status(): Locator {
    return this.page.getByRole('status');
  }
  /** A line of the quote: "Rate", "Fee", "You pay" or "You get". */
  quoted(term: 'Rate' | 'Fee' | 'You pay' | 'You get'): Locator {
    return this.valueOf(term, this.page.getByRole('main'));
  }
}
