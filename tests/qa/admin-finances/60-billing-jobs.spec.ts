import { test } from '@playwright/test';

// All of these need a run of the daily job, which QA must not trigger on the shared dev site.
for (const name of [
	'Month in progress',
	'Finished month',
	'Leases cannot be read',
	'Snapshot cannot be saved',
	'Unusable lease',
	'Stripe refuses the lookups',
	'Another payment the next day',
	'Slow Stripe'
])
	test.skip(name, () => {});
