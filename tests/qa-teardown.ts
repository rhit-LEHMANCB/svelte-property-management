import { readdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { FullConfig } from '@playwright/test';

/**
 * Deletes what a QA run saved about its failed tests as text. Playwright writes an error-context.md
 * for each, which can hold the page with the password typed into it, and has no setting against it.
 */
export default async function removeErrorContexts(config: FullConfig) {
	for (const { outputDir } of config.projects) {
		const files = await readdir(outputDir, { recursive: true }).catch((err) => {
			// No folder: nothing failed.
			if (err.code === 'ENOENT') return [];
			throw err;
		});
		for (const file of files) {
			if (basename(file) === 'error-context.md') await rm(join(outputDir, file));
		}
	}
}
