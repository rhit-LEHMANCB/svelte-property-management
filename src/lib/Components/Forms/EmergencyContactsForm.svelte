<script lang="ts">
	import { tick } from 'svelte';
	import { MaskedTextChangedListener } from 'ts-input-mask';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client as zodClient } from 'sveltekit-superforms/adapters';
	import { emergencyContactsSchema, type EmergencyContactsInput } from '$lib/schemas';
	import { secondContact } from '$lib/emergencyContacts';
	import { successToast } from '$lib/Hooks/toasts';
	import { errorsAfterSubmit } from '$lib/forms/errorsAfterSubmit';
	import { formProblem } from '$lib/forms/formProblem';
	import { getToastStore } from '$lib/ui';
	import Card from '$lib/Components/Shell/Card.svelte';
	import FormActions from '$lib/Components/Shell/FormActions.svelte';
	import Notice from '$lib/Components/Shell/Notice.svelte';
	import Field from './Field.svelte';

	let { data }: { data: SuperValidated<EmergencyContactsInput> } = $props();

	const toastStore = getToastStore();

	// svelte-ignore state_referenced_locally
	const { markSubmitted, shown: gate } = errorsAfterSubmit(data.posted);
	// svelte-ignore state_referenced_locally
	const { form, errors, message, enhance } = superForm(data, {
		// The default reset puts back the values the page first loaded with, which are stale after a save.
		resetForm: false,
		// Saving another form on this page reloads its data; keep what is typed here.
		applyAction: 'never',
		validators: zodClient(emergencyContactsSchema),
		onSubmit: () => markSubmitted(),
		onUpdated({ form: updated }) {
			if (updated.message === 'Form submitted') {
				successToast('Emergency contacts saved.', toastStore);
				showSecond = secondContact(updated.data) !== null;
			}
		},
		// No answer from the server, or an unexpected one. By default this only reaches the console.
		onError: ({ result }) => {
			console.error('Saving emergency contacts failed', result.error);
			$message = 'Your emergency contacts could not be saved. Please try again.';
		}
	});
	const shown = gate(errors);
	const problem = $derived(formProblem($message));

	let showSecond = $state(secondContact($form) !== null);
	let secondFields = $state<HTMLFieldSetElement>();
	let addButton = $state<HTMLButtonElement>();

	async function addSecond() {
		showSecond = true;
		await tick();
		secondFields?.querySelector('input')?.focus();
	}

	async function removeSecond() {
		// In one step: clearing field by field would validate, and show errors for, a half-empty contact.
		form.update((values) => ({
			...values,
			secondName: '',
			secondRelationship: '',
			secondPhoneNumber: '',
			secondEmail: ''
		}));
		errors.update((current) =>
			Object.fromEntries(Object.entries(current).filter(([field]) => !field.startsWith('second')))
		);
		showSecond = false;
		await tick();
		addButton?.focus();
	}

	/**
	 * Formats a phone number while it is typed and gives the form what shows. It is the only thing that
	 * writes the value: with `bind:value` as well, the two move the caret and undo each other.
	 */
	function phoneMask(input: HTMLInputElement, name: 'phoneNumber' | 'secondPhoneNumber') {
		// US area codes never start with 1, so a leading 1 is the country code. Runs before the mask,
		// which would keep it and cut off the last digit.
		const dropCountryCode = () => {
			const digits = input.value.replace(/\D/g, '');
			if (/^1\d{10}/.test(digits)) input.value = digits.slice(1);
		};
		input.addEventListener('input', dropCountryCode, { capture: true });
		const mask = MaskedTextChangedListener.installOn(
			'([000]) [000]-[0000]',
			input,
			{
				onTextChanged: () => {
					if ($form[name] !== input.value) $form[name] = input.value;
				}
			},
			undefined,
			undefined,
			undefined,
			// No autocomplete: it puts a "(" in an empty field as soon as it gets focus.
			false
		);
		// Deleting every digit can leave the "(".
		const clearUnused = () => {
			if (!/\d/.test(input.value)) $form[name] = input.value = '';
		};
		input.addEventListener('blur', clearUnused);
		return {
			destroy: () => {
				input.removeEventListener('input', dropCountryCode, { capture: true });
				input.removeEventListener('blur', clearUnused);
				mask.dispose();
			}
		};
	}
</script>

{#snippet textField(
	label: string,
	name: Exclude<keyof EmergencyContactsInput, 'phoneNumber' | 'secondPhoneNumber'>,
	type: 'text' | 'email' = 'text',
	hint?: string
)}
	<Field {label} {hint} errors={$shown[name]}>
		{#snippet children({ attrs, invalid })}
			<!-- Autofill is off: the browser would offer the tenant's own details. -->
			<input
				{...attrs}
				{name}
				bind:value={$form[name]}
				autocomplete="off"
				class="input"
				class:input-error={invalid}
				{type}
			/>
		{/snippet}
	</Field>
{/snippet}

{#snippet phoneField(name: 'phoneNumber' | 'secondPhoneNumber')}
	<Field label="Phone" errors={$shown[name]}>
		{#snippet children({ attrs, invalid })}
			<input
				{...attrs}
				{name}
				value={$form[name]}
				use:phoneMask={name}
				autocomplete="off"
				class="input"
				class:input-error={invalid}
				type="tel"
			/>
		{/snippet}
	</Field>
{/snippet}

<Card id="emergency-contacts" title="Emergency contacts">
	<p class="opacity-80">
		Who should we call if there is an emergency and we cannot reach you? Only you and your property
		manager can see this.
	</p>
	<form method="POST" action="?/emergency" use:enhance class="space-y-4" novalidate>
		<fieldset class="min-w-0">
			<legend class="mb-3 font-bold">First contact</legend>
			<div class="grid items-start gap-4 sm:grid-cols-2">
				{@render textField('Name', 'name')}
				{@render textField('Relationship', 'relationship')}
				{@render phoneField('phoneNumber')}
				{@render textField('Email', 'email', 'email', '(optional)')}
			</div>
		</fieldset>
		{#if showSecond}
			<div class="border-surface-200-800 relative border-t pt-4">
				<fieldset class="min-w-0" bind:this={secondFields}>
					<legend class="mb-3 font-bold">Second contact</legend>
					<button
						data-needs-hydration
						type="button"
						class="btn btn-sm preset-tonal absolute top-3.5 right-0"
						aria-label="Remove second contact"
						onclick={removeSecond}>Remove</button
					>
					<div class="grid items-start gap-4 sm:grid-cols-2">
						{@render textField('Name', 'secondName')}
						{@render textField('Relationship', 'secondRelationship')}
						{@render phoneField('secondPhoneNumber')}
						{@render textField('Email', 'secondEmail', 'email', '(optional)')}
					</div>
				</fieldset>
			</div>
		{:else}
			<button
				data-needs-hydration
				type="button"
				class="btn preset-tonal"
				bind:this={addButton}
				onclick={addSecond}>Add a second contact</button
			>
		{/if}
		{#if problem}
			<Notice tone="error"><p>{problem}</p></Notice>
		{/if}
		<FormActions>
			<button type="submit" class="btn preset-filled-primary-500">Save contacts</button>
		</FormActions>
	</form>
</Card>
