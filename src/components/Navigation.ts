import { BaseComponent } from './BaseComponent';

export type View = 'Send' | 'Activity' | 'Recipients' | 'Balances' | 'Convert';

/** The main navigation bar. */
export class Navigation extends BaseComponent {
  async open(view: View): Promise<void> {
    await this.root.getByRole('button', { name: view }).click();
  }
}
