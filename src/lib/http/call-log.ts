/** One request and its response, as kept for evidence. Request and response bodies are stored already redacted. */
export interface CallRecord {
  seq: number;
  correlationId: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  /** Wall-clock time at the test runner (not any simulated product clock). */
  sentAt: string;
  /** The contract operation this call matched, filled in by the contract observer. */
  operation: string | null;
  request?: unknown;
  response?: unknown;
}

/** The calls one test made, in order, with correlation IDs that are unique per test and repeat. */
export class CallLog {
  readonly calls: CallRecord[] = [];
  private seq = 0;
  constructor(readonly prefix: string) {}

  nextId(): [number, string] {
    this.seq += 1;
    return [this.seq, `${this.prefix}-${String(this.seq).padStart(3, '0')}`];
  }
  add(call: CallRecord): void {
    this.calls.push(call);
  }
  /** The most recent `n` calls. */
  last(n: number): CallRecord[] {
    return this.calls.slice(-n);
  }
}
