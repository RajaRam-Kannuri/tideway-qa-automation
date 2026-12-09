import { RATES_PATH } from '../../utils/constants/protocol';

/** What the instance says about its rates (contract: GET /v1/fx/rates rateSource). */
export interface RateSource {
  source?: string;
  [key: string]: unknown;
}

/**
 * Tideway must be reachable at `baseURL`, and on fixed rates. Live rates would make every exact-amount test fail, and
 * fail for the wrong reason, so the run stops here with an explanation instead. Returns the rate source, for run.json.
 */
export async function checkFixedRates(baseURL: string): Promise<RateSource | undefined> {
  let rates: { rateSource?: RateSource };
  try {
    rates = (await (await fetch(`${baseURL}${RATES_PATH}`)).json()) as typeof rates;
  } catch (e) {
    throw new Error(
      `Tideway is not reachable at ${baseURL} (${(e as Error).message}).\n` +
        'Start Tideway the way your team normally does, then set BASE_URL to it (see README).',
    );
  }
  if (rates?.rateSource?.source !== 'fixed') {
    throw new Error(
      `Tideway at ${baseURL} is using ${rates?.rateSource?.source ?? 'unknown'} rates. The deterministic suites need fixed rates.\n` +
        'Point BASE_URL at an instance started in fixed-rate mode.',
    );
  }
  return rates.rateSource;
}
