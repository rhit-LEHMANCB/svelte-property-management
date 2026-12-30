<script lang="ts">
	import { page } from '$app/state';
	import AuthCard from '$lib/Components/Shell/AuthCard.svelte';
	import PageTitle from '$lib/Components/Shell/PageTitle.svelte';

	const badLink = $derived(page.status === 400);
	const title = $derived(badLink ? 'This reset link does not work' : 'Something went wrong');
</script>

<PageTitle {title} />

<!-- Mostly reached from an old or cut-off reset email, so it leads to a new link. -->
<div class="flex h-full items-center justify-center overflow-y-auto p-4">
	<AuthCard>
		<div class="space-y-4">
			<p class="opacity-80">Lehman Family LLC</p>
			<h1 class="h3">{title}</h1>
			<p>
				{badLink
					? 'It may be incomplete. Open the link in your email again, or ask for a new one.'
					: 'Please open the link in your email again, or ask for a new one.'}
			</p>
			<a class="btn preset-filled-primary-500 w-full" href="/forgot">Request a new link</a>
			<p class="text-center text-sm">
				<a href="/signin" class="underline underline-offset-2">Back to sign in</a>
			</p>
		</div>
	</AuthCard>
</div>
