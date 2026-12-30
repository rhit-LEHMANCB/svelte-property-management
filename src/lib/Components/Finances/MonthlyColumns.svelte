<script lang="ts" module>
	export type Series = {
		name: string;
		/** Fill classes for the light and dark theme. */
		fill: string;
		/** Striped, so that the series is not told apart by color alone. */
		striped?: boolean;
	};
	export type Column = {
		/** `YYYY-MM`. */
		month: string;
		/** One amount in cents per series, or null when the month was not recorded. */
		values: number[] | null;
	};
</script>

<script lang="ts">
	import { formatCents } from '$lib/paymentTypes';
	import { axisLabel, axisTicks, longMonth, shortMonth } from './chart';

	let {
		label,
		series,
		columns,
		totalLabel = undefined
	}: {
		/** What the chart shows. */
		label: string;
		/** Drawn from the bottom up. */
		series: Series[];
		columns: Column[];
		/** Names the sum of the series in the tooltip; leave out for a single series. */
		totalLabel?: string;
	} = $props();

	const uid = $props.id();

	const HEIGHT = 220;
	const TOP = 12;
	const BOTTOM = 26;
	const LEFT = 52;
	const TOOLTIP_WIDTH = 176;
	const GAP = 2;
	/** A part too small to see is still drawn this tall. */
	const MIN_PART = 3;

	// Before the browser has measured it, the chart is drawn at this width and scaled to fit.
	let measured = $state(0);
	const width = $derived(measured || 640);

	const totalOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
	const ticks = $derived(axisTicks(Math.max(0, ...columns.map((c) => totalOf(c.values ?? [])))));
	const max = $derived(ticks.at(-1) || 1);
	const base = HEIGHT - BOTTOM;
	const y = (cents: number) => TOP + (base - TOP) * (1 - cents / max);
	const slot = $derived((width - LEFT) / Math.max(1, columns.length));
	const barWidth = $derived(Math.min(24, slot * 0.6));
	const narrow = $derived(slot < 34);

	/** A column's parts from the bottom up; only the top one has rounded corners. */
	function parts(values: number[], index: number) {
		const x = LEFT + slot * index + (slot - barWidth) / 2;
		const drawn = values.map((cents, i) => ({ cents, i })).filter(({ cents }) => cents > 0);
		let bottom = base;
		let sum = 0;
		return drawn.map(({ cents, i }, n) => {
			sum += cents;
			const from = n === 0 ? bottom : bottom - GAP;
			const to = Math.min(y(sum), from - MIN_PART);
			bottom = to;
			const r = n === drawn.length - 1 ? Math.min(4, from - to, barWidth / 2) : 0;
			return {
				fill: series[i].fill,
				striped: series[i].striped,
				d: `M${x} ${from}V${to + r}q0 ${-r} ${r} ${-r}h${barWidth - 2 * r}q${r} 0 ${r} ${r}V${from}Z`
			};
		});
	}

	const describe = ({ month, values }: Column) =>
		values === null
			? `${longMonth(month)}: not recorded`
			: `${longMonth(month)}: ${[
					...series.map((s, i) => `${s.name} ${formatCents(values[i])}`),
					...(totalLabel ? [`${totalLabel} ${formatCents(totalOf(values))}`] : [])
				].join(', ')}`;

	let shown = $state<number | null>(null);
	// One tab stop for the chart; the arrow keys move between months.
	let stop = $state<number | null>(null);
	const tabStop = $derived(Math.min(stop ?? columns.length - 1, columns.length - 1));
	const tooltip = $derived(shown === null ? undefined : columns[shown]);

	/** Beside its month, on the side with more room, and never past the chart's edges. */
	function tooltipLeft(index: number) {
		const left =
			index < columns.length / 2
				? LEFT + slot * (index + 1) + 4
				: LEFT + slot * index - TOOLTIP_WIDTH - 4;
		return Math.max(0, Math.min(left, width - TOOLTIP_WIDTH));
	}

	let buttons = $state<HTMLButtonElement[]>([]);

	function onkeydown(event: KeyboardEvent, index: number) {
		const to = {
			ArrowLeft: index - 1,
			ArrowRight: index + 1,
			Home: 0,
			End: columns.length - 1
		}[event.key];
		if (event.key === 'Escape') shown = null;
		if (to === undefined) return;
		event.preventDefault();
		buttons[Math.min(Math.max(0, to), columns.length - 1)]?.focus();
	}
