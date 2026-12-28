<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		tone,
		urgent = false,
		class: className = '',
		children
	}: {
		tone: 'warning' | 'error' | 'info';
		/** Announce at once, for a warning that stopped what the user was doing. */
		urgent?: boolean;
		/** Layout classes only; the padding is the notice's own. */
		class?: string;
		children: Snippet;
	} = $props();

	// Not Skeleton's preset-tonal-*: its light/dark pairs are worked out on <html>, above the theme on
	// <body>, so they come out grey.
	const preset = {
		warning: 'bg-warning-50 text-warning-950 dark:bg-warning-950 dark:text-warning-50',
		error: 'bg-error-50 text-error-950 dark:bg-error-950 dark:text-error-50',
		info: 'bg-primary-50 text-primary-950 dark:bg-primary-950 dark:text-primary-50'
	};
</script>

<!-- Errors interrupt (alert); warnings and information wait their turn (status) unless urgent. -->
<div
	class="card {preset[tone]} space-y-2 p-4 {className}"
	role={tone === 'error' || urgent ? 'alert' : 'status'}
	data-notice={tone}
>
	{@render children()}
</div>
