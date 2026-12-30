/** What the finances page shows. Money is in integer cents, days are `YYYY-MM-DD`, months `YYYY-MM`. */

export type Collected = {
	rentCents: number;
	lateFeesCents: number;
	depositsKeptCents: number;
	tenantFeesCents: number;
	grossCents: number;
	stripeFeesCents: number;
	netCents: number;
	/** Online payments whose Stripe fee is not known, so not part of `stripeFeesCents`. */
	unknownFees: number;
	/** Those of `unknownFees` that never will be: Stripe does not have the payment. */
	unavailableFees: number;
	/** Online payments whose Stripe fee is known. */
	knownFees: number;
};

export type FinanceMonth = Collected & {
	month: string;
	/** Null when that month's MRR was not recorded. */
	mrrCents: number | null;
};

/** `12m`, or a year such as `2026`. */
export type FinanceRange = string;

export type OutstandingLease = {
	leaseId: string;
	propertyId: string;
	property: string;
	tenants: string[];
	owedCents: number;
	overdueCents: number;
	oldestDueDate: string | null;
	/** Days since the oldest due date; 0 when nothing is overdue. */
	daysOverdue: number;
};

export type PropertyFinances = {
	/** Null for the row that gathers the leases of deleted properties. */
	id: string | null;
	name: string;
	occupied: boolean;
	monthlyRentCents: number;
	grossCents: number;
	netCents: number;
	owedCents: number;
};

export type FinanceReport = {
	today: string;
	range: FinanceRange;
	/** The ranges on offer, the default first. */
	ranges: FinanceRange[];
	mrr: {
		cents: number;
		leases: number;
		/** Against last month's snapshot; null without one. */
		changeCents: number | null;
		/** The first month with a snapshot, or null before the first. */
		historyFrom: string | null;
	};
	months: FinanceMonth[];
	total: Collected;
	/** Recorded without a date, so in no month. */
	undatedCents: number;
	owedCents: number;
	overdueCents: number;
	outstanding: OutstandingLease[];
	properties: PropertyFinances[];
	occupancy: { occupied: number; total: number; vacantRentCents: number };
	deposits: { heldCents: number; leases: number };
	/** Leases that could not be read and are missing from every figure. */
	unreadableLeases: number;
};
