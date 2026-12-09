import { BaseComponent } from './BaseComponent';

/** The issuer's 3-D Secure challenge. */
export class CardChallenge extends BaseComponent {
  async submit(code: string): Promise<void> {
    await this.root.getByLabel('6-digit code from your bank').fill(code);
    await this.root.getByRole('button', { name: 'Verify and pay' }).click();
  }
}
