import { alertPolicy, emailChannel, LABELS, METRIC, successMetric } from './resources';

const MONITORING = 'https://monitoring.googleapis.com/v3';
const LOGGING = 'https://logging.googleapis.com/v2';

type Named = { name: string };

/**
 * Creates the billing alert in a project, or updates the one an earlier run created. With `dryRun` it
 * only reads, and reports what it would do.
 */
export async function setupBillingAlert(options: {
	projectId: string;
	email: string;
	token: string;
	dryRun?: boolean;
	fetch?: typeof fetch;
	log?: (line: string) => void;
}): Promise<void> {
	const { projectId, email, token, dryRun = false } = options;
	const doFetch = options.fetch ?? fetch;
	const log = options.log ?? console.log;
	const project = `projects/${projectId}`;

	async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
		const response = await doFetch(url, {
			method,
			headers: {
				authorization: `Bearer ${token}`,
				'content-type': 'application/json',
				'x-goog-user-project': projectId
			},
			...(body !== undefined && { body: JSON.stringify(body) })
		});
		if (!response.ok) {
			const text = await response.text().catch(() => '');
			throw new Error(
				`${method} ${url.split('?')[0]} failed (HTTP ${response.status}). ${text.slice(0, 500)}`
			);
		}
		return (await response.json()) as T;
	}

	/** The one resource an earlier run created. More than one is left for a person to sort out. */
	async function findOurs(collection: 'notificationChannels' | 'alertPolicies') {
		const filter = encodeURIComponent(`user_labels.managed_by="${LABELS.managed_by}"`);
		const found =
			(
				await call<Record<string, Named[] | undefined>>(
					'GET',
					`${MONITORING}/${project}/${collection}?filter=${filter}`
				)
			)[collection] ?? [];
		if (found.length > 1) {
			throw new Error(
				`${projectId} has ${found.length} ${collection} labelled ${LABELS.managed_by}. Delete the extra ones first.`
			);
		}
		return found[0]?.name;
	}

	async function save(
		collection: 'notificationChannels' | 'alertPolicies',
		existing: string | undefined,
		body: unknown
	) {
		log(`${dryRun ? 'Would ' : ''}${existing ? 'update' : 'create'} ${collection}`);
		if (dryRun) return existing ?? `${project}/${collection}/new`;
		const saved = existing
			? await call<Named>('PATCH', `${MONITORING}/${existing}`, body)
			: await call<Named>('POST', `${MONITORING}/${project}/${collection}`, body);
		return saved.name;
	}

	// Read both first, so a project in an unexpected state is refused before anything changes.
	const channel = await findOurs('notificationChannels');
	const policy = await findOurs('alertPolicies');

	log(`${dryRun ? 'Would ' : ''}create or update metric ${METRIC}`);
	if (!dryRun) await call('PUT', `${LOGGING}/${project}/metrics/${METRIC}`, successMetric());

	const channelName = await save('notificationChannels', channel, emailChannel(email));
	await save('alertPolicies', policy, alertPolicy(projectId, channelName));
}
