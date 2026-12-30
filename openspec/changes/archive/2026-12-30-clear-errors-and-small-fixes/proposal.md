# Clear errors and small fixes

## Why

When something goes wrong the app often says nothing useful. Five forms stay silent when a save gets no answer, so people may think it saved (#217). A broken password reset link and a missing property show bare, unstyled text with no way forward (#212, #197). A sign-in request without a token is answered as a server crash (#196). Coming back from Stripe can show a blank page for several seconds while the server starts (#174).

## What Changes

- Every form says when a save failed, and keeps what was typed.
- Error pages use the app's look, say what happened in plain words and link to somewhere useful.
- A used or expired reset link says so and offers a new one.
- `POST /api/signin` without a usable token answers 401, as a malformed token does.
- Stripe's Back links lead to a small static loading page, served without the server, which goes on to `/payment`.
- Responses of the app server are marked private. Hosting cached 404 pages for 10 minutes and served them to other visitors, which is also why a tenant could tell a missing property from an existing one (#197).
- The phone field in Contact info drops a pasted country code instead of the last digit.

## Impact

- Affected specs: `authentication`, `rent-payments`, `user-profile`, `property-management`, `app-platform`
- Affected code: the forms, new `+error.svelte` pages, `static/back-to-payment.html`, the three routes that create Stripe sessions, `POST /api/signin`
- No data, rule, environment or Stripe configuration changes.
