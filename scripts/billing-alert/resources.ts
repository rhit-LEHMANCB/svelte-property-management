// What the billing alert consists of in one Google Cloud project: a log-based metric that counts
// successful runs, an email channel, and a policy that opens an incident when no run succeeded.

/** Finds our own policy and channel again, so running the setup twice changes them in place. */
export const LABELS = { managed_by: 'billing-alert-script' };
export const METRIC = 'daily_billing_success';
const JOB = 'daily-billing';

/**
 * Hours (UTC) in which the day's run is due, so its outcome is not known yet. 6:00 in Indianapolis is
 * 10:00 UTC in summer and 11:00 in winter, and four 10-minute attempts take about 45 minutes at most.
 * Skipping both hours all year also keeps the 25 hours between runs in November from raising an alarm.
 */
const DUE_FROM = 10;
const DUE_UNTIL = 12;

/** Counts the scheduler's finished attempts that the site answered with 200. */
export function successMetric() {
	return {
		name: METRIC,
		description: 'Daily billing runs that finished without errors.',
		filter: [
			'resource.type="cloud_scheduler_job"',
			`resource.labels.job_id="${JOB}"`,
			'jsonPayload."@type"="type.googleapis.com/google.cloud.scheduler.logging.AttemptFinished"',
			'httpRequest.status=200'
		].join(' AND '),
		metricDescriptor: { metricKind: 'DELTA', valueType: 'INT64' }
	};
}

/**
 * Yields a value (the alarm) unless a run succeeded in the last 24 hours or one is due right now. A
 * metric with no data at all, as when the job never ran, raises the alarm too.
 */
export function alertQuery() {
	const series = `logging_googleapis_com:user_${METRIC}{monitored_resource="cloud_scheduler_job"}`;
	return (
		`vector(1) unless on() (sum(increase(${series}[24h])) > 0)` +
		` unless on() (hour() >= ${DUE_FROM} < ${DUE_UNTIL})`
	);
}

export function emailChannel(email: string) {
	return {
		type: 'email',
		displayName: 'Billing job alerts',
		labels: { email_address: email },
		userLabels: LABELS,
		enabled: true
	};
}

export function alertPolicy(projectId: string, channelName: string) {
	return {
		displayName: 'Daily billing job has not succeeded',
		userLabels: LABELS,
		severity: 'CRITICAL',
		enabled: true,
		combiner: 'OR',
		conditions: [
			{
				displayName: 'No successful daily billing run in the last day',
				conditionPrometheusQueryLanguage: {
					query: alertQuery(),
					// Leaves time for the log entry of a late success to reach the metric.
					duration: '300s',
					evaluationInterval: '60s',
					// The metric has no data until the first successful run after setup.
					disableMetricValidation: true
				}
			}
		],
		notificationChannels: [channelName],
		// Only "opened": the incident closes while a run is due, which does not mean it was solved. It
		// opens again if that run fails too, so a lasting problem is emailed once a day.
		alertStrategy: { notificationPrompts: ['OPENED'] },
		documentation: {
			mimeType: 'text/markdown',
			subject: `Lehman Family LLC: the daily billing job has not succeeded (${projectId})`,
			content: [
				`The daily billing job in **${projectId}** has not finished successfully in the last day.`,
				'Until it does, some or all autopay charges, reminders and late fees may be missing.',
				'',
				'The job may be paused or deleted, have failed on every attempt, or have stopped before the end.',
				'Fixing it needs access to this Google Cloud project.',
				'',
				`1. Open the job: https://console.cloud.google.com/cloudscheduler?project=${projectId}`,
				'2. If **daily-billing** is not listed, create it again (README, "Daily billing job", step 2). If it is paused, resume it.',
				'3. If it failed, choose **View logs** in its menu, and look for an email titled "Daily billing job: … attention", which lists the errors.',
				'4. Once fixed, choose **Force run** in the same menu. A run started from the site does not clear this alert.',
				'',
				'Running it again is safe: nothing is charged or sent twice.',
				'',
				'This email repeats daily until a run succeeds. Google closes the incident for two hours each morning while the next run is due, so a closed incident does not mean the problem is solved.'
			].join('\n')
		}
	};
}
