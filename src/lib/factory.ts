/**
 * Test data builder: valid by default, so a test states only the fields it is about.
 *
 *   class CardFactory extends Factory<CardRequest, 'approved' | 'declined'> {
 *     protected defaults(variant) { return { number: ..., cvc: '737' }; }
 *   }
 *   cards.build()                                   a valid card
 *   cards.build({ cvc: '12' })                      one field changed
 *   cards.build({}, { variant: 'declined' })        a different valid starting point
 *   cards.build({}, { without: ['cvc'] })           a field missing
 *
 * When the product's request shape changes, it is fixed here once, not in every test.
 */
export interface BuildOptions<T, V> {
  variant?: V;
  without?: (keyof T)[];
}

export abstract class Factory<T extends object, V = undefined> {
  protected abstract defaults(variant: V | undefined): T;

  build(overrides: Partial<T> & Record<string, unknown> = {}, options: BuildOptions<T, V> = {}): T {
    const value = { ...this.defaults(options.variant), ...overrides } as T;
    for (const key of options.without ?? []) delete (value as Record<PropertyKey, unknown>)[key];
    return value;
  }

  buildList(count: number, overrides: (index: number) => Partial<T> = () => ({}), options: BuildOptions<T, V> = {}): T[] {
    return Array.from({ length: count }, (_, i) => this.build(overrides(i), options));
  }
}
