<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { Dialog } from '@skeletonlabs/skeleton-svelte';
	import {
		APPLY_TO_OPTIONS,
		formatCents,
		inFlightNotice,
		listNames,
		MANUAL_LIMITS,
		MANUAL_METHODS,
		type ApplyTo,
		type ManualMethod,
		type ManualPaymentErrors,
		type PaymentPreview
	} from '$lib/paymentTypes';
	import { serverProblem } from '$lib/forms/serverProblem';
	import { refresh } from '$lib/Hooks/refresh';
	import { errorToast, successToast } from '$lib/Hooks/toasts';
	import type { TenantSummary } from '$lib/leaseTypes';
	import { adminLabels } from '$lib/tenantName';
	import { getModalStore, getToastStore } from '$lib/ui';
	import Field from '$lib/Components/Forms/Field.svelte';
	import Notice from '$lib/Components/Shell/Notice.svelte';

	/**
	 * Records a payment made outside the app. The server works out the split as the form is filled in,
	 * and saves only the split shown here. Shown in the shared modal, which stays open until the
	 * payment is saved, so an error never loses what was typed.
	 */
	let {
		leaseId,
		address,
		tenants
	}: { leaseId: string; address: string; tenants: TenantSummary[] } = $props();

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const uid = $props.id();

	/** Sent with the payment, so that a retry of the same form records it once. */
	const newId = () => crypto.randomUUID().replaceAll('-', '');
	let paymentId = newId();

	let amount = $state<number | null>(null);
	let receivedDate = $state('');
	let method = $state<ManualMethod>('check');
	let checkNumber = $state('');
	let methodDescription = $state('');
	let applyTo = $state<ApplyTo>('auto');
	let payerUid = $state('');
	let note = $state('');
	let waiveFees = $state(true);
	let sendEmail = $state(true);

	let preview = $state<PaymentPreview | undefined>();
	/** The fields the preview was worked out from. */
	let previewedFor = $state('');
	let submitted = $state(false);
	let saving = $state(false);
	let changed = $state(false);
	let problem = $state('');
	let form = $state<HTMLFormElement>();

	const body = $derived({
		amount: amount ?? null,
		receivedDate,
		method,
		checkNumber,
		methodDescription,
		applyTo,
		payerUid: payerUid || null,
		note,
		waiveFees
	});
	/** The fields the split depends on. */
	const splitKey = $derived(JSON.stringify([amount ?? null, receivedDate, applyTo, waiveFees]));
	const working = $derived(previewedFor !== splitKey);

	// Until the first try to save, an empty field is not an error yet.
	const errors = $derived.by((): ManualPaymentErrors => {
		const found = preview?.errors ?? {};
		if (submitted) return found;
		return {
			...(amount != null && { amount: found.amount }),
			...(receivedDate && { receivedDate: found.receivedDate })
		};
	});
	const errorOf = (field: keyof ManualPaymentErrors) =>
		errors[field] ? [errors[field]] : undefined;
	const hasErrors = $derived(Object.values(errors).some(Boolean));
	const notice = $derived(preview && inFlightNotice(preview.inFlight));
	const labels = $derived(adminLabels(tenants));
	const names = $derived(listNames(labels));

	let open = true;
	let latest = 0;
	let dated = false;
	onDestroy(() => (open = false));

	/** Shows why nothing was saved: in the form, or as a toast if the form was closed meanwhile. */
	function fail(message: string) {
		if (open) problem = message;
		else errorToast(message, toastStore);
	}

	const post = (url: string, data: unknown) =>
		fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(data)
		});

	async function loadPreview() {
		const request = ++latest;
		const key = splitKey;
		let next: PaymentPreview | undefined;
		try {
			const response = await post(`/api/lease/${leaseId}/payments/preview`, body);
			if (response.ok) next = await response.json();
		} catch {
			// Reported below, like any other failure.
		}
		// A later change has its own request on the way.
		if (request !== latest) return;
		if (next) {
			problem = '';
			preview = next;
			if (!dated) {
				// The first preview tells which day it is for the business. Only once: a date the admin
				// cleared stays empty, so it cannot be saved as today by accident.
				dated = true;
				if (!receivedDate) {
					receivedDate = next.dates.max;
					return;
				}
			}
		} else {
			problem = 'The split could not be worked out. Check your connection and try again.';
			if (preview) preview = { ...preview, split: null };
		}
		previewedFor = key;
	}

	// Follows the form, waiting for a pause in typing after the first time.
	let started = false;
	$effect(() => {
		void body;
		const wait = started ? 300 : 0;
		started = true;
		const timer = setTimeout(() => untrack(loadPreview), wait);
		return () => clearTimeout(timer);
	});

	async function focusFirstError() {
		await tick();
		form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}

	/** The answer to a save replaces a preview under way, so one for edits made meanwhile is asked again. */
	function followEdits() {
		if (working) void loadPreview();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (saving || working) return;
		submitted = true;
		if (!preview?.split) {
			saving = true;
			await loadPreview();
			saving = false;
			return focusFirstError();
		}
		saving = true;
		problem = '';
		changed = false;
		try {
			const response = await post(`/api/lease/${leaseId}/payments`, {
				...body,
				paymentId,
				sendEmail,
				expected: preview.split.token
			});
			const result = await response.json().catch(() => undefined);
			if (response.ok) {
				if (open) modalStore.close();
				if (result.emailFailures.length > 0) {
					errorToast(
						`Payment recorded, but the receipt to ${listNames(result.emailFailures)} could not be sent.`,
						toastStore
					);
				} else {
					successToast(`Payment of ${formatCents(result.amountCents)} recorded.`, toastStore);
				}
				await refresh();
			} else if (!open && (result?.preview || result?.errors)) {
				fail('The payment was not saved. Open "Record payment" to try again.');
			} else if (response.status === 409 && result?.preview) {
				latest++;
				preview = result.preview;
				changed = true;
				paymentId = newId();
				await tick();
				form?.querySelector('[data-notice]')?.scrollIntoView({ block: 'nearest' });
				followEdits();
			} else if (response.status === 400 && result?.errors) {
				latest++;
				preview = { ...preview, errors: result.errors };
				await focusFirstError();
				followEdits();
			} else {
				fail(serverProblem(result, 'The payment could not be saved. Please try again.'));
			}
		} catch {
			fail('The payment could not be saved. Check your connection and try again.');
		} finally {
			saving = false;
		}
	}
