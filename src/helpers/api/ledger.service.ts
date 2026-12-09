import { ApiService } from '../../lib/http/api-service';
import type { LedgerEntry, Reconciliation } from '../../utils/types';

/** GET /v1/ledger/*: the double-entry books behind the customer's money. Read-only, so only setup-style methods. */
export class LedgerService extends ApiService {
  entriesRaw(reference?: string) {
    return this.request<{ entries: LedgerEntry[] }>('GET', `/v1/ledger/entries${reference ? `?reference=${encodeURIComponent(reference)}` : ''}`);
  }
  async entries(reference?: string): Promise<LedgerEntry[]> {
    return (await this.entriesRaw(reference)).expect(200, 'read ledger').entries;
  }
  async reconciliation(): Promise<Reconciliation> {
    return (await this.request<Reconciliation>('GET', '/v1/ledger/reconciliation')).expect(200, 'read reconciliation');
  }
}
