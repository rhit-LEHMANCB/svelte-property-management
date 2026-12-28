import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as startPayment } from '../../src/routes/api/stripe/create-checkout-session/payment/+server';
import { POST as webhook } from '../../src/routes/api/stripe/webhook/+server';
import { POST as runJob } from '../../src/routes/api/jobs/daily/+server';
import { call } from '../helpers/callHandler';
import { VALID_STRIPE_SIGNATURE, services } from '../helpers/services';
import { db, seedLease, seedProperty, seedTenant } from '../helpers/seed';

// payment-history: online payments keep who paid, how, and which invoice they came from.

const NOW = new Date('2026-11-01T11:00:00Z');
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
	seedTenant('t1', { stripeID: 'cus_t1' });
	seedTenant('t2', { stripeID: 'cus_t2' });
	seedProperty('prop-1');
	seedLease('lease-1', { tenantIds: ['t1', 't2'], rent: 1000, startDate: '2026-11-01' });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

type Metadata = Record<string, string>;
const paid = (id: string, metadata: Metadata, customer = 'cus_t1') =>
	call(webhook, {
		rawBody: JSON.stringify({
			type: 'invoice.payment_succeeded',
			created: NOW.getTime() / 1000,
			data: {
				object: { id, created: NOW.getTime() / 1000, customer, metadata, lines: { data: [] } }
			}
		}),
		headers: { 'stripe-signature': VALID_STRIPE_SIGNATURE }
	});
const november = () =>
	(
		db.peek('leases/lease-1/payment_history/2026') as {
			November: { transactions: Record<string, unknown>[] };
		}
	).November.transactions;

const checkout = async (method: 'card' | 'bank', userID: string) => {
	const result = await call(startPayment, {
		userID,
		body: { amount: 500, leaseId: 'lease-1', method }
	});
	expect(result.status).toBe(200);
	return services.stripe.checkout.sessions.create.mock.calls.at(-1)![0].invoice_creation
		.invoice_data.metadata as Metadata;
};

describe('payment-history: who paid and how is kept for online payments', () => {
	it.each(['card', 'bank'] as const)('Checkout by %s', async (method) => {
		await paid('in_1', await checkout(method, 't2'), 'cus_t2');
		expect(november()).toEqual([
			expect.objectContaining({ amount: 500, invoiceId: 'in_1', payerUid: 't2', method })
		]);
	});

	it.each([
		['card', 'autopay-card'],
		['us_bank_account', 'autopay-bank']
	])('autopay by %s', async (type, method) => {
		db.seed('leases/lease-1/autopay/t2', {
			paymentMethodId: 'pm_1',
			type,
			brand: 'visa',
			last4: '4242',
			amountCents: null,
			enrolledAt: '2026-10-01T00:00:00.000Z'
		});
		await call(runJob, {
			method: 'POST',
			headers: { authorization: 'Bearer jobs-secret-fixture' },
			body: {}
		});
		const [invoice] = services.stripe.invoices.create.mock.calls[0];
		await paid('in_auto', invoice.metadata, 'cus_t2');
		expect(november()).toEqual([
			expect.objectContaining({ invoiceId: 'in_auto', payerUid: 't2', method })
		]);
	});

	const old = { leaseID: 'lease-1', propertyID: 'prop-1', rentCents: '50000' };

	it('an invoice from before names were kept is matched by its Stripe customer', async () => {
		await paid('in_old', old);
		expect(november()[0]).toMatchObject({ invoiceId: 'in_old', payerUid: 't1' });
		expect(november()[0]).not.toHaveProperty('method');
	});

	it('an old bank invoice is matched by its bank payment record', async () => {
		db.seed('leases/lease-1/bank_payments/bank00000001', {
			uid: 't2',
			amountCents: 50000,
			feeCents: 500,
			state: 'pending',
			createdAt: NOW.toISOString(),
			startedDay: '2026-11-01'
		});
		await paid(
			'in_bank',
			{ ...old, paymentMethod: 'bank', bankPaymentId: 'bank00000001' },
			'cus_unknown'
		);
		expect(november()[0]).toMatchObject({ payerUid: 't2', method: 'bank' });
	});

	it('an unknown customer still gets the payment recorded, without a payer', async () => {
		expect((await paid('in_x', old, 'cus_unknown')).status).toBe(200);
		expect(november()[0]).toMatchObject({ amount: 500, invoiceId: 'in_x' });
		expect(november()[0]).not.toHaveProperty('payerUid');
	});

	it('a failed payer lookup still gets the payment recorded, without a payer', async () => {
		const real = db.collection.bind(db);
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const spy = vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
			if (name === 'users') throw new Error('Firestore is down');
			return real(name);
		}) as typeof db.collection);
		try {
			expect((await paid('in_y', old)).status).toBe(200);
		} finally {
			spy.mockRestore();
			log.mockRestore();
		}
		expect(november()[0]).toMatchObject({ amount: 500, invoiceId: 'in_y' });
		expect(november()[0]).not.toHaveProperty('payerUid');
	});

	it('two payments alike in amount and time are both kept', async () => {
		await paid('in_1', old);
		await paid('in_2', old);
		expect(november().map((t) => t.invoiceId)).toEqual(['in_1', 'in_2']);
	});
});