</script>

<div class="space-y-3">
	{#if series.length > 1}
		<ul class="flex flex-wrap gap-4 text-sm" data-legend>
			{#each series as { name, fill, striped } (name)}
				<li class="flex items-center gap-2">
					<svg viewBox="0 0 12 12" class="size-3" aria-hidden="true">
						<rect width="12" height="12" rx="2" class={fill} />
						{#if striped}<rect width="12" height="12" rx="2" fill="url(#{uid}-stripes)" />{/if}
					</svg>{name}
				</li>
			{/each}
		</ul>
	{/if}
	<div class="relative" bind:clientWidth={measured}>
		<svg viewBox="0 0 {width} {HEIGHT}" class="block w-full text-xs" aria-hidden="true">
			<defs>
				<pattern
					id="{uid}-stripes"
					width="4"
					height="4"
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(45)"
				>
					<rect width="1.5" height="4" class="fill-surface-100-900" />
				</pattern>
			</defs>
			{#each ticks as tick (tick)}
				<line
					x1={LEFT}
					x2={width}
					y1={y(tick)}
					y2={y(tick)}
					class={tick === 0 ? 'stroke-surface-500' : 'stroke-surface-300-700'}
				/>
				<text x={LEFT - 8} y={y(tick) + 4} text-anchor="end" class="fill-current opacity-80"
					>{axisLabel(tick)}</text
				>
			{/each}
			{#each columns as column, index (column.month)}
				{@const middle = LEFT + slot * (index + 0.5)}
				{#if shown === index}
					<rect
						x={LEFT + slot * index}
						y={TOP}
						width={slot}
						height={base - TOP}
						class="fill-current opacity-10"
					/>
				{/if}
				{#if column.values === null}
					<text x={middle} y={base - 6} text-anchor="middle" class="fill-current opacity-80">–</text
					>
				{:else}
					{#each parts(column.values, index) as part (part.fill)}
						<path d={part.d} class={part.fill} />
						{#if part.striped}<path d={part.d} fill="url(#{uid}-stripes)" />{/if}
					{/each}
				{/if}
				<text x={middle} y={HEIGHT - 7} text-anchor="middle" class="fill-current opacity-80"
					>{narrow ? shortMonth(column.month)[0] : shortMonth(column.month)}</text
				>
			{/each}
		</svg>
		<!-- The hit areas: whole month slots, so small columns are as easy to reach as tall ones. -->
		<div
			role="group"
			aria-label={label}
			class="absolute inset-y-0 right-0 flex"
			style:left="{(LEFT / width) * 100}%"
		>
			{#each columns as column, index (column.month)}
				<button
					type="button"
					bind:this={buttons[index]}
					class="h-full min-w-0 flex-1 cursor-default!"
					aria-label={describe(column)}
					tabindex={index === tabStop ? 0 : -1}
					onpointerenter={() => (shown = index)}
					onpointerleave={(event) => {
						if (event.pointerType === 'mouse') shown = null;
					}}
					onfocus={() => {
						stop = index;
						shown = index;
					}}
					onblur={() => (shown = null)}
					onclick={() => (shown = index)}
					onkeydown={(event) => onkeydown(event, index)}
				></button>
			{/each}
		</div>
		{#if tooltip && shown !== null}
			<!-- The buttons already say the same. `w-44` is TOOLTIP_WIDTH. -->
			<div
				class="card bg-surface-50-950 border-surface-300-700 pointer-events-none absolute top-3 z-10 w-44 border p-3 text-sm shadow-lg"
				style:left="{tooltipLeft(shown)}px"
				aria-hidden="true"
				data-tooltip
			>
				<strong>{longMonth(tooltip.month)}</strong>
				{#if tooltip.values === null}
					<p>Not recorded</p>
				{:else}
					{#each series as { name }, i (name)}
						<p class="flex justify-between gap-2">
							<span>{name}</span><span>{formatCents(tooltip.values[i])}</span>
						</p>
					{/each}
					{#if totalLabel}
						<p class="flex justify-between gap-2">
							<span>{totalLabel}</span><span>{formatCents(totalOf(tooltip.values))}</span>
						</p>
					{/if}
				{/if}
			</div>
		{/if}
	</div>
</div>
