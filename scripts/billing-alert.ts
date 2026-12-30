// Sets up the email alert for a daily billing job that does not run or does not finish.
// Usage: npm run billing-alert -- --project=<id> --email=<address>. See README.md, "Daily billing job".
import { execSync } from 'node:child_process';
import { readArgs, USAGE } from './billing-alert/args';
import { setupBillingAlert } from './billing-alert/setup';

async function main() {
	const options = readArgs(process.argv.slice(2));
	if (!options) {
		console.log(USAGE);
		return;
	}

	// execSync goes through a shell, which finds gcloud.cmd on Windows.
	const token = execSync('gcloud auth print-access-token', {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	}).trim();
	await setupBillingAlert({ ...options, token });
	console.log(
		options.dryRun ? 'Dry run: nothing was changed.' : `Alert is set up in ${options.projectId}.`
	);
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : err);
	process.exit(1);
});
