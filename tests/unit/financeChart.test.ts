import { describe, expect, it } from 'vitest';
import { axisLabel, axisTicks, longMonth, monthAndYear } from '$lib/Components/Finances/chart';

describe('axisTicks', () => {
	it.each([
		[0, [0]],
		[100, [0, 20, 40, 60, 80, 100]],
		[870000, [0, 200000, 400000, 600000, 800000, 1000000]],
		[1, [0, 0.2, 0.4, 0.6, 0.8, 1]]
	])('covers a maximum of %s', (max, ticks) => {
		expect(axisTicks(max).map((t) => Number(t.toFixed(6)))).toEqual(ticks);
	});

	it('always reaches the maximum in at most 5 steps', () => {
		for (let max = 1; max < 5_000_000; max = Math.ceil(max * 1.37)) {
			const ticks = axisTicks(max);
			expect(ticks.at(-1)! * (1 + 1e-9), String(max)).toBeGreaterThanOrEqual(max);
			expect(ticks.length, String(max)).toBeLessThanOrEqual(6);
		}
	});
});

it('labels', () => {
	expect([axisLabel(0), axisLabel(250000), axisLabel(125000), axisLabel(1000000)]).toEqual([
		'$0',
		'$2.5K',
		'$1.25K',
		'$10K'
	]);
	expect([monthAndYear('2026-03'), longMonth('2026-12')]).toEqual(['Mar 2026', 'December 2026']);
});
