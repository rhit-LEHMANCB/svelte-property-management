<script lang="ts">
	import type { LeaseBilling } from '$lib/leaseTypes';
	import { formatCents } from '$lib/paymentTypes';

	/** What a lease owes and holds: the amount owed, any credit and the deposit. */
	let { billing }: { billing: LeaseBilling } = $props();
</script>

<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
	<dt class="opacity-70">Owed</dt>
	<dd>
		{formatCents(billing.totalCents)}
		{#if billing.totalCents > 0 && billing.dueDate}
			<span class="opacity-70">(due {billing.dueDate})</span>
		{/if}
	</dd>
	{#if billing.creditCents > 0}
		<dt class="opacity-70">Credit</dt>
		<dd>{formatCents(billing.creditCents)}</dd>
	{/if}
	{#if billing.deposit.amountCents > 0 || billing.deposit.paidCents > 0}
		<dt class="opacity-70">Deposit</dt>
		<dd class="flex flex-wrap items-center gap-2">
			<span>
				{formatCents(billing.deposit.amountCents)}, {formatCents(billing.deposit.paidCents)} paid{#if !billing.deposit.settled && billing.deposit.heldCents > 0},
					{formatCents(billing.deposit.heldCents)} held{/if}
			</span>
			{#if billing.deposit.toSettle}
				<span class="badge preset-filled-warning-500">Deposit to settle</span>
			{:else if billing.deposit.settled}
				<span class="badge preset-tonal">Settled</span>
			{/if}
		</dd>
	{/if}
</dl>
