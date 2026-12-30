import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFailed } from '$lib/forms/saveFailed';

afterEach(() => vi.restoreAllMocks());

describe('saveFailed', () => {
	it('shows the problem with what to do, and logs the cause', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const show = vi.fn();
		const cause = new TypeError('Failed to fetch');

		saveFailed('The lease could not be saved.', show)({ result: { error: cause } });

		expect(show).toHaveBeenCalledWith('The lease could not be saved. Please try again.');
		expect(log).toHaveBeenCalledWith('The lease could not be saved.', cause);
	});
});
