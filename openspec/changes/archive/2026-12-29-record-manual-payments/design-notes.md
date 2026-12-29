# Design notes

- Design: https://claude.ai/artifact/Aqf9Nmfe5PYoqQNebJeKSS (private)
- Reference images: `design/<screen>-<state>-<desktop|phone>.png`; source: `design/source/`
- Made 2026-12-28 from the app's own theme (Skeleton, cerberus, light mode). People, addresses and amounts are made up.

## Screens

| Screen | States drawn | Built from |
| --- | --- | --- |
| Property, Leases tab | `leases-default`, `leases-recorded` | existing page; new "Record payment" and "Payments" buttons beside "Edit" |
| Record payment dialog | `record-waive`, `record-credit`, `record-errors`, `record-changed` | new `RecordPaymentDialog.svelte` in the shared modal, `Field`, `Notice` |
| Lease payments page | `payments-list`, `payments-empty` | new route; `PageHeader`, `Card`, `EmptyState`, new `PaymentHistory.svelte` |
| Void dialog | `void-default`, `void-error` | new `VoidPaymentDialog.svelte` in the shared modal |
| Tenant `/payment` | `tenant-history`, `tenant-empty` | existing page; the "Payment history" card becomes full width under Balance and Autopay |
| Emails | `email-receipt`, `email-void` | existing email layout |

## Decisions

- **Buttons on a lease:** "Record payment" (filled primary), "Payments", "Edit" (tonal), all small, right of the details on desktop and under them on phones.
- **Dialog order:** amount and date received (side by side, stacked on phones), method, check number or description, pays for, paid by, private note, split, email option, buttons. Check number shows only for Check, description only for Other.
- **Hints say who can see a field:** "only admins see it" or "tenants see it".
- **Paid by** starts at "Not recorded", also when the lease has one tenant.
- **Split panel** "How this will be applied" lists each part, credit as "Credit toward future rent", the waive box when offered, and "Owed after this payment". It is hidden while a field has an error and says "Working out the split…" while loading.
- **Notices** sit above the fields: money being processed, and "What this lease owes has changed…" after a 409.
- **Buttons while saving** are disabled; the dialog closes only on success.
- **After saving:** toast "Payment of $1,500.00 recorded." If an email failed: "Payment recorded, but the receipt to Sam Chen could not be sent."
- **History entry:** method, date, what it covered, payer; amount and fee on the right. Part amounts appear only when a payment has more than one part. Void entries keep their place, with a "Void" badge, the amount struck through and the reason in the error color.
- **Method labels:** Check (admins also see the number), Cash, the typed description for Other, Card, Bank account, Autopay (card), Autopay (bank account), Online.
- **Void dialog** says exactly what will be owed again. The button is error-colored and the reason field says tenants see it.
- **Several leases on `/payment`:** the history card has one group per lease, headed by its address.

## Not drawn, assumption taken

- Dark mode follows the theme's existing paired colors.
- The mockup shows 5 entries above "Show all 14 payments" to stay short; the page shows 10.
- Icons are left out of the header, menu and buttons; the app keeps its own.
- The date field is the app's existing date input.
