import { createHash } from 'node:crypto';
import { PUBLIC_FRONTEND_URL } from '$env/static/public';
import { adminDB } from './admin';
import { adminEmails } from './adminEmails';
import { addDays } from './billing';
import { sendEmail } from './email';
import { renderJobProblemsEmail } from './email-templates';

/**
 * Tells the admins what a daily run could not do. A problem that stays the same is not emailed on
 * every run: errors (retried by the scheduler within minutes) at most once a day, warnings, which
 * stay until someone acts, once a week.
 */

const ERROR_REPEAT_DAYS = 1;
const WARNING_REPEAT_DAYS = 7;

/** `reported`: a hash of each admin and problem to the day that admin was last emailed it. */
const alertsRef = () => adminDB.collection('_jobs').doc('daily-alerts');

const keyOf = (email: string, problem: string) =>
	createHash('sha256').update(`${email}\n${problem}`).digest('hex').slice(0, 32);

/**
 * Emails each admin the problems they were not emailed recently, and returns how many different
 * problems were sent. An admin whose email fails is tried again on the next run. Never throws: a run that did its work does not fail because its report could not be sent. Called while
 * the run holds the job's lock, so two runs cannot report at once.
 */
export async function reportJobProblems(run: {
	date: string;
	errors: string[];
	warnings: string[];
}): Promise<number> {
	try {
		if (run.errors.length + run.warnings.length === 0) return 0;
		const stored = (await alertsRef().get()).data() as
			{ reported?: Record<string, string> } | undefined;
		// Entries past the longest repeat no longer hold anything back.
		const reported = Object.fromEntries(
			Object.entries(stored?.reported ?? {}).filter(
				([, day]) => addDays(day, WARNING_REPEAT_DAYS) > run.date
			)
		);
		const emails = await adminEmails();
		if (emails.length === 0) throw new Error('no admin user has an email address');
		const sent = new Set<string>();
		for (const email of emails) {
			const isNew = (repeatDays: number) => (problem: string) => {
				const day = reported[keyOf(email, problem)];
				return !day || addDays(day, repeatDays) <= run.date;
			};
			const problems = [
				...new Set([
					...run.errors.filter(isNew(ERROR_REPEAT_DAYS)),
					...run.warnings.filter(isNew(WARNING_REPEAT_DAYS))
				])
			];
			if (problems.length === 0) continue;
			const link = `${PUBLIC_FRONTEND_URL}/admin`;
			try {
				await sendEmail({
					to: email,
					...renderJobProblemsEmail({ date: run.date, problems, link })
				});
			} catch (err) {
				console.error(`Could not email an admin about the daily job: ${String(err)}`);
				continue;
			}
			for (const problem of problems) {
				reported[keyOf(email, problem)] = run.date;
				sent.add(problem);
			}
		}
		if (sent.size > 0) await alertsRef().set({ reported });
		return sent.size;
	} catch (err) {
		console.error(`Could not report the daily job's problems: ${String(err)}`);
		return 0;
	}
}
