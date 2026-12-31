# Names, page titles and messages

## Why

New accounts are called "New User" and are never asked for a name, so admins see several people with the same name (#41, #119, #210). Browser tabs show addresses because no page has a title (#233). Some messages are wrong or unhelpful: saving insurance talks about user info (#234), a crash while recording a payment shows "Internal Error" (#210), and some failures send raw Firebase or Stripe text to the browser (#119). Search boxes show two clear buttons (#227).

## What Changes

- New accounts are sent to their profile until they have saved a name and phone number. Existing accounts are not affected.
- Admin pages show the email next to a name that is still "New User", or that two tenants of one lease share. Tenants never see another person's email.
- Every page has a title, such as "Payment | Lehman Family LLC".
- Saving insurance says so; a crash shows the form's own message; adding an email that already has an account says that; provider details stay in the logs.
- Search boxes show one clear button.
- `npm run check:server` works on Windows (#119, #227).

## Impact

- Affected specs: `access-control`, `app-platform`, `list-browsing`, `renters-insurance`, `user-management`, `user-profile`
- New accounts get `isFirstLogin: true` in `users/{uid}`; saving the contact form sets it to false. No migration, rule, environment or Stripe change.
