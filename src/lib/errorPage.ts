/** What an error page says for a failed page load. */
export function describeError(status: number, message = ''): { title: string; text: string } {
	if (status === 404) {
		return {
			// The app's own messages name what is missing; SvelteKit's is for an unknown address.
			title: /^not found/i.test(message) || !message ? 'Page not found' : message,
			text: 'It may have been removed, or the address may be wrong.'
		};
	}
	if (status === 401 || status === 403) {
		return {
			title: 'You cannot open this page',
			text: 'Your account does not have access to it.'
		};
	}
	return { title: 'Something went wrong', text: 'Please try again in a moment.' };
}

/** Where an error page inside the app sends the user back to. */
export function wayBack(pathname: string, isAdmin: boolean): { href: string; label: string } {
	if (isAdmin && pathname.startsWith('/admin/properties/')) {
		return { href: '/admin/properties', label: 'Back to Properties' };
	}
	return { href: isAdmin ? '/admin' : '/', label: 'Back to the dashboard' };
}
