import { expect, test } from '@playwright/test';
import * as emails from '../../../src/lib/server/email-templates';

// The emails are drawn here as a phone's or a computer's mail app would draw them. They must fit:
// a reader cannot scroll sideways in most mail apps, so what does not fit is lost.

const link = 'https://example.test/payment';
const address = '1234 North Meridian Street, Apt 317, Indianapolis';
/** Text nobody can break at a space, as a tenant's note or a Stripe id can be. */
const LONG_WORD = 'in_1Us273PTDKA3fitj4wOa4v8L'.repeat(3);
const payment = {
	address,
	amountCents: 123456789,
	method: 'other' as const,
	methodDescription: 'W'.repeat(60),
	receivedDate: '2026-11-04',
	parts: [{ label: 'Rent for November 2026', cents: 123456789 }],
	balanceCents: 90000,
	link
};
const autopay = {
	address,
	amountCents: 103000,
	method: 'Visa ending 4242',
	reason: LONG_WORD,
	link
};
const bank = { address, amountCents: 96452, startedDay: '2026-11-03', reason: LONG_WORD, link };
const rent = {
	what: 'Rent for November 2026',
	amountCents: 150000,
	dueDate: '2026-11-01',
	dueToday: false
};

const ALL: Record<string, emails.EmailContent> = {
	renderPasswordResetEmail: emails.renderPasswordResetEmail(
		`https://example.test/reset?mode=resetPassword&oobCode=${'x'.repeat(120)}`
	),
	renderWelcomeEmail: emails.renderWelcomeEmail(link, { address, startDate: '2026-11-01' }),
	renderLateFeeEmail: emails.renderLateFeeEmail({
		address,
		monthLabel: 'November 2026',
		feeCents: 7500,
		totalOwedCents: 157500,
		link
	}),
	renderDueReminderEmail: emails.renderDueReminderEmail({ address, items: [rent, rent], link }),
	renderAutopayNoticeEmail: emails.renderAutopayNoticeEmail({
		address,
		what: rent.what,
		amountCents: 154500,
		feeCents: 4500,
		dueDate: rent.dueDate,
		method: autopay.method,
		link
	}),
	renderAutopayFailedEmail: emails.renderAutopayFailedEmail(autopay),
	renderAutopayGaveUpEmail: emails.renderAutopayGaveUpEmail(autopay),
	renderManualPaymentReceipt: emails.renderManualPaymentReceipt({
		...payment,
		paidBy: 'Alexandria Rivera-Montgomery',
		waived: []
	}),
	renderManualPaymentVoided: emails.renderManualPaymentVoided({ ...payment, reason: LONG_WORD }),
	renderBankPaymentFailedEmail: emails.renderBankPaymentFailedEmail(bank),
	renderBankPaymentFailedAdminEmail: emails.renderBankPaymentFailedAdminEmail({
		...bank,
		tenant: 'Alexandria Rivera-Montgomery'
	}),
	renderMaintenanceRequestEmail: emails.renderMaintenanceRequestEmail({
		subject: 'W'.repeat(50),
		description: `The sink drips.\n${LONG_WORD}`,
		propertyAddress: address,
		tenant: 'Alexandria Rivera-Montgomery (alexandria.rivera-montgomery@example.test)',
		link
	}),
	renderMaintenanceClosedEmail: emails.renderMaintenanceClosedEmail({
		subject: 'W'.repeat(50),
		workDone: `Replaced the washer.\n${LONG_WORD}`,
		propertyAddress: address,
		link
	}),
	renderJobProblemsEmail: emails.renderJobProblemsEmail({
		date: '2026-11-07',
		problems: [LONG_WORD, 'lease b: no email address'],
		link
	})
};

test('every email the app sends is checked here', () => {
	const renderers = Object.keys(emails).filter((name) => name.startsWith('render'));
	expect(Object.keys(ALL).sort()).toEqual(renderers.sort());
});

for (const width of [320, 390]) {
	test(`emails fit a ${width}px wide phone`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		for (const [name, { html }] of Object.entries(ALL)) {
			await page.setContent(html);
			const contentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
			expect(contentWidth, name).toBeLessThanOrEqual(width);
		}
	});
}

test('emails are a centered 480px card on a computer', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 800 });
	for (const [name, { html }] of Object.entries(ALL)) {
		await page.setContent(html);
		const card = (await page.locator('table table').boundingBox())!;
		expect(card.width, name).toBe(480);
		expect(card.x, name).toBe((1200 - 480) / 2);
	}
});
