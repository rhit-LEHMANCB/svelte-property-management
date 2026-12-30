# Design notes

- Design: https://claude.ai/artifact/TJbThxiwHmUSQLqdRU4D14 (private)
- Reference images: `design/<screen>-<state>-<desktop|phone>.png`; source: `design/source/` (`Main.dc.html` is `profile-empty-desktop`)
- Made 2026-12-29 from the app's own theme (Skeleton, cerberus, light mode). People, addresses and amounts are made up.

## Screens

| Screen | States drawn | Built from |
| --- | --- | --- |
| Tenant `/profile` | `profile-empty`, `profile-errors`, `profile-saved` | existing page; new `EmergencyContactsForm.svelte` in a `Card`, with `Field`, `FormActions`, `Notice` |
| Tenant dashboard | `dashboard-missing`, `dashboard-onfile` | existing page; new card after "Renters insurance", same shape as it |
| Admin users list | `users-markers` | existing list; `UsersListView.svelte` markers |
| Admin user details | `modal-onfile`, `modal-none` | existing modal; Emergency Info tab |

## Decisions

- **Place on Profile:** left column under "Contact info". On phones the order is Contact info, Emergency contacts, Profile picture, Password.
- **Intro text:** "Who should we call if there is an emergency and we cannot reach you? Only you and your property manager can see this."
- **Contacts** sit directly on the card, with no panel or box of their own (no card within a card). Each has a bold heading, "First contact" and "Second contact", and a thin divider line separates the second from the first. Name and Relationship share a row, then Phone and "Email (optional)"; all four stack on phones.
- **Second contact** is hidden until "Add a second contact" is pressed. "Remove" clears and hides it, and takes effect on save. It starts open when one is saved.
- **Save button** says "Save contacts", so it differs from "Save" under Contact info.
- **Field errors:** "Please enter a name", "Please say how you know them", "Please enter a valid phone number", "Please enter a valid email".
- **Messages:** toast "Emergency contacts saved."; on a failed save, an error notice above the button: "Your emergency contacts could not be saved. Please try again."
- **Dashboard card:** badge "Missing" with "No emergency contact is on file." and "Add emergency contact", or badge "On file" with a relationship and name line per contact and "Update emergency contacts".
- **Users list:** one "!" badge per person, with one line per missing item, insurance first.
- **Emergency Info tab:** name in bold with the relationship beside it, then Phone and Email as links. None on file keeps today's text.

## Not drawn, assumption taken

- Dark mode follows the theme's existing paired colors.
- The failed-save notice uses the app's existing `Notice`.
- Icons and the pager's controls are simplified; the app keeps its own.
- The admin profile page is unchanged, so it is not drawn.
