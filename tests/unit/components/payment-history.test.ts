import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { parseHtml } from '../../helpers/parseHtml';
import PaymentHistory from '$lib/Components/Payments/PaymentHistory.svelte';
import type { AdminPayment, TenantPayment } from '$lib/paymentTypes';

// payment-history: how one lease's payments are listed.

const cash: TenantPayment = {
	day: '2026-11-03',
	method: 'Cash',
	amountCents: 150000,
	feeCents: 0,
	parts: [{ label: 'Rent for November 2026', cents: 150000 }],
	paidBy: 'Alex Rivera',
	voided: null
};
const admin: AdminPayment = {
	...cash,
	method: 'Check #1042',
	voided: null,
	waived: ['Late fee for November 2026'],
	note: 'Dropped off',
	recorded: { day: '2026-11-04', by: 'Jordan Lee' },
	voidable: { id: 'm1', effect: '' }
};
const items = (payments: (TenantPayment | AdminPayment)[], props = {}) => {
	const doc = parseHtml(render(PaymentHistory, { props: { payments, ...props } }).body);
	return {
		doc,
		rows: [...doc.querySelectorAll('[data-payments] > li')].map((li) =>
			li.textContent!.replace(/\s+/g, ' ').trim()
		)
	};
};

describe('PaymentHistory', () => {
	it('shows part amounts only when a payment has more than one part', () => {
		const { rows } = items([
			cash,
			{
				...cash,
				feeCents: 4500,
				parts: [
					{ label: 'Security deposit', cents: 50000 },
					{ label: 'Rent for November 2026', cents: 100000 }
				]
			}
		]);
		expect(rows[0]).toBe('Cash Nov 3, 2026 Rent for November 2026 Paid by Alex Rivera $1,500.00');
		expect(rows[1]).toContain('Security deposit $500.00');
		expect(rows[1]).toContain('Rent for November 2026 $1,000.00');
		expect(rows[1]).toContain('+ $45.00 fee');
	});

	it('names a missing date, and a voided payment with its reason and struck amount', () => {
		const { rows, doc } = items([
			{ ...cash, voided: { day: '2026-11-05', reason: 'Wrong lease' } },
			{ ...cash, day: null, paidBy: null }
		]);
		expect(rows[0]).toContain('Cash Void Nov 3, 2026');
		expect(rows[0]).toContain('Voided on Nov 5, 2026: Wrong lease');
		expect(doc.querySelector('s')?.textContent).toBe('$1,500.00');
		expect(rows[1]).toContain('Date not recorded');
	});

	it('offers Void only to a caller that can void', () => {
		expect(items([admin]).doc.querySelector('button')).toBeNull();
		const { doc, rows } = items([admin, cash], { onVoid: () => undefined });
		expect([...doc.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
			'Void Check #1042 payment of $1,500.00'
		]);
		expect(rows[0]).toContain('Late fee for November 2026 waived');
		expect(rows[0]).toContain('Recorded by Jordan Lee on Nov 4, 2026');
	});

	it('says how many there are when some are left out', () => {
		const { doc, rows } = items(Array(14).fill(cash), { limit: 10 });
		expect(rows).toHaveLength(10);
		expect(doc.querySelector('button')?.textContent).toBe('Show all 14 payments');
		expect(items(Array(10).fill(cash), { limit: 10 }).doc.querySelector('button')).toBeNull();
	});
});
