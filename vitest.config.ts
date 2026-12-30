import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// Deliberately does not use the SvelteKit plugin: the unit and handler tests only
// need the aliases below, which keeps them independent of the SvelteKit version.
// The plain Svelte plugin lets component tests render .svelte files with svelte/server.
export default defineConfig({
	plugins: [svelte()],
	resolve: {
		// sveltekit-superforms exposes its server entry only under the `svelte` condition.
		conditions: ['svelte'],
		alias: [
			{ find: '$env/static/private', replacement: path('./tests/fixtures/env-private.ts') },
			{ find: '$env/static/public', replacement: path('./tests/fixtures/env-public.ts') },
			{ find: '$app/server', replacement: path('./tests/fixtures/app-server.ts') },
			{
				find: /^\$app\/(environment|forms|navigation|state|stores)$/,
				replacement: path('./tests/fixtures/app-client.ts')
			},
			{ find: /^\$lib\/(.*)$/, replacement: path('./src/lib') + '/$1' },
			{ find: '$lib', replacement: path('./src/lib') }
		]
	},
	test: {
		environment: 'node',
		include: ['tests/unit/**/*.test.ts', 'tests/handlers/**/*.test.ts'],
		server: { deps: { inline: ['sveltekit-superforms'] } },
		setupFiles: ['./tests/helpers/setup.ts']
	}
});
