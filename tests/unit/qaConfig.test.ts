// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import removeErrorContexts from '../qa-teardown';

describe('QA runs', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it('delete the files that can hold a typed password, and keep the screenshots', async () => {
		const outputDir = mkdtempSync(join(tmpdir(), 'qa-teardown-'));
		try {
			mkdirSync(join(outputDir, 'a-test'));
			const context = join(outputDir, 'a-test', 'error-context.md');
			const screenshot = join(outputDir, 'a-test', 'test-failed-1.png');
			writeFileSync(context, 'typed password');
			writeFileSync(screenshot, '');

			const missing = join(outputDir, 'none');
			await removeErrorContexts({
				projects: [{ outputDir: missing }, { outputDir }]
			} as FullConfig);

			expect(existsSync(context)).toBe(false);
			expect(existsSync(screenshot)).toBe(true);
		} finally {
			rmSync(outputDir, { recursive: true });
		}
	});

	it('trim the credentials and run the cleanup', async () => {
		// The developer's own .env.qa is not read here.
		vi.spyOn(process, 'loadEnvFile').mockImplementation(() => {});
		vi.stubEnv('PLAYWRIGHT_QA', '1');
		vi.stubEnv('BASE_URL', '');
		vi.stubEnv('QA_ADMIN_EMAIL', 'qa@example.com  ');
		vi.stubEnv('QA_TENANT_PASSWORD', ' secret ');

		const { default: config } = await import('../../playwright.config');

		expect(process.env.QA_ADMIN_EMAIL).toBe('qa@example.com');
		expect(process.env.QA_TENANT_PASSWORD).toBe('secret');
		expect(config.globalTeardown).toBe('./tests/qa-teardown.ts');
	});
});
