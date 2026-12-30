<script lang="ts">
	import { IconBuildingEstate, IconDownload } from '@tabler/icons-svelte';
	import DataList, { type DataColumn } from '$lib/Components/DataList/DataList.svelte';
	import EmptyState from '$lib/Components/DataList/EmptyState.svelte';
	import MonthlyColumns, { type Series } from '$lib/Components/Finances/MonthlyColumns.svelte';
	import { longMonth, monthAndYear } from '$lib/Components/Finances/chart';
	import Card from '$lib/Components/Shell/Card.svelte';
	import Notice from '$lib/Components/Shell/Notice.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';
	import type { Collected, OutstandingLease, PropertyFinances } from '$lib/financeTypes';
	import { formatCents, listNames, shortDay } from '$lib/paymentTypes';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const report = $derived(data.report);
	const total = $derived(report.total);

	const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	const minus = (cents: number) => (cents > 0 ? `-${formatCents(cents)}` : formatCents(cents));
	const longDate = (day: string) =>
		new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' });

	const rangeName = (range: string) => (range === '12m' ? 'Last 12 months' : range);
	const inRange = $derived(report.range === '12m' ? 'the last 12 months' : report.range);

	const lastMonthName = $derived.by(() => {
		const [year, month] = report.today.split('-').map(Number);
		const last = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
		return longMonth(last).split(' ')[0];
	});
	const mrrDetail = $derived.by(() => {
		const { changeCents, leases } = report.mrr;
		if (leases === 0 && !changeCents) return 'No current leases';
		if (changeCents === null) return count(leases, 'current lease');
		if (changeCents === 0) return `No change since ${lastMonthName}`;
		return `${changeCents > 0 ? 'Up' : 'Down'} ${formatCents(Math.abs(changeCents))} since ${lastMonthName}`;
	});

	const RENT: Series = {
		name: 'Rent',
		fill: 'fill-primary-600-400'
	};
	const OTHER: Series = {
		name: 'Other income',
		fill: 'fill-warning-900 dark:fill-warning-800',
		striped: true
	};
	const MRR: Series = { ...RENT, name: 'MRR' };

	const anyCollected = $derived(
		report.months.some((m) => m.grossCents > 0 || m.stripeFeesCents > 0 || m.unknownFees > 0)
	);
	/** Whether there is a recorded month to draw; an app that never had a lease has nothing to show. */
	const anyMrr = $derived(
		report.months.some((m) => m.mrrCents !== null) &&
			(report.mrr.leases > 0 || report.mrr.historyFrom !== null)
	);
	const newestFirst = $derived([...report.months].reverse());

	/** A month's Stripe fees; when none of them is known, an amount of $0.00 would be wrong. */
	const stripeFees = (m: Collected) => {
		if (m.unknownFees === 0 || m.knownFees > 0) return minus(m.stripeFeesCents);
		return m.unknownFees > m.unavailableFees ? 'Not known yet' : 'Not available';
	};
	/** Payments whose fee is still to come, as opposed to never. */
	const awaitedFees = $derived(total.unknownFees - total.unavailableFees);

	const paymentsLink = (lease: OutstandingLease) =>
		`/admin/properties/${lease.propertyId}/leases/${lease.leaseId}/payments`;

	const number = 'md:text-right';
	const owingColumns: DataColumn<OutstandingLease>[] = [
		{ id: 'lease', label: 'Lease', sort: (lease) => lease.property },
		{ id: 'owed', label: 'Owed', sort: (lease) => lease.owedCents, class: number },
		{ id: 'overdue', label: 'Overdue', sort: (lease) => lease.overdueCents, class: number },
		{ id: 'due', label: 'Oldest due', sort: (lease) => lease.oldestDueDate, class: number },
		{ id: 'actions', label: 'Actions', srOnly: true, class: number }
	];
	const propertyColumns: DataColumn<PropertyFinances>[] = [
		{ id: 'name', label: 'Property', sort: (property) => property.name },
		{ id: 'status', label: 'Status', sort: (property) => (property.occupied ? 'b' : 'a') },
		{ id: 'rent', label: 'Monthly rent', sort: (p) => p.monthlyRentCents, class: number },
		{ id: 'gross', label: 'Gross collected', sort: (p) => p.grossCents, class: number },
		{ id: 'net', label: 'Net collected', sort: (p) => p.netCents, class: number },
		{ id: 'owed', label: 'Owed now', sort: (p) => p.owedCents, class: number }
	];
