/**
 * A superform `onError`: the save got no answer from the server, or an unexpected one. By default that
 * only reaches the console. `show` puts the text in the form's message; what was typed stays filled in.
 */
export function saveFailed(problem: string, show: (text: string) => void) {
	return ({ result }: { result: { error: unknown } }) => {
		console.error(problem, result.error);
		show(`${problem} Please try again.`);
	};
}
