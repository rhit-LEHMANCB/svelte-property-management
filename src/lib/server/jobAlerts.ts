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

/** A problem an admin was not emailed, kept until they are. No email: no admin could be looked up. */
type Unsent = { email: string | null; problem: string; date: string; repeatDays?: number };

/** The stored state of the reports. */
type Alerts = {
	/** A hash of each admin and problem to the day that admin was last emailed it. */
	reported?: Record<string, string>;
	unsent?: Unsent[];
};

/** How many unsent problems are kept, newest first, so a long email outage cannot outgrow the document. */
const MAX_UNSENT = 200;

const alertsRef = () => adminDB.collection('_jobs').doc('daily-alerts');

/** The same fault with another number of payments is still the same problem, not a new one. */
const withoutCount = (problem: string) => problem.replace(/\b\d+ payments?\b/, 'payments');
const isSame = (a: string, b: string) => withoutCount(a) === withoutCount(b);

const keyOf = (email: string, problem: string) =>
	createHash('sha256')
		.update(`${email}\n${withoutCount(problem)}`)
		.digest('hex')
		.slice(0, 32);

/**
 * Emails each admin the problems they were not emailed recently, and returns how many different
 * problems were sent. What could not be sent is kept and sent by the next run, even if the problem is
 * gone by then. Never throws: a run that did its work does not fail because its
 * report could not be sent. Called while the run holds the job's lock, so two runs cannot report at
 * once.
 */
export async function reportJobProblems(run: {
	date: string;
	errors: string[];
	warnings: string[];
}): Promise<number> {
	try {
		const stored = ((await alertsRef().get()).data() ?? {}) as Alerts;
		const kept = stored.unsent ?? [];
		if (run.errors.length + run.warnings.length + kept.length === 0) return 0;
		// Entries past the longest repeat no longer hold anything back.
		const reported = Object.fromEntries(
			Object.entries(stored.reported ?? {}).filter(
				([, day]) => addDays(day, WARNING_REPEAT_DAYS) > run.date
			)
		);
		const save = (unsent: Unsent[]) =>
			alertsRef().set({
				reported,
				unsent: unsent.sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_UNSENT)
			});
		let emails: string[] = [];
		try {
			emails = await adminEmails();
			if (emails.length === 0) throw new Error('no admin user has an email address');
		} catch (err) {
			console.error(`Could not report the daily job's problems: ${String(err)}`);
			const current = [
				...new Map([
					...run.warnings.map((problem) => [problem, WARNING_REPEAT_DAYS] as const),
					...run.errors.map((problem) => [problem, ERROR_REPEAT_DAYS] as const)
				])
			];
			await save([
				// One entry per problem, with the last day it came up.
				...kept.filter(
					(u) => u.email !== null || !current.some(([problem]) => isSame(problem, u.problem))
				),
				...current.map(([problem, repeatDays]) => ({
					email: null,
					problem,
					date: run.date,
					repeatDays
				}))
			]);
			return 0;
		}
		const sent = new Set<string>();
		const unsent: Unsent[] = [];
		for (const email of emails) {
			const isDue = (problem: string, repeatDays: number, date: string) => {
				const day = reported[keyOf(email, problem)];
				return !day || addDays(day, repeatDays) <= date;
			};
			const isNew = (repeatDays: number) => (problem: string) =>
				isDue(problem, repeatDays, run.date);
			const current = [
				...new Set([
					...run.errors.filter(isNew(ERROR_REPEAT_DAYS)),
					...run.warnings.filter(isNew(WARNING_REPEAT_DAYS))
				])
			];
			const earlier = kept
				.filter((u) => (u.email ?? email) === email && !current.some((p) => isSame(p, u.problem)))
				// Kept while nobody could be looked up: this admin may have been emailed it shortly before.
				.filter(
					(u) => u.email !== null || isDue(u.problem, u.repeatDays ?? WARNING_REPEAT_DAYS, u.date)
				)
				.filter((u, i, all) => all.findIndex((other) => isSame(other.problem, u.problem)) === i)
				.map((u) => ({ ...u, email }));
			if (current.length + earlier.length === 0) continue;
			const problems = [
				...current,
				...earlier.map((u) =>
					u.date === run.date ? u.problem : `${u.problem} (from the run on ${u.date})`
				)
			];
			const link = `${PUBLIC_FRONTEND_URL}/admin`;
			try {
				await sendEmail({
					to: email,
					...renderJobProblemsEmail({ date: run.date, problems, link })
				});
			} catch (err) {
				console.error(`Could not email an admin about the daily job: ${String(err)}`);
				unsent.push(
					...earlier,
					...current.map((problem) => ({
						email,
						problem,
						date: run.date,
						repeatDays: run.errors.includes(problem) ? ERROR_REPEAT_DAYS : WARNING_REPEAT_DAYS
					}))
				);
				continue;
			}
			for (const problem of [...current, ...earlier.map((u) => u.problem)]) {
				reported[keyOf(email, problem)] = run.date;
				sent.add(problem);
			}
		}
		await save(unsent);
		return sent.size;
	} catch (err) {
		console.error(`Could not report the daily job's problems: ${String(err)}`);
		return 0;
	}
}
