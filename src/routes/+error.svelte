<script lang="ts">
	import { page } from '$app/state';
	import { describeError } from '$lib/errorPage';
	import AuthCard from '$lib/Components/Shell/AuthCard.svelte';
	import PageTitle from '$lib/Components/Shell/PageTitle.svelte';

	const problem = $derived(describeError(page.status, page.error?.message));
	// Outside the app's layout a 401 means the account itself could not be read: home would fail again.
	const back = $derived(
		page.status === 401
			? { href: '/signin', label: 'Go to sign in' }
			: { href: '/', label: 'Go to the home page' }
	);
</script>

<PageTitle title={problem.title} />

<!-- Everything the signed-in layout cannot show: an unknown address, or the layout itself failing. -->
<div class="flex h-full items-center justify-center overflow-y-auto p-4">
	<AuthCard>
		<div class="space-y-4">
			<p class="opacity-80">Lehman Family LLC</p>
			<h1 class="h3">{problem.title}</h1>
			<p>{problem.text}</p>
			<a class="btn preset-filled-primary-500 w-full" href={back.href}>{back.label}</a>
		</div>
	</AuthCard>
</div>
