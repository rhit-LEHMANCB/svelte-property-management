<script lang="ts">
	let { title }: { title: string } = $props();
</script>

<!-- What the browser tab, history and screen readers call the page. -->
<svelte:head><title>{title} | Lehman Family LLC</title></svelte:head>
