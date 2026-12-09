import { Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';

/** Step 3 of sending: the final amounts, the payment method, and "Confirm and pay". */
export class ReviewAndPay extends BaseComponent {
  confirmButton(): Locator {
    return this.root.getByRole('button', { name: /^Confirm and pay/ });
  }
  async confirm(): Promise<void> {
    await this.confirmButton().click();
  }
  payOption(name: RegExp): Locator {
    return this.payWithList().getByRole('button', { name });
  }
  requoteButton(): Locator {
    return this.root.getByRole('button', { name: 'Get a new quote' });
  }
  async requote(): Promise<void> {
    await this.requoteButton().click();
  }
  /** "Reference for the recipient (optional)": what the customer typed must survive a failed attempt. */
  referenceField(): Locator {
    return this.root.getByLabel('Reference for the recipient (optional)');
  }
  /** The submit button whatever the payment method: "Confirm and pay <total>", or "Confirm transfer" for a bank transfer. */
  submitButton(): Locator {
    return this.root.getByRole('button', { name: /^Confirm (and pay|transfer)/ });
  }
  /** Every way to pay offered on this step. */
  payOptions(): Locator {
    return this.payWithList().getByRole('button');
  }
  /** The "Pay with …" list of payment options. */
  private payWithList(): Locator {
    return this.root.getByRole('list', { name: /Pay with/ });
  }
  async choosePayOption(name: RegExp): Promise<void> {
    await this.payOption(name).click();
  }
  async setReference(text: string): Promise<void> {
    await this.referenceField().fill(text);
  }
}
