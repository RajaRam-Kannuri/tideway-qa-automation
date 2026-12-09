import { expect, Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';
import type { RailTestData } from '../utils/constants/corridors';

const CORRIDOR_LABEL = "Recipient's country and currency";
const AMOUNT_LABEL = 'You send';

/** Step 1 of sending: corridor and amount, with a live price preview. */
export class AmountStep extends BaseComponent {
  /** `corridor` is the page's corridor label ("Philippines · PHP") or a rail, whose label is used. */
  async enter(amount: string, corridor: string | RailTestData): Promise<void> {
    await this.fillIn(amount, corridor);
    await expect(this.continueButton(), 'a fresh quote enables Continue').toBeEnabled();
  }
  /** Chooses the corridor and types the amount without assuming a quote comes back (for a failing quote). */
  async fillIn(amount: string, corridor: string | RailTestData): Promise<void> {
    await this.root.getByLabel(CORRIDOR_LABEL).selectOption({ label: typeof corridor === 'string' ? corridor : corridor.label });
    await this.type(amount);
  }
  /** Types an amount without assuming the page accepts it (for amounts the page must refuse). */
  async type(amount: string): Promise<void> {
    await this.root.getByLabel(AMOUNT_LABEL).fill(amount);
  }
  /** The "You send" amount field: what the customer typed must survive a failed quote. */
  amountField(): Locator {
    return this.root.getByLabel(AMOUNT_LABEL);
  }
  continueButton(): Locator {
    return this.root.getByRole('button', { name: 'Continue' });
  }
  async continue(): Promise<void> {
    await this.continueButton().click();
  }
  /** The recipient amount, shown as a live preview next to its label (not in a definition list). */
  recipientGetsPreview(): Locator {
    return this.root.getByText('Recipient gets', { exact: true }).filter({ visible: true }).locator('xpath=following-sibling::*[1]');
  }
}
