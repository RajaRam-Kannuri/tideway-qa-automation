import { expect, Locator } from '@playwright/test';
import { BaseComponent } from './BaseComponent';

/**
 * The status headlines the page shows, by what happened to the transfer. Keyed by outcome rather than TransferStatus:
 * one status can show more than one headline (an overdue SENT_TO_PARTNER) and one headline covers several statuses.
 */
export const HEADLINES = {
  onItsWay: 'Your transfer is on its way',
  delivered: 'Delivered',
  awaitingBankTransfer: 'Waiting for your bank transfer',
  delayed: 'This transfer is taking longer than expected',
  couldNotBeDelivered: 'This transfer could not be delivered',
  paymentNotCompleted: 'Payment not completed',
} as const;
export type Headline = keyof typeof HEADLINES;

/** A transfer after payment: the status headline, its timeline and the receipt. */
export class TransferStatus extends BaseComponent {
  /** The one visible level-2 heading in the main region once a transfer is shown. */
  headline(): Locator {
    return this.root.getByRole('main').getByRole('heading', { level: 2 }).filter({ visible: true }).first();
  }
  /** The headline reads exactly HEADLINES[outcome]. Pass `timeout` only for a change the page notices on its own. */
  async expectHeadline(outcome: Headline, options: { message?: string; timeout?: number } = {}): Promise<void> {
    await expect(this.headline(), options.message).toHaveText(HEADLINES[outcome], { timeout: options.timeout });
  }
  timeline(): Locator {
    return this.root.getByRole('list', { name: 'Transfer timeline' });
  }
  receipt(): Locator {
    return this.root.getByRole('heading', { name: 'Receipt' }).locator('xpath=following-sibling::dl[1]');
  }
  /** The sentence under the headline that says what happened to the money. */
  summary(): Locator {
    return this.headline().locator('xpath=../following-sibling::p[1]');
  }
  /** The step the transfer is waiting on, shown last in the timeline while it is not final. */
  currentStep(): Locator {
    return this.timeline().getByRole('listitem').last();
  }
  cancelButton(): Locator {
    return this.root.getByRole('button', { name: 'Cancel this transfer' });
  }
  traceButton(): Locator {
    return this.root.getByRole('button', { name: 'Ask us to trace this transfer' });
  }
  /** "Cancellation, refunds and help", opened. */
  async openRights(): Promise<Locator> {
    const summary = this.root.getByText('Cancellation, refunds and help', { exact: true });
    await summary.click();
    return summary.locator('xpath=..');
  }
}
