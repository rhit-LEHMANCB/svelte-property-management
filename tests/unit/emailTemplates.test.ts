import { describe, expect, it } from 'vitest';
import {
	renderAutopayFailedEmail,
	renderAutopayGaveUpEmail,
	renderAutopayNoticeEmail,
	renderBankPaymentFailedAdminEmail,
	renderBankPaymentFailedEmail,
	renderDueReminderEmail,
	renderJobProblemsEmail,
	renderLateFeeEmail,
	renderManualPaymentReceipt,
	renderManualPaymentVoided,
	renderPasswordResetEmail,
	renderWelcomeEmail,
	renderMaintenanceClosedEmail,
	renderMaintenanceRequestEmail
} from '$lib/server/email-templates';

const LINK = 'https://example.test/reset?mode=resetPassword&oobCode=a"b';

describe('authentication: email templates', () => {
	it('Scenario: reset and welcome emails differ in subject and body', () => {
		const reset = renderPasswordResetEmail(LINK);
		const welcome = renderWelcomeEmail(LINK);

		expect(reset.subject).not.toBe(welcome.subject);
		expect(reset.text).not.toBe(welcome.text);
		expect(reset.html).not.toBe(welcome.html);
	});

	it('Scenario: the plain-text body carries the link verbatim', () => {
		expect(renderPasswordResetEmail(LINK).text).toContain(LINK);
		expect(renderWelcomeEmail(LINK).text).toContain(LINK);
	});

	it('Scenario: the HTML body carries the link with attribute-unsafe characters escaped', () => {
		for (const { html } of [renderPasswordResetEmail(LINK), renderWelcomeEmail(LINK)]) {
			expect(html).toContain(
				'href="https://example.test/reset?mode=resetPassword&amp;oobCode=a&quot;b"'
			);
			expect(html).not.toContain('a"b');
		}
	});
});

