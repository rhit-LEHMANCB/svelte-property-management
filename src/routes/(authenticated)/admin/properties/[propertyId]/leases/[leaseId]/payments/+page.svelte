<script lang="ts">
	import type { PageData } from './$types';
	import LeaseBalance from '$lib/Components/Leases/LeaseBalance.svelte';
	import PaymentHistory from '$lib/Components/Payments/PaymentHistory.svelte';
	import RecordPaymentDialog from '$lib/Components/Payments/RecordPaymentDialog.svelte';
	import VoidPaymentDialog from '$lib/Components/Payments/VoidPaymentDialog.svelte';
	import Card from '$lib/Components/Shell/Card.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';
	import { listNames, type AdminPayment } from '$lib/paymentTypes';
	import { adminLabels } from '$lib/tenantName';
	import { getModalStore } from '$lib/ui';

	let { data }: { data: PageData } = $props();

	const modalStore = getModalStore();
	const lease = $derived(data.lease);
	const tenantNames = $derived(adminLabels(lease.tenants));
	const tenants = $derived(lease.tenants.map(({ id }, i) => ({ id, name: tenantNames[i] })));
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
				props: { leaseId: lease.id, address: data.property.address, tenants }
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
			<div class="space-y-1 p-8 text-center">
				<p class="font-bold">No payments yet</p>
				<p class="opacity-80">
					Online payments appear here on their own. Record checks and cash with "Record payment".
				</p>
			</div>
		{:else}
			<PaymentHistory payments={data.payments} onVoid={voidPayment} />
		{/if}
	</Card>
</PageBody>
