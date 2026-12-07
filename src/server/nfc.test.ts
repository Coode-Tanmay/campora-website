import test from 'node:test';
import assert from 'node:assert/strict';
import { createNfcRouter, calculateNfcLineTotal, isValidNfcUtr } from './nfc';

const passThrough = (_req: any, _res: any, next: (error?: unknown) => void) => next();

test('NFC UTR validation accepts plausible references and rejects unsafe input', () => {
  assert.equal(isValidNfcUtr('123456789012'), true);
  assert.equal(isValidNfcUtr('AB12-CD34'), true);
  assert.equal(isValidNfcUtr('12345'), false);
  assert.equal(isValidNfcUtr('123456<script>'), false);
  assert.equal(isValidNfcUtr(null), false);
});

test('NFC line totals are rounded to paise', () => {
  assert.equal(calculateNfcLineTotal(19.99, 3), 59.97);
  assert.equal(calculateNfcLineTotal(0.1, 3), 0.3);
  assert.equal(calculateNfcLineTotal(0, 100), 0);
});

test('NFC router exposes the expected customer and admin boundaries', () => {
  const router: any = createNfcRouter({
    supabase: {} as any,
    requireAuth: passThrough as any,
    requireAdmin: passThrough as any,
    rateLimiters: { api: passThrough as any, createOrder: passThrough as any, submitPayment: passThrough as any },
  });
  const routes = router.stack
    .filter((layer: any) => layer.route)
    .map((layer: any) => ({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods),
      handlerCount: layer.route.stack.length,
    }));
  const find = (method: string, path: string) => routes.find((route: any) => route.path === path && route.methods.includes(method));
  assert.equal(find('get', '/nfc/products')?.handlerCount, 1, 'catalogue is public');
  assert.equal(find('post', '/customer/nfc/orders')?.handlerCount, 4, 'checkout requires auth, customer role and handler');
  assert.equal(find('post', '/customer/nfc/orders/:id/payment')?.handlerCount, 4, 'payment proof requires rate limit, auth, customer role and handler');
  assert.equal(find('post', '/admin/nfc/leads')?.handlerCount, 2, 'CRM writes require admin middleware');
  assert.equal(find('get', '/admin/nfc/finance')?.handlerCount, 2, 'finance reads require admin middleware');
});
