import { describe, expect, it } from 'vitest';
import { describeError, wayBack } from '$lib/errorPage';

describe('describeError', () => {
	it.each([
		[404, 'Property not found', 'Property not found'],
		[404, 'Not Found', 'Page not found'],
		[404, 'Not found: /nowhere', 'Page not found'],
		[404, '', 'Page not found'],
		[401, 'You must be an admin to do this.', 'You cannot open this page'],
		[403, 'Forbidden', 'You cannot open this page'],
		[500, 'Internal Error', 'Something went wrong'],
		// A server's own words about a crash are never shown.
		[500, '7 PERMISSION_DENIED: secret detail', 'Something went wrong']
	])('%i "%s" is titled "%s"', (status, message, title) => {
		const problem = describeError(status, message);
		expect(problem.title).toBe(title);
		expect(problem.text).not.toContain('secret');
	});
});

describe('wayBack', () => {
	it.each([
		['/admin/properties/x/edit', true, '/admin/properties'],
		['/admin/properties/x/leases/new', true, '/admin/properties'],
		['/admin/users', true, '/admin'],
		// A tenant is never sent to a page they cannot open.
		['/admin/properties/x/edit', false, '/'],
		['/payment', false, '/']
	])('%s (admin: %s) leads to %s', (path, isAdmin, href) => {
		expect(wayBack(path, isAdmin).href).toBe(href);
	});
});
