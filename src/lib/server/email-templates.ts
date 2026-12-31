import { formatCents, shortDay } from '../paymentTypes';

export type EmailContent = { subject: string; html: string; text: string };

const escapeHtml = (value: string) =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');

/**
 * One white card, 480px wide and narrower on a phone. Outlook on Windows ignores `max-width`, so it
 * gets a fixed-width table around the card, in comments that only it reads. The padding is on the
 * cell, where every mail app counts it inside the width.
 */
const layout = (
	heading: string,
	intro: string,
	buttonLabel: string,
	link: string,
	lines: string[] = [],
	/** Text a person typed, shown under its label with its line breaks. */
	quote?: { label: string; text: string }
) => {
	const href = escapeHtml(link);
	const list = lines.length
		? `<ul style="margin:0 0 24px;padding-left:20px;font-size:16px;line-height:1.5;">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
								`
		: '';
	const quoted = quote
		? `<p style="margin:0 0 8px;font-size:13px;color:#52525b;">${escapeHtml(quote.label)}</p>
								<p style="margin:0 0 24px;padding-left:12px;border-left:3px solid #d4d4d8;font-size:16px;line-height:1.5;">${escapeHtml(quote.text).replace(/\r?\n/g, '<br>')}</p>
								`
		: '';
	return `<!doctype html>
<html>
	<head>
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
	</head>
	<body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
		<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
			<tr>
				<td align="center">
					<!--[if mso]><table role="presentation" width="480" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
					<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:8px;">
						<tr>
							<td align="left" style="padding:32px;word-break:break-word;">
								<h1 style="margin:0 0 16px;font-size:22px;">${escapeHtml(heading)}</h1>
								<p style="margin:0 0 24px;font-size:16px;line-height:1.5;">${escapeHtml(intro)}</p>
								${quoted}${list}<p style="margin:0 0 24px;"><a href="${href}" style="display:inline-block;padding:12px 24px;background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:6px;font-size:16px;">${escapeHtml(buttonLabel)}</a></p>
								<p style="margin:0 0 8px;font-size:13px;color:#52525b;">If the button does not work, copy this link into your browser:</p>
								<p style="margin:0 0 24px;font-size:13px;word-break:break-all;"><a href="${href}">${href}</a></p>
								<p style="margin:0;font-size:13px;color:#52525b;">Lehman Family LLC</p>
							</td>
						</tr>
					</table>
					<!--[if mso]></td></tr></table><![endif]-->
				</td>
			</tr>
		</table>
	</body>
</html>`;
};

export const renderPasswordResetEmail = (link: string): EmailContent => ({
	subject: 'Reset your password',
	html: layout(
		'Reset your password',
		'We received a request to reset your Lehman Family LLC password. Use the button below to choose a new one. If you did not ask for this, you can ignore this email.',
		'Reset password',
		link
	),
	text: `Reset your password

We received a request to reset your Lehman Family LLC password. Open the link below to choose a new one. If you did not ask for this, you can ignore this email.

${link}

Lehman Family LLC`
});

/** The lease a new tenant was created for, named in their welcome email. */
export type WelcomeLease = { address: string; startDate: string };

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** `2026-11-01` -> `November 1, 2026`, without passing through a time zone. */
const longDate = (isoDate: string) => {
	const [year, month, day] = isoDate.split('-').map(Number);
	return `${MONTHS[month - 1]} ${day}, ${year}`;
};

export const renderWelcomeEmail = (link: string, lease?: WelcomeLease): EmailContent => {
	const leaseLine = lease
		? ` Your lease at ${lease.address} starts on ${longDate(lease.startDate)}.`
		: '';
	return {
		subject: 'Welcome to Lehman Family LLC',
		html: layout(
			'Welcome to Lehman Family LLC',
			`An account has been created for you.${leaseLine} Use the button below to set your password and sign in.`,
			'Set your password',
			link
		),
		text: `Welcome to Lehman Family LLC

An account has been created for you.${leaseLine} Open the link below to set your password and sign in.

${link}

Lehman Family LLC`
	};
};

