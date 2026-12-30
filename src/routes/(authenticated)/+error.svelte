<script lang="ts">
	import { page } from '$app/state';
	import { describeError, wayBack } from '$lib/errorPage';
	import Card from '$lib/Components/Shell/Card.svelte';
	import PageBody from '$lib/Components/Shell/PageBody.svelte';
	import PageHeader from '$lib/Components/Shell/PageHeader.svelte';

	const problem = $derived(describeError(page.status, page.error?.message));
	const back = $derived(wayBack(page.url.pathname, page.data.user?.permissions === 'admin'));
</script>

<!-- A signed-in page that could not be loaded, inside the app's own layout. -->
<PageBody>
	<PageHeader title={problem.title} />
	<Card>
		<p>{problem.text}</p>
		<a class="btn preset-filled-primary-500 self-start" href={back.href}>{back.label}</a>
	</Card>
</PageBody>
