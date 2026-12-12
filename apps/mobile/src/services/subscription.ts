import type { CustomerInfo, PurchasesPackage } from 'react-native-purchases';
import { auth } from './auth';
import { getAiAccess, type AiAccess } from './ai';
import { billingClient } from './billing';
import { hasPro } from '../utils/billing-config';
import { subscriptionPlans } from '../utils/subscription-plans';

type Snapshot = {
  access: AiAccess | null;
  customer: CustomerInfo | null;
  plans: PurchasesPackage[];
};

let snapshot: { uid: string; value: Snapshot } | undefined;
let pending: { uid: string; request: ReturnType<typeof fetchSubscription> } | undefined;

export function subscriptionSnapshot(uid?: string) {
  return uid && auth?.currentUser?.uid === uid && snapshot?.uid === uid
    ? snapshot.value
    : undefined;
}

export function rememberSubscription(uid: string, value: Snapshot) {
  if (auth?.currentUser?.uid === uid) snapshot = { uid, value };
}

function fetchSubscription(uid: string, pendingUsage?: Promise<AiAccess>) {
  const initial = snapshot;
  const usage = pendingUsage ?? getAiAccess(new AbortController().signal);
  const billing = billingClient().then(async (client) => {
    const [offers, customer] = await Promise.all([
      client.getOfferings().then(
        (offerings) => ({ offerings, offeringsError: null }),
        (offeringsError: unknown) => ({ offerings: null, offeringsError }),
      ),
      client.getCustomerInfo(),
    ]);

    return { ...offers, customer, active: hasPro(customer) };
  });
  const settled = Promise.allSettled([usage, billing]).then((results) => {
    const [usageResult, billingResult] = results;
    const previous = subscriptionSnapshot(uid);

    if (snapshot === initial)
      rememberSubscription(uid, {
        access: usageResult.status === 'fulfilled' ? usageResult.value : (previous?.access ?? null),
        customer:
          billingResult.status === 'fulfilled'
            ? billingResult.value.customer
            : (previous?.customer ?? null),
        plans:
          billingResult.status === 'fulfilled' && billingResult.value.offerings
            ? subscriptionPlans(billingResult.value.offerings.current?.availablePackages || []).map(
                (plan) => plan.storePackage,
              )
            : (previous?.plans ?? []),
      });

    return results;
  });

  return { usage, billing, settled };
}

export function loadSubscription(uid: string, retryBilling = false) {
  const current = pending?.uid === uid ? pending.request : undefined;
  if (current && !retryBilling) return current;

  const entry = { uid, request: fetchSubscription(uid, current?.usage) };

  pending = entry;
  void entry.request.settled.finally(() => {
    if (pending === entry) pending = undefined;
  });

  return entry.request;
}
