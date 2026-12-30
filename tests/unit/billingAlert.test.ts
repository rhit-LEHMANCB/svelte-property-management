import { describe, expect, it } from 'vitest';
import { readArgs } from '../../scripts/billing-alert/args';
import { alertPolicy, alertQuery, successMetric } from '../../scripts/billing-alert/resources';
import { setupBillingAlert } from '../../scripts/billing-alert/setup';

// billing-jobs: A missed run reaches a person. Google evaluates the policy itself, so these tests cover
// what is sent to it; the query was checked against the dev project's own scheduler logs.

const CHANNELS = '/v3/projects/p/notificationChannels';
const POLICIES = '/v3/projects/p/alertPolicies';

/** An in-memory stand-in for the two Google APIs that records every write. */
function fakeGoogle(existing: { channels?: string[]; policies?: string[]; failOn?: string } = {}) {
	const writes: { method: string; path: string; body: Record<string, unknown> }[] = [];
	const doFetch = (async (input: string, init: RequestInit) => {
		const { pathname } = new URL(input);
		if (existing.failOn && pathname.includes(existing.failOn)) {
			return new Response('PERMISSION_DENIED', { status: 403 });
		}
		if (init.method === 'GET') {
			const named = (names: string[] = []) => names.map((name) => ({ name }));
			if (pathname === CHANNELS)
				return Response.json({ notificationChannels: named(existing.channels) });
			// Google leaves the key out when the list is empty.
			return Response.json(existing.policies ? { alertPolicies: named(existing.policies) } : {});
		}
		writes.push({ method: init.method!, path: pathname, body: JSON.parse(String(init.body)) });
		return Response.json({
			name: init.method === 'POST' ? `${pathname.slice(4)}/created` : pathname.slice(4)
		});
	}) as unknown as typeof fetch;
	return { writes, doFetch };
}

const setup = (google: ReturnType<typeof fakeGoogle>, extra: { dryRun?: boolean } = {}) =>
	setupBillingAlert({
		projectId: 'p',
		email: 'owner@example.com',
		token: 't',
		fetch: google.doFetch,
		log: () => {},
		...extra
	});

describe('billing alert resources', () => {
	it('counts only finished attempts that were answered with 200', () => {
		const { filter } = successMetric();
		expect(filter).toContain('resource.labels.job_id="daily-billing"');
		expect(filter).toContain('AttemptFinished');
		expect(filter).toContain('httpRequest.status=200');
	});

	it('raises the alarm without a success in 24 hours, except while a run is due', () => {
		expect(alertQuery()).toBe(
			'vector(1) unless on() (sum(increase(logging_googleapis_com:user_daily_billing_success' +
				'{monitored_resource="cloud_scheduler_job"}[24h])) > 0) unless on() (hour() >= 10 < 12)'
		);
	});

	it('covers the scheduled hour in summer and winter, with an hour for the retries', () => {
		const [, from, until] = /hour\(\) >= (\d+) < (\d+)/.exec(alertQuery())!.map(Number);
		const localHour = (iso: string) =>
			Number(
				new Intl.DateTimeFormat('en-US', {
					timeZone: 'America/Indiana/Indianapolis',
					hour: 'numeric',
					hourCycle: 'h23'
				}).format(new Date(iso))
			);
		const dueHours = ['2027-01-15', '2027-07-15'].map((day) =>
			[...Array(24).keys()].find(
				(hour) => localHour(`${day}T${String(hour).padStart(2, '0')}:00:00Z`) === 6
			)
		);
		expect(Math.min(...dueHours.map(Number))).toBe(from);
		expect(Math.max(...dueHours.map(Number)) + 1).toBe(until);
	});

	it('emails when an incident opens, naming the company and the project', () => {
		const policy = alertPolicy('p', 'projects/p/notificationChannels/1');
		expect(policy.alertStrategy.notificationPrompts).toEqual(['OPENED']);
		expect(policy.documentation.subject).toBe(
			'Lehman Family LLC: the daily billing job has not succeeded (p)'
		);
	});
});

describe('readArgs', () => {
	const good = ['--project=lehman-realty-dev', '--email=owner@example.com'];

	it('reads the project, the address and the dry run flag', () => {
		expect(readArgs(good)).toEqual({
			projectId: 'lehman-realty-dev',
			email: 'owner@example.com',
			dryRun: false
		});
		expect(readArgs([...good, '--dry-run'])).toMatchObject({ dryRun: true });
		expect(readArgs(['--help'])).toBeNull();
	});

	it.each([
		['no project', [good[1]], '--project'],
		['a project that is not an id', ['--project=a/b', good[1]], '--project'],
		['no email', [good[0]], '--email'],
		['an email that is not an address', [good[0], '--email=owner'], '--email']
	])('refuses %s', (_name, args, message) => {
		expect(() => readArgs(args)).toThrow(message);
	});
});

describe('setupBillingAlert', () => {
	it('creates the metric, the channel and a policy that uses the channel', async () => {
		const google = fakeGoogle();
		await setup(google);
		expect(google.writes.map(({ method, path }) => `${method} ${path}`)).toEqual([
			'PUT /v2/projects/p/metrics/daily_billing_success',
			`POST ${CHANNELS}`,
			`POST ${POLICIES}`
		]);
		expect(google.writes[1].body).toMatchObject({
			type: 'email',
			labels: { email_address: 'owner@example.com' }
		});
		expect(google.writes[2].body).toMatchObject({
			notificationChannels: ['projects/p/notificationChannels/created']
		});
	});

	it('updates what an earlier run created instead of adding a second alert', async () => {
		const google = fakeGoogle({
			channels: ['projects/p/notificationChannels/1'],
			policies: ['projects/p/alertPolicies/2']
		});
		await setup(google);
		expect(google.writes.map(({ method, path }) => `${method} ${path}`)).toEqual([
			'PUT /v2/projects/p/metrics/daily_billing_success',
			`PATCH ${CHANNELS}/1`,
			`PATCH ${POLICIES}/2`
		]);
		expect(google.writes[2].body).toMatchObject({
			notificationChannels: ['projects/p/notificationChannels/1']
		});
	});

	it('writes nothing on a dry run', async () => {
		const google = fakeGoogle();
		await setup(google, { dryRun: true });
		expect(google.writes).toEqual([]);
	});

	it('writes nothing when it finds more than one of its own policies', async () => {
		const google = fakeGoogle({ policies: ['a', 'b'] });
		await expect(setup(google)).rejects.toThrow('2 alertPolicies');
		expect(google.writes).toEqual([]);
	});

	it('stops with the reason when Google refuses a call', async () => {
		const google = fakeGoogle({ failOn: '/metrics/' });
		await expect(setup(google)).rejects.toThrow(/HTTP 403.*PERMISSION_DENIED/);
		expect(google.writes).toEqual([]);
	});
});
