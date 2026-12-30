/**
 * What to show after a request the server refused: its own message, or `fallback` when there is none.
 * "Internal Error" is all SvelteKit says about a crash, so it counts as none.
 */
export function serverProblem(body: unknown, fallback: string): string {
	const message = (body as { message?: unknown } | null | undefined)?.message;
	return typeof message === 'string' && message && message !== 'Internal Error'
		? message
		: fallback;
}
