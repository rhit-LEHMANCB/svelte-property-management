import { test } from '@playwright/test';

// QA cannot set these up on the shared dev site without running the daily job (which may email
// people and charge autopay), breaking records, or deleting data that other runs rely on.
for (const name of [
	'Month in progress',
	'Finished month',
	'Leases cannot be read',
	'Snapshot cannot be saved',
	'Unusable lease',
	'Stripe refuses the lookups',
	'Another payment the next day',
	'Slow Stripe',
	'Past payments',
	'Not available from Stripe yet',
	'Unknown to Stripe',
	'Stripe unavailable',
	'Redelivered event',
	'Paid without a charge',
	'Change since last month',
	'Paid in a later month',
	'Bank payment settling next month',
	'Carried-over payment',
	'All known',
	'Nothing owed',
	'Property no longer exists',
	'One unreadable lease',
	'Download with an unreadable lease',
	'Empty app'
])
	test.skip(name, () => {});
