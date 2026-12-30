// Sets up the email alert for a daily billing job that does not run or does not finish.
// Usage: npm run billing-alert -- --project=<id> --email=<address>. See README.md, "Daily billing job".
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { setupBillingAlert } from './billing-alert/setup';

const USAGE = `Usage: npm run billing-alert -- --project=<project-id> --email=<address> [--dry-run]

Creates the alert, or updates it if it exists (for example to change the address).

  --project   Google Cloud project that holds the daily-billing scheduler job.
  --email     Who is emailed.
  --dry-run   Print what would change without writing anything.
  --help      Show this message.

Uses the account signed in to gcloud, which must be allowed to edit logging metrics and alerting.`;

async function main() {
	const { values } = parseArgs({
		options: {
			project: { type: 'string' },
			email: { type: 'string' },
			'dry-run': { type: 'boolean', default: false },
			help: { type: 'boolean', default: false }
		}
	});
	if (values.help) {
		console.log(USAGE);
		return;
	}
	const { project, email } = values;
	if (!project || !/^[a-z][a-z0-9-]+$/.test(project)) {
		throw new Error(`--project must be a project id.\n\n${USAGE}`);
	}
	if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) {
		throw new Error(`--email must be an email address.\n\n${USAGE}`);
	}

	// execSync goes through a shell, which finds gcloud.cmd on Windows.
	const token = execSync('gcloud auth print-access-token', {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	}).trim();
	await setupBillingAlert({ projectId: project, email, token, dryRun: values['dry-run'] });
	console.log(
		values['dry-run'] ? 'Dry run: nothing was changed.' : `Alert is set up in ${project}.`
	);
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : err);
	process.exit(1);
});