</script>

<form
	class="space-y-4"
	onsubmit={submit}
	novalidate
	bind:this={form}
	data-record-payment
	aria-busy={saving}
>
	<Dialog.Title>
		{#snippet element(attributes)}
			<h2 {...attributes} class="h4">Record payment</h2>
		{/snippet}
	</Dialog.Title>
	<Dialog.Description class="text-sm opacity-80">
		{address}.{#if preview}&nbsp;Owed now: {formatCents(preview.owedCents)}{/if}
	</Dialog.Description>
	{#if changed}
		<Notice tone="warning" urgent>
			<p class="text-sm">
				What this lease owes has changed since you opened this form. Nothing was saved. Check the
				new split below, then record the payment again.
			</p>
		</Notice>
	{/if}
	{#if notice}
		<Notice tone="warning"><p class="text-sm">{notice}</p></Notice>
	{/if}

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<Field label="Amount" errors={errorOf('amount')}>
			{#snippet children({ attrs, invalid })}
				<input
					{...attrs}
					class="input"
					class:input-error={invalid}
					type="number"
					min="0.01"
					step="0.01"
					inputmode="decimal"
					required
					bind:value={amount}
				/>
			{/snippet}
		</Field>
		<Field label="Date received" errors={errorOf('receivedDate')}>
			{#snippet children({ attrs, invalid })}
				<input
					{...attrs}
					class="input"
					class:input-error={invalid}
					type="date"
					min={preview?.dates.min}
					max={preview?.dates.max}
					required
					bind:value={receivedDate}
				/>
			{/snippet}
		</Field>
	</div>

	<fieldset>
		<legend class="label-text mb-1">Method</legend>
		<div class="flex flex-wrap gap-2">
			{#each MANUAL_METHODS as option (option.value)}
				<label
					class="flex flex-[1_1_90px] cursor-pointer items-center gap-2 rounded border px-3 py-2.5 {method ===
					option.value
						? 'border-primary-500'
						: 'border-surface-300-700'}"
				>
					<input
						class="radio"
						type="radio"
						name="{uid}-method"
						value={option.value}
						bind:group={method}
					/>
					{option.label}
				</label>
			{/each}
		</div>
	</fieldset>

	{#if method === 'check'}
		<Field
			label="Check number"
			hint="(optional, only admins see it)"
			errors={errorOf('checkNumber')}
		>
			{#snippet children({ attrs, invalid })}
				<input
					{...attrs}
					class="input"
					class:input-error={invalid}
					type="text"
					maxlength={MANUAL_LIMITS.checkNumber}
					bind:value={checkNumber}
				/>
			{/snippet}
		</Field>
	{:else if method === 'other'}
		<Field label="Description" hint="(tenants see it)" errors={errorOf('methodDescription')}>
			{#snippet children({ attrs, invalid })}
				<input
					{...attrs}
					class="input"
					class:input-error={invalid}
					type="text"
					maxlength={MANUAL_LIMITS.methodDescription}
					required
					bind:value={methodDescription}
				/>
			{/snippet}
		</Field>
	{/if}

	<Field label="Pays for" errors={errorOf('applyTo')}>
		{#snippet children({ attrs })}
			<select {...attrs} class="select" bind:value={applyTo}>
				{#each APPLY_TO_OPTIONS as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		{/snippet}
	</Field>

	<Field label="Paid by" hint="(optional, tenants see it)" errors={errorOf('payerUid')}>
		{#snippet children({ attrs })}
			<select {...attrs} class="select" bind:value={payerUid}>
				<option value="">Not recorded</option>
				{#each tenants as tenant, i (tenant.id)}
					<option value={tenant.id}>{labels[i]}</option>
				{/each}
			</select>
		{/snippet}
	</Field>

	<Field label="Private note" hint="(optional, only admins see it)" errors={errorOf('note')}>
		{#snippet children({ attrs, invalid })}
			<input
				{...attrs}
				class="input"
				class:input-error={invalid}
				type="text"
				maxlength={MANUAL_LIMITS.note}
				bind:value={note}
			/>
		{/snippet}
	</Field>

	{#if amount != null && receivedDate && !hasErrors && (preview?.split || working)}
		{@const split = preview?.split}
		<section
			class="card bg-surface-100-900 space-y-2 px-4 py-3 text-sm"
			aria-labelledby="{uid}-split"
			aria-live="polite"
			data-split
		>
			<h3 id="{uid}-split" class="font-bold">How this will be applied</h3>
			{#if working}
				<p>Working out the split…</p>
			{:else if split}
				<ul class="space-y-2">
					{#each split.parts as part (part.label)}
						<li class="flex justify-between gap-4">
							<span>{part.label}</span>
							<span class="whitespace-nowrap tabular-nums">{formatCents(part.cents)}</span>
						</li>
					{/each}
				</ul>
			{/if}
			<!-- Stays in place while the split is worked out again, so it keeps the keyboard focus. -->
			{#if split && split.waivable.length > 0}
				<label class="flex items-start gap-2.5">
					<input class="checkbox mt-0.5" type="checkbox" bind:checked={waiveFees} />
					<span>
						Waive {listNames(
							split.waivable.map(
								(fee) =>
									`the ${formatCents(fee.cents)} ${fee.label[0].toLowerCase()}${fee.label.slice(1)}`
							)
						)}. This payment was received within the grace period, so the rent was on time.
					</span>
				</label>
			{/if}
			{#if split && !working}
				<p class="border-surface-300-700 flex justify-between gap-4 border-t pt-2 font-bold">
					<span>Owed after this payment</span>
					<span class="whitespace-nowrap tabular-nums">{formatCents(split.owedAfterCents)}</span>
				</p>
			{/if}
		</section>
	{/if}

	{#if tenants.length > 0}
		<label class="flex items-start gap-2.5 text-sm">
			<input class="checkbox mt-0.5" type="checkbox" bind:checked={sendEmail} />
			<span>Email a receipt to {names}</span>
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
		<button type="submit" class="btn preset-filled-primary-500" disabled={saving || working}
			>Record payment</button
		>
	</footer>
</form>
