import { Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';

export interface CardDetails {
  number: string;
  expiry: string;
  cvc: string;
  holder: string;
}

/** How the page labels each card field, in the order the form shows them. */
export const CARD_FIELDS = {
  number: 'Card number',
  expiry: 'Expiry (MM/YY)',
  cvc: 'Security code',
  holder: 'Name on card',
} as const satisfies Record<keyof CardDetails, string>;

export type CardField = (typeof CARD_FIELDS)[keyof typeof CARD_FIELDS];

/** The fields that hold payment data, masked in failure screenshots. */
export const SENSITIVE_CARD_FIELDS: readonly CardField[] = [CARD_FIELDS.number, CARD_FIELDS.cvc, CARD_FIELDS.holder];

/** "Add a card" on the review step. Its fields are masked in failure screenshots. */
export class CardForm extends BaseComponent {
  async add(card: CardDetails): Promise<void> {
    await this.open();
    await this.submit(card);
  }
  /** Opens "Add a card" unless it is already open (it stays open after the page refuses a card). */
  async open(): Promise<void> {
    if (!(await this.field(CARD_FIELDS.number).isVisible())) await this.root.getByText('Add a card', { exact: true }).click();
  }
  /** Fills the open form and presses "Save card", without assuming the card is accepted. */
  async submit(card: CardDetails): Promise<void> {
    for (const key of Object.keys(CARD_FIELDS) as (keyof CardDetails)[]) await this.field(CARD_FIELDS[key]).fill(card[key]);
    await this.root.getByRole('button', { name: 'Save card' }).click();
  }
  field(label: CardField): Locator {
    return this.root.getByLabel(label);
  }
  /** Regions that hold payment data, for screenshot masking. */
  sensitive(): Locator[] {
    return SENSITIVE_CARD_FIELDS.map(l => this.field(l));
  }
}