const money = formatCents;

/** A late fee the daily billing job charged. */
export type LateFeeNotice = {
	address: string;
	/** `November 2026` */
	monthLabel: string;
	feeCents: number;
	totalOwedCents: number;
	link: string;
};

export const renderLateFeeEmail = (notice: LateFeeNotice): EmailContent => {
	const intro = `A late fee of ${money(notice.feeCents)} was added to your lease at ${notice.address} because the rent for ${notice.monthLabel} was not paid in full by the end of the grace period. Your balance is now ${money(notice.totalOwedCents)}.`;
	return {
		subject: `Late fee added for ${notice.monthLabel}`,
		html: layout(`Late fee for ${notice.monthLabel}`, intro, 'Make a payment', notice.link),
		text: `Late fee for ${notice.monthLabel}

${intro}

Pay online: ${notice.link}

Lehman Family LLC`
	};
};

/** A rent month or deposit coming due (in 7 days) or due today. */
export type ReminderItem = {
	/** `Rent for November 2026` or `Security deposit` */
	what: string;
	amountCents: number;
	dueDate: string;
	dueToday: boolean;
};

/** Every reminder a lease has on one day, sent to a tenant as one email. */
export type DueReminder = { address: string; items: ReminderItem[]; link: string };

const dueWhen = (item: ReminderItem) => (item.dueToday ? 'today' : `on ${longDate(item.dueDate)}`);

