import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { subscriptionPlans } from './subscription-plans.ts';

const source = ts.transpileModule(
  readFileSync(new URL('../services/subscription.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function setup({ offeringsError, active = false } = {}) {
  const auth = { currentUser: { uid: 'one' } };
  const exports = {};
  const requests = [];
  const product = {
    identifier: '$rc_monthly',
    product: { identifier: 'anything_pro:monthly', subscriptionPeriod: 'P1M', priceString: '₹99' },
  };

  runInNewContext(source, {
    exports,
    AbortController,
    require(name) {
      if (name === './auth') return { auth };
      if (name === './ai')
        return {
          getAiAccess: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
        };
      if (name === './billing')
        return {
          billingClient: async () => ({
            getOfferings: async () => {
              if (offeringsError) throw offeringsError;

              return { current: { availablePackages: [product] } };
            },
            getCustomerInfo: async () => ({ entitlements: { active: {} } }),
          }),
        };
      if (name === '../utils/billing-config') return { hasPro: () => active };
      if (name === '../utils/subscription-plans') return { subscriptionPlans };
      throw new Error(name);
    },
  });

  return { ...exports, auth, requests, product };
}

test('store plans are available while AI usage is pending or unavailable', async () => {
  const cache = setup();
  const startup = cache.loadSubscription('one');

  assert.equal(cache.loadSubscription('one'), startup);
  assert.equal(cache.requests.length, 1);
  assert.equal((await startup.billing).offerings.current.availablePackages[0], cache.product);
  cache.requests[0].resolve({ paid: false, remaining: 3 });
  await startup.settled;
  assert.equal(cache.subscriptionSnapshot('one').plans[0], cache.product);
  assert.equal(cache.subscriptionSnapshot('one').access.remaining, 3);

  const refreshed = cache.loadSubscription('one');

  assert.equal(cache.subscriptionSnapshot('one').plans[0], cache.product);
  cache.requests[1].reject(new Error('Offline'));

  const [usage] = await refreshed.settled;

  assert.equal(usage.status, 'rejected');
  assert.equal(cache.subscriptionSnapshot('one').access.remaining, 3);
});

test('an offerings failure preserves the store customer and last loaded plans', async () => {
  const offeringsError = new Error('Store products unavailable');
  const cache = setup({ offeringsError, active: true });
  cache.rememberSubscription('one', { access: null, customer: null, plans: [cache.product] });
  const request = cache.loadSubscription('one');
  const result = await request.billing;

  assert.equal(result.offerings, null);
  assert.equal(result.offeringsError, offeringsError);
  assert.equal(result.active, true);
  cache.requests[0].resolve({ paid: true, remaining: 100 });
  await request.settled;
  assert.equal(cache.subscriptionSnapshot('one').customer, result.customer);
  assert.equal(cache.subscriptionSnapshot('one').plans[0], cache.product);
});

test('late responses from another account cannot replace the signed-in account snapshot', async () => {
  const cache = setup();
  const first = cache.loadSubscription('one');

  cache.auth.currentUser = { uid: 'two' };

  const second = cache.loadSubscription('two');

  cache.requests[1].resolve({ paid: false, remaining: 2 });
  await second.settled;
  cache.requests[0].resolve({ paid: true, remaining: 100 });
  await first.settled;
  assert.equal(cache.subscriptionSnapshot('two').access.remaining, 2);
  assert.equal(cache.subscriptionSnapshot('one'), undefined);
  cache.auth.currentUser = null;
  assert.equal(cache.subscriptionSnapshot('two'), undefined);
});

test('purchase and restore state can update the snapshot without fetching again', async () => {
  const cache = setup();
  const request = cache.loadSubscription('one');

  cache.requests[0].resolve({ paid: false, remaining: 3 });
  await request.settled;
  cache.rememberSubscription('one', {
    ...cache.subscriptionSnapshot('one'),
    access: { paid: true, remaining: 100 },
  });
  assert.equal(cache.subscriptionSnapshot('one').access.paid, true);
  assert.equal(cache.requests.length, 1);
});

test('a background response cannot overwrite a newer purchase snapshot', async () => {
  const cache = setup();
  const request = cache.loadSubscription('one');

  cache.rememberSubscription('one', {
    access: { paid: true, remaining: 100 },
    customer: null,
    plans: [cache.product],
  });
  cache.requests[0].resolve({ paid: false, remaining: 3 });
  await request.settled;
  assert.equal(cache.subscriptionSnapshot('one').access.paid, true);
});
