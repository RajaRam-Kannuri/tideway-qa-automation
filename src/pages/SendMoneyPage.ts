import { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import type { RailTestData } from '../utils/constants/corridors';
import { AmountStep } from '../components/AmountStep';
import { CardChallenge } from '../components/CardChallenge';
import { CardForm } from '../components/CardForm';
import { RecipientForm } from '../components/RecipientForm';
import { ReviewAndPay } from '../components/ReviewAndPay';
import { TransferStatus } from '../components/TransferStatus';

/** The steps of the "Progress" list, in order. */
export type ProgressStep = 'Amount' | 'Recipient' | 'Review and pay' | 'Status';

/** The labelled values the send journey shows (price preview, review, status and receipt): the <dt> text of each. */
export type SummaryTerm =
  | 'You send'
  | 'Recipient gets'
  | 'Transfer fee'
  | 'Payment method fee'
  | 'Total you pay'
  | 'Total to pay'
  | 'Total paid'
  | 'Account'
  | 'Paid out by'
  | 'Paid with'
  | 'Reference'
  | 'Transfer ID'
  | 'Refunded'
  | 'Expected to arrive'
  | 'Expected availability'
  | 'Amount to send'
  | 'Payment reference';

export interface ToReview {
  amount: string;
  corridor: string;
  recipient: string;
  rail: RailTestData;
}

/** The send-money journey, composed of its steps. Accessible locators only; waits only on what the customer sees. */
export class SendMoneyPage extends BasePage {
  protected readonly path = '/';
  readonly amount: AmountStep;
  readonly recipient: RecipientForm;
  readonly review: ReviewAndPay;
  readonly card: CardForm;
  readonly challenge: CardChallenge;
  readonly status: TransferStatus;

  constructor(page: Page) {
    super(page);
    const body = page.locator('body');
    this.amount = new AmountStep(body);
    this.recipient = new RecipientForm(body);
    this.review = new ReviewAndPay(body);
    this.card = new CardForm(body);
    this.challenge = new CardChallenge(body);
    this.status = new TransferStatus(body);
  }

  protected async ready(): Promise<void> {
    await this.appReady();
  }

  /** A labelled value of the journey, e.g. valueOf('Total you pay') or valueOf('Paid with', send.status.receipt()). */
  override valueOf(term: SummaryTerm, scope?: Locator | Page): Locator {
    return super.valueOf(term, scope);
  }

  /** One step of the "Progress" list; the current one has aria-current="step". */
  progressStep(name: ProgressStep): Locator {
    return this.page.getByRole('list', { name: 'Progress' }).getByText(name, { exact: true });
  }

  /** Amount, recipient and confirmation of their details: the customer arrives at "Review and pay". */
  async reachReviewAndPay(to: ToReview): Promise<void> {
    await this.amount.enter(to.amount, to.corridor);
    await this.amount.continue();
    await this.recipient.add(to.recipient, to.rail);
    await this.recipient.confirmDetails();
  }
}
