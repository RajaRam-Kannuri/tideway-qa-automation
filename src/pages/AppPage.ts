import { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';
import { SENSITIVE_CARD_FIELDS } from '../components/CardForm';
import { DeveloperTools } from '../components/DeveloperTools';
import type { RecordingMask } from '../lib/recording-mask';
import { Navigation, type View } from '../components/Navigation';
import { ActivityPage } from './ActivityPage';
import { BalancesPage } from './BalancesPage';
import { ConvertPage } from './ConvertPage';
import { SendMoneyPage } from './SendMoneyPage';

/** The accessible name of the page's developer and test tools panel, which lists raw API requests and tokens. */
export const DEV_TOOLS_REGION = 'Developer and test tools';

/**
 * What is blurred on screen in every test run, so a video never shows card data: the same card fields and panel that
 * sensitive() masks in failure screenshots, named the way the page labels them.
 */
export const RECORDING_MASK: RecordingMask = { labels: SENSITIVE_CARD_FIELDS, regions: [DEV_TOOLS_REGION] };

/** The customer web app: a single page with views reached from the main navigation. */
export class AppPage extends BasePage {
  protected readonly path = '/';
  readonly nav: Navigation;
  readonly send: SendMoneyPage;
  readonly balances: BalancesPage;
  readonly activity: ActivityPage;
  readonly convert: ConvertPage;
  readonly dev: DeveloperTools;

  constructor(page: Page) {
    super(page);
    this.nav = new Navigation(page.getByRole('navigation', { name: 'Main' }));
    this.send = new SendMoneyPage(page);
    this.balances = new BalancesPage(page);
    this.activity = new ActivityPage(page);
    this.convert = new ConvertPage(page);
    this.dev = new DeveloperTools(page.getByRole('complementary', { name: DEV_TOOLS_REGION }));
  }

  protected async ready(): Promise<void> {
    await this.appReady();
  }

  override async open(view?: View): Promise<this> {
    if (view) await this.nav.open(view);
    else await super.open();
    return this;
  }

  /** The demo notice at the top of every screen. */
  notice(): Locator {
    return this.page.getByRole('note');
  }

  /** Everything that may show payment data or tokens: masked in failure screenshots. */
  sensitive(): Locator[] {
    return [...this.send.card.sensitive(), this.dev.root];
  }
}
