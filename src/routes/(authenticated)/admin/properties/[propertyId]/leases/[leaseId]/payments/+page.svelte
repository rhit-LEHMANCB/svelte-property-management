<script lang="ts">
	import type { PageData } from './$types';
	import { IconCash } from '@tabler/icons-svelte';
	import EmptyState from '$lib/Components/DataList/EmptyState.svelte';
	import LeaseBalance from '$lib/Components/Leases/LeaseBalance.svelte';
	import PaymentHistory from '$lib/Components/Payments/PaymentHistory.svelte';
	import RecordPaymentDialog from '$lib/Components/Payments/RecordPaymentDialog.svelte';
	import VoidPaymentDialog from '$lib/Components/Payments/VoidPaymentDialog.svelte';
	import Card from '$lib/Components/Shell/Card.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';
	import { listNames, type AdminPayment } from '$lib/paymentTypes';
	import { getModalStore } from '$lib/ui';

	let { data }: { data: PageData } = $props();

	const modalStore = getModalStore();
	const lease = $derived(data.lease);
	const tenantNames = $derived(lease.tenants.map((tenant) => tenant.name));
	const subtitle = $derived(
		[
			data.property.address,
			`${lease.startDate} to ${lease.endDate ?? 'month to month'}`,
			listNames(tenantNames) || 'No tenants'
		].join('. ')
	);

	const recordPayment = () =>
		modalStore.trigger({
			type: 'component',
			component: {
				ref: RecordPaymentDialog,
				props: { leaseId: lease.id, address: data.property.address, tenants: lease.tenants }
			}
		});
	const voidPayment = (payment: AdminPayment) =>
		modalStore.trigger({
			type: 'component',
			component: { ref: VoidPaymentDialog, props: { leaseId: lease.id, payment, tenantNames } }
		});
</script>

<PageBody>
	<PageHeader
		title="Lease payments"
		breadcrumbs={[
			{ label: 'Properties', href: '/admin/properties' },
			{ label: data.property.title, href: `/admin/properties/${data.property.id}/edit?tab=leases` },
			{ label: 'Lease payments' }
		]}
		{subtitle}
	>
		<button data-needs-hydration class="btn preset-filled-primary-500" onclick={recordPayment}
			>Record payment</button
		>
	</PageHeader>
	<Card as="section" title="Balance">
		<LeaseBalance billing={data.billing} />
	</Card>
	<Card as="section" title="Payment history">
		{#if data.payments.length === 0}
			<EmptyState icon={IconCash} title="No payments yet">
				Online payments appear here on their own. Record checks and cash with "Record payment".
			</EmptyState>
		{:else}
			<PaymentHistory payments={data.payments} onVoid={voidPayment} />
		{/if}
	</Card>
</PageBody>
