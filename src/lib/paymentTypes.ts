// Payment shapes and wording shared by the server and the payment screens. Amounts are in cents,
// days are `YYYY-MM-DD`.

/** How an online payment was made, as stored on its transactions. */
export type OnlineMethod = 'card' | 'bank' | 'autopay-card' | 'autopay-bank';

/** How a payment made outside the app was made. */
export type ManualMethod = 'check' | 'cash' | 'other';

/** What a manual payment goes toward. */
export type ApplyTo = 'auto' | 'rent' | 'deposit' | 'lateFees';

export const MANUAL_METHODS: { value: ManualMethod; label: string }[] = [
	{ value: 'check', label: 'Check' },
	{ value: 'cash', label: 'Cash' },
	{ value: 'other', label: 'Other' }
];

export const APPLY_TO_OPTIONS: { value: ApplyTo; label: string }[] = [
	{ value: 'auto', label: 'Automatic: late fees, deposit, then rent' },
	{ value: 'rent', label: 'Rent only' },
	{ value: 'deposit', label: 'Deposit only' },
	{ value: 'lateFees', label: 'Late fees only' }
];

/** Limits the server enforces, so the form's inputs can stop at the same ones. */
export const MANUAL_LIMITS = { checkNumber: 20, methodDescription: 60, note: 500, reason: 500 };

/** One line of what a payment covers: `Rent for December 2026`. */
export type PaymentPart = { label: string; cents: number };

export type ManualPaymentErrors = Partial<
	Record<
		| 'amount'
		| 'receivedDate'
		| 'method'
		| 'checkNumber'
		| 'methodDescription'
		| 'applyTo'
		| 'payerUid'
		| 'note',
		string
	>
>;

/** What recording a payment would do, as the server worked it out. */
export type PaymentSplit = {
	parts: PaymentPart[];
	/** Late fees that can be waived because this payment was on time. */
	waivable: PaymentPart[];
	owedAfterCents: number;
	/** Identifies exactly this split; saving sends it back, and is refused if it no longer holds. */
	token: string;
};

/** The answer of the preview endpoint, also sent with a 409 when what is owed has changed. */
export type PaymentPreview = {
	owedCents: number;
	/** Online payments that are still processing. */
	inFlight: { bankCents: number; autopayCents: number };
	/** The days a payment can have been received on. */
	dates: { min: string; max: string };
	errors: ManualPaymentErrors;
	/** Null while the amount, date or what it pays for is not valid. */
	split: PaymentSplit | null;
};

/** A payment as a tenant on the lease sees it. */
export type TenantPayment = {
	/** Null when the day was never recorded. */
	day: string | null;
	method: string;
	/** Without the transaction fee. */
	amountCents: number;
	feeCents: number;
	parts: PaymentPart[];
	paidBy: string | null;
	voided: { day: string; reason: string } | null;
};

/** A payment as an admin sees it. */
export type AdminPayment = Omit<TenantPayment, 'voided'> & {
	/** Labels of the late fees waived with it. */
	waived: string[];
	note: string | null;
	recorded: { day: string; by: string } | null;
	voided: { day: string; reason: string; by: string } | null;
	/** Set on manual payments that can still be voided. */
	voidable: VoidablePayment | null;
};

export type VoidablePayment = {
	id: string;
	/** What voiding it does to the lease, for the confirmation. */
	effect: string;
};

export const formatCents = (cents: number) =>
	(cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const SHORT_MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** `2026-12-04` -> `Dec 4, 2026`, without passing through a time zone. */
export function shortDay(day: string) {
	const [year, month, date] = day.split('-').map(Number);
	return `${SHORT_MONTHS[month - 1]} ${date}, ${year}`;
}

/** `Alex`, `Alex and Sam`, `Alex, Sam and Riley`. */
export const listNames = (names: string[]) =>
	names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The warning about online money still on its way, or null when there is none. */
export function inFlightNotice({ bankCents, autopayCents }: PaymentPreview['inFlight']) {
	const total = bankCents + autopayCents;
	if (total <= 0) return null;
	const what =
		autopayCents === 0
			? `A bank payment of ${formatCents(total)} is`
			: bankCents === 0
				? `An autopay payment of ${formatCents(total)} is`
				: `Online payments of ${formatCents(total)} are`;
	return `${what} already being processed on this lease. You can still record this one; anything beyond what is owed becomes credit.`;
}