</script>

{#snippet tile(label: string, value: string, details: string[])}
	<Card as="section" aria-label={label}>
		<div class="flex flex-col gap-1">
			<h2 class="text-sm opacity-80">{label}</h2>
			<span class="text-xl font-bold sm:text-2xl">{value}</span>
			{#each details as detail (detail)}<span class="text-sm opacity-80">{detail}</span>{/each}
		</div>
	</Card>
{/snippet}

{#snippet amount(label: string, value: string)}
	<div>
		<dt class="text-sm opacity-80">{label}</dt>
		<dd class="text-xl font-bold">{value}</dd>
	</div>
{/snippet}

<PageBody>
	<PageHeader
		title="Finances"
		subtitle="MRR, amounts owed, occupancy and deposits are as of today, {longDate(report.today)}."
	/>

	{#if report.unreadableLeases > 0}
		<Notice tone="warning">
			<p>
				<strong>{count(report.unreadableLeases, 'lease')} could not be read</strong> and
				{report.unreadableLeases === 1 ? 'is' : 'are'} missing from every figure on this page. The CSV
				is unavailable until {report.unreadableLeases === 1 ? 'it' : 'they'} can be read.
			</p>
		</Notice>
	{/if}

	<div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
		{@render tile('MRR', formatCents(report.mrr.cents), ['Rent charged, before fees', mrrDetail])}
		{@render tile('Owed now', formatCents(report.owedCents), [
			report.overdueCents > 0 ? `${formatCents(report.overdueCents)} overdue` : 'Nothing overdue'
		])}
		{@render tile('Occupied', `${report.occupancy.occupied} of ${report.occupancy.total}`, [
			report.occupancy.total === 0
				? 'No properties yet'
				: report.occupancy.occupied === report.occupancy.total
					? 'No vacant properties'
					: `${formatCents(report.occupancy.vacantRentCents)} a month in vacant listed rent`
		])}
		{@render tile('Deposits held', formatCents(report.deposits.heldCents), [
			`On ${count(report.deposits.leases, 'lease')}`
		])}
	</div>

	<Card>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<nav aria-label="Range" class="flex flex-wrap gap-2">
				{#each report.ranges as range (range)}
					{@const current = range === report.range}
					<a
						href="/admin/finances?range={range}"
						class="btn {current ? 'preset-filled-primary-500' : 'preset-tonal'}"
						aria-current={current ? 'page' : undefined}
						data-sveltekit-noscroll>{rangeName(range)}</a
					>
				{/each}
			</nav>
			{#if report.unreadableLeases === 0}
				<a
					href="/admin/finances/export?range={report.range}"
					class="btn preset-tonal"
					data-sveltekit-reload
					data-sveltekit-preload-data="off"
					><IconDownload class="size-5" aria-hidden="true" />Download CSV</a
				>
			{/if}
		</div>
	</Card>

	<Card as="section" title="Collected by month" aria-label="Collected by month">
		{#if !anyCollected}
			<p class="opacity-80">No money was collected in this range.</p>
		{:else}
			<dl class="flex flex-wrap gap-x-4 gap-y-3 sm:gap-x-10">
				{@render amount('Gross', formatCents(total.grossCents))}
				{@render amount('Stripe fees', stripeFees(total))}
				{@render amount('Net', formatCents(total.netCents))}
			</dl>
			{#if total.unknownFees > 0}
				<Notice tone="info">
					{#if awaitedFees > 0}
						<p>
							Net does not include Stripe's fee for {count(awaitedFees, 'payment')} yet, so it will be
							lower once {awaitedFees === 1 ? 'it is' : 'they are'} known.
						</p>
					{/if}
					{#if total.unavailableFees > 0}
						<p>
							Stripe's fee for {count(total.unavailableFees, 'payment')} is not available, so net is higher
							than what was really kept.
						</p>
					{/if}
				</Notice>
			{/if}
			<MonthlyColumns
				label="Collected by month"
				series={[RENT, OTHER]}
				totalLabel="Gross"
				columns={report.months.map((m) => ({
					month: m.month,
					values: [m.rentCents, m.grossCents - m.rentCents]
				}))}
			/>
			<!-- Scrolls sideways inside its card on phones, so it can take keyboard focus. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="table-wrap" role="region" aria-label="Collected by month, table" tabindex="0">
				<table class="table text-sm whitespace-nowrap">
					<caption class="sr-only">Collected by month</caption>
					<thead>
						<tr>
							<th scope="col">Month</th>
							{#each ['Rent', 'Late fees', 'Deposits kept', 'Transaction fees', 'Gross', 'Stripe fees', 'Net'] as heading (heading)}
								<th scope="col" class="text-right">{heading}</th>
							{/each}
						</tr>
					</thead>
					{#snippet amounts(m: Collected)}
						<td class="text-right">{formatCents(m.rentCents)}</td>
						<td class="text-right">{formatCents(m.lateFeesCents)}</td>
						<td class="text-right">{formatCents(m.depositsKeptCents)}</td>
						<td class="text-right">{formatCents(m.tenantFeesCents)}</td>
						<td class="text-right">{formatCents(m.grossCents)}</td>
						<td class="text-right">
							{stripeFees(m)}
							{#if m.unknownFees > 0 && m.knownFees > 0}
								<span class="block text-xs opacity-80">{count(m.unknownFees, 'fee')} missing</span>
							{/if}
						</td>
						<td class="text-right">{formatCents(m.netCents)}</td>
					{/snippet}
					<tbody class="tabular-nums">
						{#each newestFirst as m (m.month)}
							<tr>
								<th scope="row" class="text-left font-normal">{monthAndYear(m.month)}</th>
								{@render amounts(m)}
							</tr>
						{/each}
					</tbody>
					<tfoot class="font-bold tabular-nums">
						<tr>
							<th scope="row" class="text-left font-bold">Total</th>
							{@render amounts(total)}
						</tr>
					</tfoot>
				</table>
			</div>
			<p class="text-sm opacity-80">
				Counted in the month the money was received. Other income is late fees, deposits kept and
				transaction fees paid by tenants. Stripe fees are what it took from each payment; anything
				it bills separately, such as invoicing fees, is not included.
			</p>
		{/if}
		{#if report.undatedCents > 0}
			<p class="text-sm opacity-80">
				{formatCents(report.undatedCents)} has no recorded date and is not in any month.
			</p>
		{/if}
	</Card>

	<Card as="section" title="MRR by month" aria-label="MRR by month">
		{#if !anyMrr}
			<p class="opacity-80">
				{report.mrr.leases === 0 && report.mrr.historyFrom === null
					? 'There is no MRR to show yet. It starts with your first lease.'
					: 'No MRR was recorded in this range.'}
			</p>
		{:else}
			<MonthlyColumns
				label="MRR by month"
				series={[MRR]}
				columns={report.months.map((m) => ({
					month: m.month,
					values: m.mrrCents === null ? null : [m.mrrCents]
				}))}
			/>
		{/if}
		{#if anyMrr || report.mrr.historyFrom}
			<p class="text-sm opacity-80">
				{report.mrr.historyFrom
					? `History starts in ${longMonth(report.mrr.historyFrom)}, the first month saved.`
					: "History starts with the first month saved, after the next daily run; until then only today's MRR is shown."}
				A dash means the month was not recorded.
			</p>
		{/if}
		{#if anyMrr}
			<details>
				<summary class="anchor w-fit">Show as a table</summary>
				<div class="table-wrap mt-2">
					<table class="table text-sm">
						<caption class="sr-only">MRR by month</caption>
						<thead>
							<tr><th scope="col">Month</th><th scope="col" class="text-right">MRR</th></tr>
						</thead>
						<tbody class="tabular-nums">
							{#each newestFirst as m (m.month)}
								<tr>
									<th scope="row" class="text-left font-normal">{monthAndYear(m.month)}</th>
									<td class="text-right"
										>{m.mrrCents === null ? 'Not recorded' : formatCents(m.mrrCents)}</td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</details>
		{/if}
	</Card>

	<Card as="section" title="Outstanding" aria-label="Outstanding">
		{#snippet actions()}<span class="text-sm opacity-80">As of today</span>{/snippet}
		{#if report.outstanding.length === 0}
			<p class="opacity-80">Nothing is owed.</p>
		{:else}
			<DataList
				label="outstanding leases"
				items={report.outstanding}
				key={(lease) => lease.leaseId}
				columns={owingColumns}
				sortBy="due"
				pageSize={10}
				searchText={(lease) => `${lease.property} ${lease.tenants.join(' ')}`}
			>
				{#snippet cell(lease, column)}
					{#if column.id === 'lease'}
						<strong>{lease.property}</strong>
						<span class="block text-sm opacity-80">{listNames(lease.tenants)}</span>
					{:else if column.id === 'owed'}
						{formatCents(lease.owedCents)}
					{:else if column.id === 'overdue'}
						{formatCents(lease.overdueCents)}
					{:else if column.id === 'due'}
						{#if lease.daysOverdue > 0}
							<span class="badge tint-error">{count(lease.daysOverdue, 'day')} overdue</span>
						{:else if lease.oldestDueDate}
							Due {shortDay(lease.oldestDueDate)}
						{/if}
					{:else if column.id === 'actions'}
						<a class="anchor" href={paymentsLink(lease)}
							>View payments<span class="sr-only"> for {lease.property}</span></a
						>
					{/if}
				{/snippet}
				{#snippet empty()}{/snippet}
			</DataList>
		{/if}
	</Card>

	<Card as="section" title="Properties" aria-label="Properties">
		<DataList
			label="properties"
			items={report.properties}
			key={(property) => property.id ?? 'deleted'}
			columns={propertyColumns}
			sortBy="name"
			pageSize={10}
			searchText={(property) => property.name}
		>
			{#snippet cell(property, column)}
				{#if column.id === 'name'}
					<strong>{property.name}</strong>
				{:else if column.id === 'status'}
					{#if property.occupied}
						Occupied
					{:else if property.id !== null}
						<span class="badge tint-warning">Vacant</span>
					{/if}
				{:else if column.id === 'rent'}
					{property.monthlyRentCents > 0 ? formatCents(property.monthlyRentCents) : '–'}
				{:else if column.id === 'gross'}
					{formatCents(property.grossCents)}
				{:else if column.id === 'net'}
					{formatCents(property.netCents)}
				{:else if column.id === 'owed'}
					{formatCents(property.owedCents)}
				{/if}
			{/snippet}
			{#snippet empty()}
				<EmptyState icon={IconBuildingEstate} title="No properties yet">
					There is nothing to show until you add one.
					{#snippet action()}
						<a href="/admin/properties/add" class="btn preset-filled-primary-500">Add a property</a>
					{/snippet}
				</EmptyState>
			{/snippet}
		</DataList>
		{#if report.properties.length > 0}
			<p class="text-sm opacity-80">
				Gross and net collected are for {inRange}; net is after Stripe's fees. The rest is as of
				today.
				{#if total.unknownFees > 0}
					Net does not include Stripe's fee for {count(total.unknownFees, 'payment')}.
				{/if}
			</p>
		{/if}
	</Card>
</PageBody>
