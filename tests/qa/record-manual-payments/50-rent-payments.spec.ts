import { test } from '@playwright/test';

// These need completed Stripe payments (or the daily job). The QA agent's safety rules do not allow
// completing payments, even test-mode ones, on a hosted environment.
test.skip('Record who paid online and how: Card payment on a shared lease', () => {});
test.skip('Record who paid online and how: Autopay', () => {});
test.skip('Record who paid online and how: Checkout started before this change', () => {});
test.skip('Record who paid online and how: Two identical payments', () => {});