// How the emails look is tested in a browser (tests/e2e/specs/email-layout.spec.ts). These parts do
// nothing there, so only this notices when they go missing.
describe('email layout: parts a desktop browser ignores', () => {
	const { html } = renderPasswordResetEmail(LINK);

	it('Outlook, which ignores max-width, gets a 480px table around the card', () => {
		const card = html.indexOf('max-width:480px');
		const opening = html.indexOf(
			'<!--[if mso]><table role="presentation" width="480" cellspacing="0" cellpadding="0"><tr><td><![endif]-->'
		);
		const closing = html.indexOf('</table>\n\t\t\t\t\t<!--[if mso]></td></tr></table><![endif]-->');
		expect(opening).toBeGreaterThan(-1);
		expect(card).toBeGreaterThan(opening);
		expect(closing).toBeGreaterThan(card);
	});

	it('phones draw it at their own width, with the padding on the cell', () => {
		expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
		expect(html).toMatch(/<td align="left" style="padding:32px;/);
	});
});

describe('leases: New tenant accounts from a lease (welcome email)', () => {
	const lease = { address: '12 Elm St, Terre Haute', startDate: '2026-11-01' };

	it('Scenario: New email: the welcome email names the address and start date', () => {
		const { text, html, subject } = renderWelcomeEmail(LINK, lease);
		expect(subject).toBe('Welcome to Lehman Family LLC');
		expect(text).toContain('Your lease at 12 Elm St, Terre Haute starts on November 1, 2026.');
		expect(html).toContain('Your lease at 12 Elm St, Terre Haute starts on November 1, 2026.');
		expect(text).toContain(LINK);
	});

	it('names the company as Lehman Family LLC and no other name', () => {
		const { text, html } = renderWelcomeEmail(LINK, lease);
		for (const body of [text, html]) {
			expect(body).toContain('Lehman Family LLC');
			expect(body).not.toMatch(/Lehman (Family )?Realty/);
		}
	});

	it('escapes the address in the HTML body', () => {
		const { html } = renderWelcomeEmail(LINK, { ...lease, address: '<b>5 Oak</b> & Co' });
		expect(html).toContain('&lt;b&gt;5 Oak&lt;/b&gt; &amp; Co');
		expect(html).not.toContain('<b>5 Oak</b>');
	});

	it('without a lease the welcome email has no lease sentence', () => {
		expect(renderWelcomeEmail(LINK).text).not.toContain('Your lease');
	});
});

describe('billing-jobs: email templates', () => {
	it('late-fee notice names the month, fee, address and balance, and links to /payment', () => {
		const email = renderLateFeeEmail({
			address: '1 Main St, Terre Haute',
			monthLabel: 'November 2026',
			feeCents: 7500,
			totalOwedCents: 57500,
			link: 'https://example.test/payment'
		});
		expect(email.subject).toBe('Late fee added for November 2026');
		for (const part of [email.text, email.html]) {
			expect(part).toContain('$75.00');
			expect(part).toContain('$575.00');
			expect(part).toContain('1 Main St, Terre Haute');
			expect(part).toContain('https://example.test/payment');
			expect(part).toContain('Lehman Family LLC');
		}
	});

	const rent = {
		what: 'Rent for November 2026',
		amountCents: 150000,
		dueDate: '2026-11-01',
		dueToday: false
	};
	const reminder = (items: Parameters<typeof renderDueReminderEmail>[0]['items']) =>
		renderDueReminderEmail({ address: '1 Main St', items, link: 'https://example.test/payment' });

	it('a single reminder says "on <date>" seven days ahead and "today" on the due date', () => {
		const ahead = reminder([rent]);
		expect(ahead.subject).toBe('Rent for November 2026 is due on November 1, 2026');
		expect(ahead.html).not.toContain('<ul');
		const today = reminder([{ ...rent, dueToday: true }]);
		expect(today.subject).toBe('Rent for November 2026 is due today');
		expect(today.text).toContain('$1,500.00 is still to be paid');
	});

	it('several reminders are one email listing each amount and the total', () => {
		const deposit = {
			what: 'Security deposit',
			amountCents: 100000,
			dueDate: '2026-11-15',
			dueToday: false
		};
		const prorated = { ...rent, amountCents: 80000, dueDate: '2026-11-15' };
		const email = reminder([deposit, prorated]);
		expect(email.subject).toBe('Payments due on November 15, 2026');
		expect(email.text).toContain('$1,800.00 is still to be paid in total');
		expect(email.text).toContain('- Security deposit: $1,000.00, due on November 15, 2026');
		expect(email.text).toContain('- Rent for November 2026: $800.00, due on November 15, 2026');
		expect(email.html).toContain(
			'<li>Rent for November 2026: $800.00, due on November 15, 2026</li>'
		);
		expect(email.html).toContain('Lehman Family LLC');
	});

	it('the subject names the earliest due date, and the list is in due-date order', () => {
		// A lease starting Oct 25: October is due today, November in 7 days.
		const october = {
			what: 'Rent for October 2026',
			amountCents: 34000,
			dueDate: '2026-10-25',
			dueToday: true
		};
		const email = reminder([rent, october]);
		expect(email.subject).toBe('Payments due today');
		expect(email.text.indexOf('Rent for October 2026')).toBeLessThan(
			email.text.indexOf('Rent for November 2026')
		);
		expect(email.text).toContain('Rent for October 2026: $340.00, due today');
	});

	it('escapes the address and the listed items in the HTML', () => {
		const email = renderDueReminderEmail({
			address: '<b>1 Main</b>',
			items: [rent, { ...rent, what: '<i>x</i>' }],
			link: 'https://example.test/payment'
		});
		expect(email.html).not.toContain('<b>1 Main</b>');
		expect(email.html).toContain('&lt;b&gt;1 Main&lt;/b&gt;');
		expect(email.html).toContain('&lt;i&gt;x&lt;/i&gt;');
	});
});

describe('autopay: email templates', () => {
	const failure = {
		address: '1 Main St <b>',
		amountCents: 100000,
		method: 'Visa ending 4242',
		reason: 'Your card was declined.',
		link: 'https://example.test/payment'
	};

	it('the 7-day notice names the amount, date, method and fee, signed Lehman Family LLC', () => {
		const email = renderAutopayNoticeEmail({
			address: '1 Main St',
			what: 'Rent for November 2026',
			amountCents: 103000,
			feeCents: 3000,
			dueDate: '2026-11-01',
			method: 'Visa ending 4242',
			link: 'https://example.test/payment'
		});
		expect(email.subject).toBe('Autopay will charge $1,030.00 on November 1, 2026');
		expect(email.text).toContain('Visa ending 4242, including a $30.00 card transaction fee');
		expect(email.text).toContain('Lehman Family LLC');
		const bank = renderAutopayNoticeEmail({
			address: '1 Main St',
			what: 'Security deposit',
			amountCents: 50000,
			feeCents: 0,
			dueDate: '2026-11-01',
			method: 'Bank account ending 6789',
			link: 'https://example.test/payment'
		});
		expect(bank.text).not.toContain('transaction fee');
	});

	it('failure and give-up emails say what happens next, with the HTML escaped', () => {
		const failed = renderAutopayFailedEmail(failure);
		expect(failed.subject).toBe('Your autopay payment did not go through');
		expect(failed.text).toContain('We will try again tomorrow');
		expect(failed.html).toContain('1 Main St &lt;b&gt;');
		expect(failed.html).not.toContain('<b>');

		const gaveUp = renderAutopayGaveUpEmail(failure);
		expect(gaveUp.subject).toBe('Autopay stopped for this payment');
		expect(gaveUp.text).toContain('please pay on the payment page');
		expect(gaveUp.text).toContain('will not try this payment again before your next due date');
		expect(gaveUp.text).toContain('Autopay stays on for your next due date');
		expect(gaveUp.html).not.toContain('<b>');
	});
});

describe('pending-bank-payments: failure emails', () => {
	const failure = {
		address: '1 Main <St>',
		amountCents: 96452,
		startedDay: '2026-11-03',
		reason: 'Insufficient funds',
		link: 'https://app.test/payment'
	};

	it('the tenant email names the amount, start day and reason, says it is still owed, and links to /payment', () => {
		const email = renderBankPaymentFailedEmail(failure);
		expect(email.subject).toBe('Your bank payment did not go through');
		for (const part of [
			'$964.52',
			'November 3, 2026',
			'Insufficient funds',
			'still owed',
			'no transaction fee',
			'https://app.test/payment',
			'Lehman Family LLC'
		]) {
			expect(email.text).toContain(part);
		}
		expect(email.html).toContain('1 Main &lt;St&gt;');
		expect(email.html).not.toContain('<St>');
	});

	it('the admin email names the tenant and links to the lease', () => {
		const email = renderBankPaymentFailedAdminEmail({
			...failure,
			tenant: 'Tom Tenant',
			link: 'https://app.test/admin/properties/p/leases/l'
		});
		expect(email.subject).toBe('Bank payment failed: 1 Main <St>');
		expect(email.text).toContain('Tom Tenant');
		expect(email.text).toContain('$964.52');
		expect(email.text).toContain('https://app.test/admin/properties/p/leases/l');
		expect(email.text).toContain('Lehman Family LLC');
	});
});

describe('manual-payments: emails', () => {
	const notice = {
		address: '12 <b>Elm</b> St',
		amountCents: 60000,
		method: 'other' as const,
		methodDescription: 'Money <order>',
		receivedDate: '2026-11-04',
		parts: [{ label: 'Rent for November 2026', cents: 60000 }],
		balanceCents: 90000,
		link: 'https://example.test/payment'
	};

	it('typed text is escaped in HTML and kept as typed in plain text', () => {
		const receipt = renderManualPaymentReceipt({ ...notice, paidBy: '<i>Al</i>', waived: [] });
		const voided = renderManualPaymentVoided({ ...notice, reason: '<script>x</script>' });
		expect(receipt.text).toContain(
			'We received a payment of $600.00 (Money <order>) for your lease at 12 <b>Elm</b> St. Your balance is now $900.00.'
		);
		expect(voided.text).toContain('Reason: <script>x</script>');
		expect(receipt.html).toContain('&lt;i&gt;Al&lt;/i&gt;');
		expect(voided.html).toContain('&lt;script&gt;x&lt;/script&gt;');
		for (const { html, text } of [receipt, voided]) {
			for (const typed of ['<b>Elm', '<order>', '<i>Al', '<script>']) {
				expect(html.toLowerCase()).not.toContain(typed.toLowerCase());
			}
			expect(html).toContain('12 &lt;b&gt;Elm&lt;/b&gt; St');
			expect(text).toContain('Lehman Family LLC');
			expect(html).toContain('Lehman Family LLC');
			expect(text).toContain('View payments: https://example.test/payment');
		}
	});

	it('leaves out the payer when nobody was named', () => {
		expect(renderManualPaymentReceipt({ ...notice, paidBy: null, waived: [] }).text).not.toContain(
			'Paid by'
		);
	});
});

describe('billing-jobs: Problems reach the admins (email)', () => {
	it('lists every problem in both bodies, with the HTML escaped', () => {
		const email = renderJobProblemsEmail({
			date: '2026-11-07',
			problems: ['lease a: <b>down</b>', 'lease b: no email address'],
			link: 'https://app.test/admin'
		});
		expect(email.subject).toBe('Daily billing job: 2 problems need attention');
		expect(email.text).toContain('November 7, 2026');
		expect(email.text).toContain('- lease a: <b>down</b>\n- lease b: no email address');
		expect(email.html).toContain('<li>lease a: &lt;b&gt;down&lt;/b&gt;</li>');
		expect(email.text).toContain('Lehman Family LLC');
		expect(renderJobProblemsEmail({ date: '2026-11-07', problems: ['x'], link: '' }).subject).toBe(
			'Daily billing job: 1 problem needs attention'
		);
	});
});

describe('maintenance request emails', () => {
	const link = 'https://example.test/maintenance';
	const typed = 'It <b>drips</b>.\r\nAll "night" & day.';
	const shown = 'It &lt;b&gt;drips&lt;/b&gt;.<br>All &quot;night&quot; &amp; day.';

	it('Scenario: Typed text is escaped, keeps its line breaks, and cannot break the subject line', () => {
		const created = renderMaintenanceRequestEmail({
			subject: 'Sink\r\nBcc: x <i>',
			description: typed,
			propertyAddress: '1 Main St',
			tenant: 'Tom <Tenant>',
			link
		});
		const closed = renderMaintenanceClosedEmail({
			subject: 'Sink\r\nBcc: x <i>',
			workDone: typed,
			propertyAddress: '1 Main St',
			link
		});
		expect(created.subject).toBe('New maintenance request: Sink Bcc: x <i>');
		expect(closed.subject).toBe('Maintenance request closed: Sink Bcc: x <i>');
		expect(created.html).toContain('Tom &lt;Tenant&gt;');
		for (const { html, text } of [created, closed]) {
			expect(html).toContain(shown);
			expect(html).not.toMatch(/<b>|<i>/);
			expect(text).toContain(typed);
			expect(text).toContain('Lehman Family LLC');
		}
	});
});
