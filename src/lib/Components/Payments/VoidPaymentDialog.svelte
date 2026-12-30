<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { Dialog } from '@skeletonlabs/skeleton-svelte';
	import {
		formatCents,
		listNames,
		MANUAL_LIMITS,
		shortDay,
		type AdminPayment
	} from '$lib/paymentTypes';
	import { serverProblem } from '$lib/forms/serverProblem';
	import { refresh } from '$lib/Hooks/refresh';
	import { errorToast, successToast } from '$lib/Hooks/toasts';
	import { getModalStore, getToastStore } from '$lib/ui';
	import Field from '$lib/Components/Forms/Field.svelte';
	import Notice from '$lib/Components/Shell/Notice.svelte';

	/** Confirms voiding a manual payment, with the reason tenants will see. Shown in the shared modal. */
	let {
		leaseId,
		payment,
		tenantNames
	}: { leaseId: string; payment: AdminPayment; tenantNames: string[] } = $props();

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	let reason = $state('');
	let sendEmail = $state(true);
	let saving = $state(false);
	let reasonProblem = $state('');
	let problem = $state('');
	let input = $state<HTMLInputElement>();

	let open = true;
	onDestroy(() => (open = false));

	/** Shows why it was not voided: in the form, or as a toast if the form was closed meanwhile. */
	function fail(message: string) {
		if (open) problem = message;
		else errorToast(message, toastStore);
	}

	const check = () => (reason.trim() ? '' : 'Enter a reason.');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (saving) return;
		reasonProblem = check();
		if (reasonProblem) return input?.focus();
		saving = true;
		problem = '';
		try {
			const response = await fetch(`/api/lease/${leaseId}/payments/${payment.voidable!.id}/void`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reason, sendEmail })
			});
			const result = await response.json().catch(() => undefined);
			if (response.ok || response.status === 409) {
				if (open) modalStore.close();
				if (!response.ok) errorToast(result?.message ?? 'Already void.', toastStore);
				else if (result.emailFailures.length > 0) {
					errorToast(
						`Payment voided, but the email to ${listNames(result.emailFailures)} could not be sent.`,
						toastStore
					);
				} else successToast('Payment voided.', toastStore);
				await refresh();
			} else if (open && response.status === 400 && result?.errors?.reason) {
				reasonProblem = result.errors.reason;
				await tick();
				input?.focus();
			} else {
				fail(serverProblem(result, 'The payment could not be voided. Please try again.'));
			}
		} catch {
			fail('The payment could not be voided. Check your connection and try again.');
		} finally {
			saving = false;
		}
	}
</script>

<form class="space-y-4" onsubmit={submit} novalidate data-void-payment aria-busy={saving}>
	<Dialog.Title>
		{#snippet element(attributes)}
			<h2 {...attributes} class="h4">Void this payment?</h2>
		{/snippet}
	</Dialog.Title>
	<Dialog.Description class="space-y-4">
		<p>
			{payment.method} for <strong>{formatCents(payment.amountCents)}</strong>, received
			{shortDay(payment.day!)}.
		</p>
		<Notice tone="warning"><p class="text-sm">{payment.voidable!.effect}</p></Notice>
	</Dialog.Description>
	<Field
		label="Reason"
		hint="(tenants see it)"
		errors={reasonProblem ? [reasonProblem] : undefined}
	>
		{#snippet children({ attrs, invalid })}
			<input
				{...attrs}
				bind:this={input}
				class="input"
				class:input-error={invalid}
				type="text"
				maxlength={MANUAL_LIMITS.reason}
				required
				bind:value={reason}
				oninput={() => {
					// Once shown, the message follows what is typed.
					if (reasonProblem) reasonProblem = check();
				}}
			/>
		{/snippet}
	</Field>
	{#if tenantNames.length > 0}
		<label class="flex items-start gap-2.5 text-sm">
			<input class="checkbox mt-0.5" type="checkbox" bind:checked={sendEmail} />
			<span>Email {listNames(tenantNames)} that this payment was voided</span>
		</label>
	{/if}
	{#if problem}<Notice tone="error"><p class="text-sm">{problem}</p></Notice>{/if}
	<footer class="flex justify-end gap-2">
		<button
			type="button"
			class="btn preset-tonal"
			disabled={saving}
			onclick={() => modalStore.close()}>Cancel</button
		>
		<button type="submit" class="btn preset-filled-error-500" disabled={saving}>Void payment</button
		>
	</footer>
</form>