export const renderDueReminderEmail = ({ address, items, link }: DueReminder): EmailContent => {
	let subject: string;
	let intro: string;
	let lines: string[] = [];
	if (items.length === 1) {
		const [item] = items;
		subject = `${item.what} is due ${dueWhen(item)}`;
		intro = `${item.what} for your lease at ${address} is due ${dueWhen(item)}. ${money(item.amountCents)} is still to be paid.`;
	} else {
		const sorted = [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
		const totalCents = sorted.reduce((sum, item) => sum + item.amountCents, 0);
		subject = `Payments due ${dueWhen(sorted[0])}`;
		intro = `The payments below for your lease at ${address} are due. ${money(totalCents)} is still to be paid in total.`;
		lines = sorted.map((item) => `${item.what}: ${money(item.amountCents)}, due ${dueWhen(item)}`);
	}
	const listText = lines.length ? `\n\n${lines.map((line) => `- ${line}`).join('\n')}` : '';
	return {
		subject,
		html: layout(subject, intro, 'Make a payment', link, lines),
		text: `${subject}

${intro}${listText}

Pay online: ${link}

Lehman Family LLC`
	};
};

/** An autopay charge coming up on a due date, sent 7 days before instead of the usual reminders. */
export type AutopayNotice = {
	address: string;
	/** What the charge pays for: `Rent for November 2026`, `Security deposit`, or both. */
	what: string;
	/** What will be charged, including any transaction fee. */
	amountCents: number;
	feeCents: number;
	dueDate: string;
	/** `Visa ending 4242` */
	method: string;
	link: string;
};

export const renderAutopayNoticeEmail = (notice: AutopayNotice): EmailContent => {
	const subject = `Autopay will charge ${money(notice.amountCents)} on ${longDate(notice.dueDate)}`;
	const fee =
		notice.feeCents > 0 ? `, including a ${money(notice.feeCents)} card transaction fee` : '';
	const intro = `${notice.what} for your lease at ${notice.address} is due on ${longDate(notice.dueDate)}. Autopay will charge ${money(notice.amountCents)} to your ${notice.method}${fee} on that day. You do not need to do anything; to change the amount or turn autopay off, visit the payment page.`;
	return {
		subject,
		html: layout(subject, intro, 'Manage autopay', notice.link),
		text: `${subject}

${intro}

Manage autopay: ${notice.link}

Lehman Family LLC`
	};
};

/** An autopay charge that did not go through and will be tried again. */
export type AutopayFailure = {
	address: string;
	amountCents: number;
	method: string;
	reason: string;
	link: string;
};

export const renderAutopayFailedEmail = (failure: AutopayFailure): EmailContent => {
	const subject = 'Your autopay payment did not go through';
	const intro = `Autopay could not charge ${money(failure.amountCents)} to your ${failure.method} for your lease at ${failure.address}: ${failure.reason}. We will try again tomorrow. To avoid a late fee, you can also pay on the payment page or update your payment method there.`;
	return {
		subject,
		html: layout(subject, intro, 'Make a payment', failure.link),
		text: `${subject}

${intro}

Pay online: ${failure.link}

Lehman Family LLC`
	};
};

/** Autopay tried the most times it will for a due date and stopped. */
export const renderAutopayGaveUpEmail = (failure: AutopayFailure): EmailContent => {
	const subject = 'Autopay stopped for this payment';
	const intro = `Autopay tried several times and could not charge ${money(failure.amountCents)} to your ${failure.method} for your lease at ${failure.address} (last error: ${failure.reason}). It will not try this payment again before your next due date, so please pay on the payment page. Autopay stays on for your next due date.`;
	return {
		subject,
		html: layout(subject, intro, 'Make a payment', failure.link),
		text: `${subject}

${intro}

Pay online: ${failure.link}

Lehman Family LLC`
	};
};

/** A payment an admin recorded by hand, or voided, as its tenants are told about it. */
type ManualPaymentNotice = {
	address: string;
	amountCents: number;
	method: 'check' | 'cash' | 'other';
	/** How an "other" payment was made. */
	methodDescription: string | null;
	/** The day it was received (YYYY-MM-DD). */
	receivedDate: string;
	/** What it covered: `Rent for November 2026`. */
	parts: { label: string; cents: number }[];
	/** What the lease owes now. */
	balanceCents: number;
	link: string;
};

const paymentBy = (notice: ManualPaymentNotice) =>
	notice.method === 'other'
		? `payment of ${formatCents(notice.amountCents)} (${notice.methodDescription})`
		: `${notice.method} payment of ${formatCents(notice.amountCents)}`;

const manualPaymentEmail = (
	heading: string,
	intro: string,
	lines: string[],
	link: string
): EmailContent => ({
	subject: heading,
	html: layout(heading, intro, 'View payments', link, lines),
	text: `${heading}

${intro}

${lines.map((line) => `- ${line}`).join('\n')}

View payments: ${link}

Lehman Family LLC`
});

export const renderManualPaymentReceipt = (
	notice: ManualPaymentNotice & {
		paidBy: string | null;
		/** Late fees waived with the payment. */
		waived: { label: string; cents: number }[];
	}
): EmailContent =>
	manualPaymentEmail(
		'Payment received',
		`We received a ${paymentBy(notice)} for your lease at ${notice.address}. Your balance is now ${formatCents(notice.balanceCents)}.`,
		[
			`Date received: ${shortDay(notice.receivedDate)}`,
			...(notice.paidBy ? [`Paid by: ${notice.paidBy}`] : []),
			...notice.parts.map((part) => `${part.label}: ${formatCents(part.cents)}`),
			...notice.waived.map(
				(fee) =>
					`The ${formatCents(fee.cents)} ${fee.label[0].toLowerCase()}${fee.label.slice(1)} was waived`
			)
		],
		notice.link
	);

export const renderManualPaymentVoided = (
	notice: ManualPaymentNotice & { reason: string }
): EmailContent =>
	manualPaymentEmail(
		'Payment voided',
		`A ${paymentBy(notice)} for your lease at ${notice.address}, received ${shortDay(notice.receivedDate)}, was voided and no longer counts. Your balance is now ${formatCents(notice.balanceCents)}.`,
		[
			`Reason: ${notice.reason}`,
			...notice.parts.map((part) => `It had covered: ${part.label}, ${formatCents(part.cents)}`)
		],
		notice.link
	);

/** A one-time bank payment that did not go through. */
export type BankPaymentFailure = {
	address: string;
	amountCents: number;
	/** The day the tenant started it (YYYY-MM-DD). */
	startedDay: string;
	reason: string;
	link: string;
};

export const renderBankPaymentFailedEmail = (failure: BankPaymentFailure): EmailContent => {
	const subject = 'Your bank payment did not go through';
	const intro = `Your bank payment of ${money(failure.amountCents)} for your lease at ${failure.address}, started on ${longDate(failure.startedDay)}, did not go through: ${failure.reason}. The amount is still owed and no transaction fee was charged. Please make a payment on the payment page.`;
	return {
		subject,
		html: layout(subject, intro, 'Make a payment', failure.link),
		text: `${subject}

${intro}

Pay online: ${failure.link}

Lehman Family LLC`
	};
};

/** The admins' copy of a failed one-time bank payment. */
export const renderBankPaymentFailedAdminEmail = (
	failure: BankPaymentFailure & { tenant: string }
): EmailContent => {
	const subject = `Bank payment failed: ${failure.address}`;
	const intro = `A one-time bank payment of ${money(failure.amountCents)} by ${failure.tenant} for the lease at ${failure.address}, started on ${longDate(failure.startedDay)}, did not go through: ${failure.reason}. The tenant has been emailed and the amount is owed again.`;
	return {
		subject,
		html: layout(subject, intro, 'View the lease', failure.link),
		text: `${subject}

${intro}

View the lease: ${failure.link}

Lehman Family LLC`
	};
};

/** Text for a subject line: a stray line break would make the header invalid. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A new maintenance request, for the admins. */
export const renderMaintenanceRequestEmail = (request: {
	subject: string;
	description: string;
	propertyAddress: string;
	tenant: string;
	link: string;
}): EmailContent => {
	const what = oneLine(request.subject);
	const intro = `${request.tenant} sent a maintenance request for ${request.propertyAddress}: ${what}`;
	return {
		subject: `New maintenance request: ${what}`,
		html: layout('New maintenance request', intro, 'View requests', request.link, [], {
			label: 'Description',
			text: request.description
		}),
		text: `New maintenance request

${intro}

Description:
${request.description}

View requests: ${request.link}

Lehman Family LLC`
	};
};

/** A closed maintenance request, for the tenant who sent it. */
export const renderMaintenanceClosedEmail = (request: {
	subject: string;
	propertyAddress: string;
	workDone: string;
	link: string;
}): EmailContent => {
	const what = oneLine(request.subject);
	const intro = `Your maintenance request for ${request.propertyAddress} was closed: ${what}`;
	return {
		subject: `Maintenance request closed: ${what}`,
		html: layout('Maintenance request closed', intro, 'View your requests', request.link, [], {
			label: 'Work done',
			text: request.workDone
		}),
		text: `Maintenance request closed

${intro}

Work done:
${request.workDone}

View your requests: ${request.link}

Lehman Family LLC`
	};
};

/** What the daily billing job could not do, for the admins. */
export const renderJobProblemsEmail = (report: {
	date: string;
	problems: string[];
	link: string;
}): EmailContent => {
	const count = report.problems.length;
	const subject = `Daily billing job: ${count} ${count === 1 ? 'problem needs' : 'problems need'} attention`;
	const intro = `The daily billing job on ${longDate(report.date)} reported the following. Failed emails and charges are retried on their own; anything still listed in a later email needs someone to look.`;
	return {
		subject,
		html: layout(subject, intro, 'Open the admin site', report.link, report.problems),
		text: `${subject}

${intro}

${report.problems.map((problem) => `- ${problem}`).join('\n')}

Open the admin site: ${report.link}

Lehman Family LLC`
	};
};
