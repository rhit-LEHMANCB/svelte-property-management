<script lang="ts">
	import type { PageData } from './$types';
	import { getModalStore, getToastStore, type ModalSettings } from '$lib/ui';
	import { IconUserMinus, IconUserPlus, IconUserShare, IconUsers } from '@tabler/icons-svelte';
	import { emailSchema } from '$lib/schemas';
	import { serverProblem } from '$lib/forms/serverProblem';
	import { errorToast, successToast } from '$lib/Hooks/toasts';
	import { refresh } from '$lib/Hooks/refresh';
	import type { DocumentWithId } from '../../../../app';
	import RowMenu from '$lib/Components/DataList/RowMenu.svelte';
	import EmptyState from '$lib/Components/DataList/EmptyState.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import Card from '$lib/Components/Shell/Card.svelte';
	import UsersListView from '$lib/Components/Users/UsersListView.svelte';
	import { viewUserInfoModal } from '$lib/Hooks/modals';
	import { adminLabels } from '$lib/tenantName';

	let { data }: { data: PageData } = $props();

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	async function handleResponse(response: string | false) {
		// The dialog only closes with a valid email (see `validate`), or with false when dismissed.
		if (!response) {
			return;
		}
		const fetchResponse = await fetch('/api/user/add', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ email: response })
		});
		if (fetchResponse.ok) {
			refresh();
			successToast('User Successfully Created.', toastStore);
		} else {
			const body = await fetchResponse.json().catch(() => undefined);
			errorToast(serverProblem(body, 'Error creating user.'), toastStore);
		}
	}

	const emailModal: ModalSettings = {
		type: 'prompt',
		title: 'Enter User Email',
		body: 'Provide the email to be used for the new user.',
		valueAttr: { type: 'text', minlength: 1, maxlength: 200, required: true },
		validate: (value) =>
			emailSchema.safeParse(value).success ? undefined : 'Please enter a valid email.',
		response: handleResponse
	};

	const labels = $derived.by(() => {
		const people = data.users.map(({ data: user }) => ({
			name: `${user.firstName} ${user.lastName}`,
			email: user.email as string
		}));
		const shown = adminLabels(people);
		return new Map(data.users.map(({ id }, i) => [id, shown[i]]));
	});

	function confirmModal(user: DocumentWithId) {
		modalStore.trigger({
			type: 'confirm',
			title: 'Please Confirm',
			body: `Are you sure you wish to delete ${user.data.firstName} ${user.data.lastName} (${user.data.email})?`,
			response: (confirmed: boolean) => {
				if (confirmed) removeUser(user.id);
			}
		});
	}

	async function removeUser(id: string) {
		const response = await fetch(`/api/user/${id}`, {
			method: 'DELETE'
		});
		if (response.ok) {
			successToast('User Successfully Removed.', toastStore);
			refresh();
		} else {
			errorToast('Error removing user.', toastStore);
		}
	}
</script>

<PageBody>
	<PageHeader title="Users" subtitle="Tenants and admins with an account.">
		<button
			data-needs-hydration
			type="button"
			onclick={() => modalStore.trigger(emailModal)}
			class="btn preset-filled-primary-500"
			><IconUserPlus class="size-5" aria-hidden="true" />Add User</button
		>
	</PageHeader>
	<Card>
		<UsersListView users={data.users}>
			{#snippet actions(user)}
				<RowMenu
					label="Actions for {labels.get(user.id)}"
					actions={[
						{
							label: 'View More',
							icon: IconUserShare,
							run: () => viewUserInfoModal(user, modalStore)
						},
						{ label: 'Delete', icon: IconUserMinus, danger: true, run: () => confirmModal(user) }
					]}
				/>
			{/snippet}
			{#snippet empty()}
				<EmptyState icon={IconUsers} title="No users yet">
					Add a user to send them a welcome email with a link to set their password.
				</EmptyState>
			{/snippet}
		</UsersListView>
	</Card>
</PageBody>
