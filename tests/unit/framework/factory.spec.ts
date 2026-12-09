import { test, expect } from '@playwright/test';
import { Factory } from '@tideway/lib/factory';

interface Order {
  sku: string;
  quantity: number;
  note?: string;
}
class OrderFactory extends Factory<Order, 'bulk'> {
  protected defaults(variant?: 'bulk'): Order {
    return { sku: 'SKU-1', quantity: variant === 'bulk' ? 100 : 1, note: 'gift' };
  }
}
const orders = new OrderFactory();

test('valid by default; a test states only the field it is about', () => {
  expect(orders.build()).toEqual({ sku: 'SKU-1', quantity: 1, note: 'gift' });
  expect(orders.build({ quantity: 0 })).toEqual({ sku: 'SKU-1', quantity: 0, note: 'gift' });
});

test('variants, missing fields and lists', () => {
  expect(orders.build({}, { variant: 'bulk' }).quantity).toBe(100);
  expect(orders.build({}, { without: ['note'] })).toEqual({ sku: 'SKU-1', quantity: 1 });
  expect(orders.buildList(3, i => ({ sku: `SKU-${i}` })).map(o => o.sku)).toEqual(['SKU-0', 'SKU-1', 'SKU-2']);
});

test('every build is a fresh object', () => {
  const a = orders.build();
  a.quantity = 5;
  expect(orders.build().quantity).toBe(1);
});
