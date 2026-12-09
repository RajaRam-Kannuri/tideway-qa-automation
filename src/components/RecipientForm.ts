import { expect, Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';
import { escapeRegExp } from '../utils/text';
import type { RailTestData } from '../utils/constants/corridors';

/**
 * How the page labels each recipient field. Page knowledge, so it lives here and not in tests.
 * Adding a payout rail with new fields: add their labels here.
 */
export const FIELD_LABELS: Record<string, string> = {
  bankCode: 'Bank code (BIC)',
  accountNumber: 'Account number',
  walletNumber: 'Wallet mobile number',
  mobileNumber: "Recipient's mobile number",
  ifsc: 'IFSC code',
  upiId: 'UPI ID',
  sortCode: 'Sort code',
  iban: 'IBAN',
};

const DETAILS_HEADING = "Check the recipient's details";
const RAIL_LABEL = 'How they get the money';

/** Step 2 of sending: a new recipient, then the customer confirms their details. */
export class RecipientForm extends BaseComponent {
  async add(name: string, rail: RailTestData): Promise<void> {
    await this.fillIn(name, rail);
    await expect(this.detailsHeading()).toBeVisible();
  }

  /**
   * Fills the new-recipient form and presses "Save recipient", without assuming it is accepted.
   * `fields` defaults to the rail's valid fields; pass others to see how the page explains a bad value.
   */
  async fillIn(name: string, rail: RailTestData, fields: Record<string, string> = rail.fields): Promise<void> {
    await this.root.getByLabel('Full name').fill(name);
    await this.railSelect().selectOption(rail.rail);
    for (const [field, value] of Object.entries(fields)) {
      const label = FIELD_LABELS[field];
      if (!label) throw new Error(`RecipientForm does not know the label of recipient field "${field}" yet: add it to FIELD_LABELS`);
      // The field's name is its label followed by its hint ("UPI ID name@provider"); the rail <select> also contains the label
      // text of its options, so the field is found as a textbox whose name starts with the label.
      await this.root.getByRole('textbox', { name: new RegExp(`^${escapeRegExp(label)}`) }).fill(value);
    }
    await this.root.getByRole('button', { name: 'Save recipient' }).click();
  }

  /** Opens the "Add a new recipient" section again once a recipient exists. */
  async addAnother(): Promise<void> {
    await this.root.getByText('Add a new recipient', { exact: true }).click();
  }

  /** The payout rails offered for the chosen corridor, in the order shown. */
  railOptions(): Locator {
    return this.railSelect().getByRole('option');
  }

  /** A saved recipient offered for this corridor. */
  saved(name: string): Locator {
    return this.root.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
  }

  /** The "Check the recipient's details" list the customer must confirm. */
  detailsCheck(): Locator {
    return this.detailsHeading().locator('xpath=following-sibling::dl[1]');
  }

  /** The visible Continue button of this step. */
  continueButton(): Locator {
    return this.root.getByRole('button', { name: 'Continue' });
  }

  /** Back to the amount step. */
  async back(): Promise<void> {
    await this.root.getByRole('button', { name: 'Back' }).click();
  }

  async confirmDetails(): Promise<void> {
    await this.root.getByLabel('These details are correct').check();
    await this.continueButton().click();
    await expect(this.root.getByRole('heading', { name: 'Review and pay' })).toBeVisible();
  }

  private detailsHeading(): Locator {
    return this.root.getByRole('heading', { name: DETAILS_HEADING });
  }
  private railSelect(): Locator {
    return this.root.getByLabel(RAIL_LABEL);
  }
}
