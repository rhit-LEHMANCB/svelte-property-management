<script lang="ts">
	import { IconCheck, IconClipboardCheck, IconTool } from '@tabler/icons-svelte';
	import type { PageData } from './$types';
	import { getModalStore, getToastStore } from '$lib/ui';
	import type { MaintenanceRequest } from '../../../../app';
	import { errorToast, successToast } from '$lib/Hooks/toasts';
	import { refresh } from '$lib/Hooks/refresh';
	import { serverProblem } from '$lib/forms/serverProblem';
	import DataList, { type DataColumn } from '$lib/Components/DataList/DataList.svelte';
	import EmptyState from '$lib/Components/DataList/EmptyState.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import Card from '$lib/Components/Shell/Card.svelte';
	import { Tabs } from '@skeletonlabs/skeleton-svelte';
	import { formatDateTime } from '$lib/Components/DataList/format';

	let { data }: { data: PageData } = $props();

	// Open or Closed requests; only the selected list is rendered.
	let tab = $state('open');

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	const openColumns: DataColumn<MaintenanceRequest>[] = [
		{ id: 'subject', label: 'Subject', sort: (r) => r.subject },
		{ id: 'opened', label: 'Opened', sort: (r) => r.dateAdded },
		{ id: 'submitter', label: 'Submitted by', sort: (r) => r.submitter },
		{ id: 'address', label: 'Address', sort: (r) => r.propertyAddress },
		{ id: 'description', label: 'Description' },
		{ id: 'actions', label: 'Actions', srOnly: true, class: 'text-right' }
	];

	const closedColumns: DataColumn<MaintenanceRequest>[] = [
		{ id: 'subject', label: 'Subject', sort: (r) => r.subject },
		{ id: 'closed', label: 'Closed', sort: (r) => r.dateClosed },
		{ id: 'submitter', label: 'Submitted by', sort: (r) => r.submitter },
		{ id: 'address', label: 'Address', sort: (r) => r.propertyAddress },
		{ id: 'workDone', label: 'Work done' }
	];

	const searchText = (r: MaintenanceRequest) =>
		`${r.subject} ${r.submitter} ${r.propertyAddress} ${r.description ?? ''} ${r.workDone ?? ''}`;

	function confirmModal(request: MaintenanceRequest) {
		modalStore.trigger({
			type: 'prompt',
			title: 'Close Maintenance Request',
			body: `Please provide the work you completed to close this maintenance request.${
				request.emailsSubmitter
					? ' It is emailed to the tenant who sent the request, if they still have an account.'
					: ''
			}`,
			response: (workDone: string) => {
				if (workDone) closeRequest(workDone, request.id);
			}
		});
	}

	async function closeRequest(workDone: string, id: string) {
		const response = await fetch(`/api/request/${id}/close`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ workDone })
		});
		const body = await response.json().catch(() => null);
		if (response.ok) {
			successToast('Successfully closed request.', toastStore);
			if (body?.emailFailed)
				errorToast('The request is closed, but the tenant could not be emailed.', toastStore);
		} else {
			errorToast(
				serverProblem(body, 'The request could not be closed. Please try again.'),
				toastStore
			);
		}
		// After a refusal too: another admin may have closed or removed it.
		refresh();
	}
</script>

{#snippet addressLink(request: MaintenanceRequest)}
	<a class="anchor" href={`/admin/properties/${request.propertyId}/edit`}
		>{request.propertyAddress}</a
	>
{/snippet}

<PageBody>
	<PageHeader title="Maintenance" subtitle="Requests from tenants across all properties." />
	<Card title="Requests">
		<Tabs value={tab} onValueChange={(details) => (tab = details.value)}>
			<Tabs.List class="border-surface-200-800 border-b">
				<Tabs.Trigger value="open" class="btn hover:preset-tonal"
					>Open ({data.openMaintenanceRequests.length})</Tabs.Trigger
				>
				<Tabs.Trigger value="closed" class="btn hover:preset-tonal"
					>Closed ({data.closedMaintenanceRequests.length})</Tabs.Trigger
				>
				<Tabs.Indicator class="bg-primary-500 h-0.5" />
			</Tabs.List>
			<Tabs.Content value="open" class="pt-4">
				{#if tab === 'open'}
					<DataList
						label="open maintenance requests"
						items={data.openMaintenanceRequests}
						key={(r) => r.id}
						columns={openColumns}
						sortBy="opened"
						sortDirection="desc"
						{searchText}
					>
						{#snippet cell(request, column)}
							{#if column.id === 'subject'}
								<strong>{request.subject}</strong>
							{:else if column.id === 'opened'}
								{formatDateTime(request.dateAdded)}
							{:else if column.id === 'submitter'}
								{request.submitter}
							{:else if column.id === 'address'}
								{@render addressLink(request)}
							{:else if column.id === 'description'}
								<span class="whitespace-pre-line">{request.description}</span>
							{:else if column.id === 'actions'}
								<div class="flex justify-end">
									<button
										data-needs-hydration
										type="button"
										class="btn btn-sm preset-filled-primary-500"
										aria-label="Close request {request.subject}"
										onclick={() => confirmModal(request)}
										><IconCheck class="size-4" aria-hidden="true" />Close</button
									>
								</div>
							{/if}
						{/snippet}
						{#snippet empty()}
							<EmptyState icon={IconClipboardCheck} title="No open maintenance requests">
								New requests from tenants appear here.
							</EmptyState>
						{/snippet}
					</DataList>
				{/if}
			</Tabs.Content>
			<Tabs.Content value="closed" class="pt-4">
				{#if tab === 'closed'}
					<DataList
						label="closed maintenance requests"
						items={data.closedMaintenanceRequests}
						key={(r) => r.id}
						columns={closedColumns}
						sortBy="closed"
						sortDirection="desc"
						{searchText}
					>
						{#snippet cell(request, column)}
							{#if column.id === 'subject'}
								<strong>{request.subject}</strong>
							{:else if column.id === 'closed'}
								{formatDateTime(request.dateClosed)}
							{:else if column.id === 'submitter'}
								{request.submitter}
							{:else if column.id === 'address'}
								{@render addressLink(request)}
							{:else if column.id === 'workDone'}
								<span class="whitespace-pre-line">{request.workDone ?? ''}</span>
							{/if}
						{/snippet}
						{#snippet empty()}
							<EmptyState icon={IconTool} title="No closed maintenance requests" />
						{/snippet}
					</DataList>
				{/if}
			</Tabs.Content>
		</Tabs>
	</Card>
</PageBody>
