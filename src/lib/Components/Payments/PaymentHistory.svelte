<script lang="ts">
	import { formatCents, shortDay, type AdminPayment, type TenantPayment } from '$lib/paymentTypes';

	/** A lease's payments, newest first. Admins also get the private details and the Void button. */
	let {
		payments,
		label = 'Payments',
		limit = Infinity,
		onVoid
	}: {
		payments: (TenantPayment | AdminPayment)[];
		/** Names the list for screen readers. */
		label?: string;
		/** How many to show before "Show all". */
		limit?: number;
		onVoid?: (payment: AdminPayment) => void;
	} = $props();

	let all = $state(false);
	let list = $state<HTMLUListElement>();
	const shown = $derived(all ? payments : payments.slice(0, limit));
	const isAdmin = (payment: TenantPayment | AdminPayment): payment is AdminPayment =>
		'recorded' in payment;

	function showAll() {
		all = true;
		// The button goes away, so the focus moves to the list it extended.
		list?.focus();
	}
</script>

<ul class="space-y-3" aria-label={label} tabindex="-1" bind:this={list} data-payments>
	{#each shown as payment, index (index)}
		{@const admin = isAdmin(payment) ? payment : undefined}
		<li class="bg-surface-50-950 rounded-container flex items-start gap-4 p-4">
			<div class="min-w-0 flex-1 space-y-1 text-sm wrap-anywhere">
				<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
					<strong>{payment.method}</strong>
					{#if payment.voided}<span
							class="badge bg-error-50 text-error-950 dark:bg-error-950 dark:text-error-50"
							>Void</span
						>{/if}
					<span class="opacity-80">{payment.day ? shortDay(payment.day) : 'Date not recorded'}</span
					>
				</div>
				<ul>
					{#each payment.parts as part (part.label)}
						<li>
							{part.label}{#if payment.parts.length > 1}&nbsp;{formatCents(part.cents)}{/if}
						</li>
					{/each}
					{#each admin?.waived ?? [] as fee (fee)}<li>{fee} waived</li>{/each}
				</ul>
				{#if payment.paidBy}<p class="opacity-80">Paid by {payment.paidBy}</p>{/if}
				{#if admin?.recorded}
					<p class="opacity-80">
						Recorded by {admin.recorded.by} on {shortDay(admin.recorded.day)}
					</p>
				{/if}
				{#if admin?.note}<p class="opacity-80">Note: {admin.note}</p>{/if}
				{#if payment.voided}
					<p class="text-error-800-200">
						Voided{#if admin?.voided}&nbsp;by {admin.voided.by}{/if} on
						{shortDay(payment.voided.day)}: {payment.voided.reason}
					</p>
				{/if}
			</div>
			<div class="flex flex-col items-end gap-1">
				{#if payment.voided}
					<s class="font-bold tabular-nums opacity-70">{formatCents(payment.amountCents)}</s>
				{:else}
					<strong class="tabular-nums">{formatCents(payment.amountCents)}</strong>
				{/if}
				{#if payment.feeCents > 0}
					<span class="text-sm whitespace-nowrap opacity-80"
						>+ {formatCents(payment.feeCents)} fee</span
					>
				{/if}
				{#if admin?.voidable && onVoid}
					<button
						data-needs-hydration
						type="button"
						class="btn btn-sm preset-tonal"
						aria-label="Void {payment.method} payment of {formatCents(payment.amountCents)}"
						onclick={() => onVoid(admin)}>Void</button
					>
				{/if}
			</div>
		</li>
	{/each}
</ul>
{#if shown.length < payments.length}
	<button data-needs-hydration type="button" class="btn preset-tonal" onclick={showAll}
		>Show all {payments.length} payments</button
	>
{/if}
