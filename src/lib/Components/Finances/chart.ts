// The chart's arithmetic and labels. Kept free of Svelte so it can be unit tested.

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const LONG_MONTHS =
	'January February March April May June July August September October November December'.split(
		' '
	);

const indexOf = (month: string) => Number(month.slice(5, 7)) - 1;

/** `2026-03` as `Mar`. */
export const shortMonth = (month: string) => MONTHS[indexOf(month)];
/** `2026-03` as `Mar 2026`. */
export const monthAndYear = (month: string) => `${shortMonth(month)} ${month.slice(0, 4)}`;
/** `2026-03` as `March 2026`. */
export const longMonth = (month: string) => `${LONG_MONTHS[indexOf(month)]} ${month.slice(0, 4)}`;

/** Round values for the value axis, from 0 to at least `max`, in at most 5 steps. */
export function axisTicks(max: number): number[] {
	if (max <= 0) return [0];
	const rough = max / 5;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough * (1 - 1e-9))!;
	const count = Math.ceil((max / step) * (1 - 1e-9));
	return Array.from({ length: count + 1 }, (_, i) => i * step);
}

const axis = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	notation: 'compact',
	minimumFractionDigits: 0,
	maximumFractionDigits: 2
});
/** Cents as `$2.5K`. */
export const axisLabel = (cents: number) => axis.format(cents / 100);
