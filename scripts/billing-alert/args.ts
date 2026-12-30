import { parseArgs } from 'node:util';

export const USAGE = `Usage: npm run billing-alert -- --project=<project-id> --email=<address> [--dry-run]

Creates the alert, or updates it if it exists (for example to change the address).

  --project   Google Cloud project that holds the daily-billing scheduler job.
  --email     Who is emailed.
  --dry-run   Print what would change without writing anything.
  --help      Show this message.

Uses the account signed in to gcloud, which must be allowed to edit logging metrics and alerting.`;

/** The command's checked arguments, or null when help was asked for. Throws with the usage text. */
export function readArgs(args: string[]) {
	const { values } = parseArgs({
		args,
		options: {
			project: { type: 'string' },
			email: { type: 'string' },
			'dry-run': { type: 'boolean', default: false },
			help: { type: 'boolean', default: false }
		}
	});
	if (values.help) return null;
	const { project, email } = values;
	if (!project || !/^[a-z][a-z0-9-]+$/.test(project)) {
		throw new Error(`--project must be a project id.\n\n${USAGE}`);
	}
	if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) {
		throw new Error(`--email must be an email address.\n\n${USAGE}`);
	}
	return { projectId: project, email, dryRun: values['dry-run'] };
}
