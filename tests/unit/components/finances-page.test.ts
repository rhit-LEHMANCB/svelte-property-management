import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { parseHtml } from '../../helpers/parseHtml';
import { buildFinanceReport, type FinanceInput, type FinanceLease } from '$lib/server/finances';
import Finances from '../../../src/routes/(authenticated)/admin/finances/+page.svelte';
import AdminHome from '../../../src/routes/(authenticated)/admin/+page.svelte';
import Navigation from '$lib/Components/Navigation/Navigation.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/admin/finances') } }));

// finance-report: what the finances page renders for given figures.

const NOW = new Date('2026-12-30T16:00:00Z');
const date = new Date('2026-12-02T16:00:00Z');

const paid = (invoice: object = {}): FinanceLease => ({
	id: 'l1',
	lease: {
		propertyId: 'p1',
		tenantIds: ['t1', 't2'],
		rent: 1000,
		startDate: '2026-12-01',
		endDate: null,
		document: null
	},
	records: {
		histories: {
			'2026': { December: { transactions: [{ amount: 600, date, fee: 30, invoiceId: 'in_1' }] } }
		},
		lateFees: {},
		deposit: undefined
	},
	invoices: { in_1: { recordedAt: date, ...invoice } },
	bankPayments: []
});

function show(input: Partial<FinanceInput> = {}) {
	const report = buildFinanceReport({
		leases: [paid({ stripeFeeCents: 3017 })],
		properties: [
			{ id: 'p1', name: 'Maple Court', rentCents: 100000 },
			{ id: 'p2', name: 'Birch Street', rentCents: 110000 }
		],
		snapshots: { '2026-11': { mrrCents: 95000 } },
		nameOf: (uid) => ({ t1: 'Riley Chen', t2: 'Casey Park' })[uid],
		now: NOW,
		...input
	});
	return parseHtml(render(Finances, { props: { data: { report } } as never }).body);
}
type Doc = ReturnType<typeof parseHtml>;
const text = (el: { textContent: string | null } | null | undefined) =>
	(el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const card = (doc: Doc, name: string) => doc.querySelector(`section[aria-label="${name}"]`)!;

describe('finances page', () => {
	it('shows the tiles as of today, with MRR labeled as before fees', () => {
		const doc = show();
		expect(text(doc.querySelector('[data-page-header]'))).toContain(
			'as of today, December 30, 2026'
		);
		expect(text(card(doc, 'MRR'))).toBe(
			'MRR $1,000.00 Rent charged, before feesUp $50.00 since November'
		);
		expect(text(card(doc, 'Owed now'))).toContain('$1,400.00 $400.00 overdue');
		expect(text(card(doc, 'Occupied'))).toContain('1 of 2 $1,100.00 a month in vacant listed rent');
		expect(text(card(doc, 'Deposits held'))).toContain('$0.00 On 0 leases');
	});

	it('Scenario: Without the chart: a table gives every category, gross, Stripe fees and net', () => {
		const collected = card(show(), 'Collected by month');
		const rows = [...collected.querySelectorAll('tbody tr')];
		expect(rows).toHaveLength(12);
		const total = '$600.00 $0.00 $0.00 $30.00 $630.00 -$30.17 $599.83';
		expect(text(rows[0]).replace(/(\d)([-$])/g, '$1 $2')).toBe(`Dec 2026 ${total}`);
		expect(text(collected.querySelector('tfoot')).replace(/(\d)([-$])/g, '$1 $2')).toBe(
			`Total${total}`
		);
	});

	it('names the series in a legend and puts every value in a button, one of them in the tab order', () => {
		const collected = card(show(), 'Collected by month');
		expect([...collected.querySelectorAll('[data-legend] li')].map((li) => text(li))).toEqual([
			'Rent',
			'Other income'
		]);
		const [rent, other] = collected.querySelectorAll('[data-legend] li');
		expect(rent.querySelector('[fill^="url("]')).toBeNull();
		expect(other.querySelector('[fill^="url("]')).not.toBeNull();
		const buttons = [...collected.querySelectorAll('[role="group"] button')];
		expect(buttons.at(-1)?.getAttribute('aria-label')).toBe(
			'December 2026: Rent $600.00, Other income $30.00, Gross $630.00'
		);
		expect(buttons.filter((b) => b.getAttribute('tabindex') === '0')).toHaveLength(1);
		const mrr = card(show(), 'MRR by month');
		expect(mrr.querySelector('[data-legend]')).toBeNull();
		expect(mrr.querySelector('[role="group"] button')?.getAttribute('aria-label')).toBe(
			'January 2026: not recorded'
		);
		expect(text(mrr)).toContain('History starts in November 2026');
	});

	it('Scenario: All known: no notice about fees', () => {
		const doc = show();
		expect(doc.querySelector('[data-notice]')).toBeNull();
		expect(text(card(doc, 'Properties'))).not.toContain('does not include');
	});

	it('unknown fees: a notice, "Not known yet" for the month, and a note under Properties', () => {
		const doc = show({ leases: [paid()] });
		expect(text(doc.querySelector('[data-notice="info"]'))).toContain(
			"Net does not include Stripe's fee for 1 payment yet"
		);
		expect(text(card(doc, 'Collected by month').querySelector('tbody tr'))).toContain(
			'Not known yet'
		);
		expect(text(card(doc, 'Properties'))).toContain(
			"Net does not include Stripe's fee for 1 payment."
		);
	});

	it('lists who owes with a link to the payments, and each property', () => {
		const doc = show();
		const owing = card(doc, 'Outstanding').querySelector('tbody tr')!;
		expect(text(owing)).toContain('Riley Chen and Casey Park');
		expect(text(owing)).toContain('29 days overdue');
		expect(owing.querySelector('a')?.getAttribute('href')).toBe(
			'/admin/properties/p1/leases/l1/payments'
		);
		const rows = [...card(doc, 'Properties').querySelectorAll('tbody tr')].map((row) => text(row));
		expect(rows[0]).toContain('Vacant');
		expect(rows[1]).toMatch(
			/Maple Court.*Occupied.*\$1,000\.00.*\$630\.00.*\$599\.83.*\$1,400\.00/
		);
	});

	it('offers the ranges as links and the CSV of the one shown', () => {
		const doc = show({ range: '2026' });
		const links = [...doc.querySelectorAll('nav[aria-label="Range"] a')];
		expect(links.map((a) => a.getAttribute('href'))).toEqual([
			'/admin/finances?range=12m',
			'/admin/finances?range=2026'
		]);
		expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
		expect(doc.querySelector('a[href="/admin/finances/export?range=2026"]')).not.toBeNull();
	});

	it('an unreadable lease: a warning, and no CSV link', () => {
		const doc = show({ unreadableLeases: 1 });
		expect(text(doc.querySelector('[data-notice="warning"]'))).toContain(
			'1 lease could not be read and is missing'
		);
		expect(doc.querySelector('a[href*="export"]')).toBeNull();
	});

	it('Scenario: Never available: the notice does not promise a fee that will not come', () => {
		const doc = show({ leases: [paid({ stripeFeeUnavailable: true })] });
		const notice = text(doc.querySelector('[data-notice="info"]'));
		expect(notice).toContain("Stripe's fee for 1 payment is not available");
		expect(notice).not.toContain('yet');
		expect(text(card(doc, 'Collected by month').querySelector('tbody tr'))).toContain(
			'Not available'
		);
	});

	it('Scenario: Before the first snapshot: says when history starts, and shows no change', () => {
		const doc = show({ snapshots: {} });
		expect(text(card(doc, 'MRR by month'))).toContain(
			"History starts with the first month saved, after the next daily run; until then only today's MRR is shown."
		);
		expect(text(card(doc, 'MRR'))).not.toContain('since');
	});

	it('Scenario: Some known in a month: the month says how many are missing', () => {
		const some = show({
			leases: [paid({ stripeFeeCents: 3017 }), { ...paid(), id: 'l2' }]
		});
		const missing = (doc: Doc) => text(card(doc, 'Collected by month').querySelector('tbody tr'));
		expect(missing(some)).toContain('-$30.17 1 fee missing');
		expect(missing(show())).not.toContain('missing');
		expect(missing(show({ leases: [paid()] }))).not.toContain('missing');
	});

	it('says that what Stripe bills separately is not included', () => {
		expect(text(card(show(), 'Collected by month'))).toContain(
			'anything it bills separately, such as invoicing fees, is not included'
		);
	});

	it('an MRR recorded as $0.00 is shown as recorded', () => {
		const doc = show({ leases: [], snapshots: { '2026-10': { mrrCents: 0 } } });
		expect(
			card(doc, 'MRR by month').querySelector('[aria-label="October 2026: MRR $0.00"]')
		).not.toBeNull();
	});

	it('Scenario: Empty app', () => {
		const doc = show({ leases: [], properties: [], snapshots: {} });
		expect(text(card(doc, 'MRR'))).toContain('$0.00');
		expect(text(card(doc, 'Collected by month'))).toContain('No money was collected');
		expect(text(card(doc, 'MRR by month'))).toContain('There is no MRR to show yet.');
		expect(text(card(doc, 'Outstanding'))).toContain('Nothing is owed.');
		expect(text(card(doc, 'Properties'))).toContain('No properties yet');
		expect(doc.querySelector('svg[viewBox$=" 220"]')).toBeNull();
	});
});

describe('Finances for admins only', () => {
	const labels = (isAdmin: boolean) =>
		[...parseHtml(render(Navigation, { props: { isAdmin } }).body).querySelectorAll('a')].map((a) =>
			text(a)
		);

	it('Scenario: Navigation per role', () => {
		expect(labels(true)).toEqual([
			'Home',
			'Profile',
			'Maintenance',
			'Properties',
			'Users',
			'Finances'
		]);
		expect(labels(false)).not.toContain('Finances');
	});

	it('Scenario: Card on admin home', () => {
		const attention = { openRequests: 0, depositsToSettle: 0, failedAutopay: 0 };
		const doc = parseHtml(render(AdminHome, { props: { data: { attention } } as never }).body);
		expect(text(doc.querySelector('a[href="/admin/finances"]'))).toContain('Finances');
	});
});
