# Design notes

- Design: https://claude.ai/artifact/PHR5CEHddDhBVsEbxAYkoz (private)
- Reference images: `design/<screen>-<desktop|phone>.png`; source: `design/source/` (`Main.dc.html` is `finances-data-desktop`)
- Made 2026-12-30 from the app's own theme (Skeleton, cerberus, light mode). People, addresses and amounts are made up.

## Screens

| Screen | What it shows |
| --- | --- |
| `finances-data` | A normal month, with the chart tooltip open on September |
| `finances-gaps` | Just after launch: one unreadable lease, unknown Stripe fees, an undated amount, MRR for one month only |
| `finances-empty` | No properties, leases or payments |
| `admin-home` | Existing page with the new "Finances" card, last |

New: everything on `/admin/finances`, the "Finances" navigation entry (last) and the admin home card. Existing: the shell, `PageHeader`, `PageBody`, `Card`, `Notice`, `DataList`.

## Decisions

- **Order:** four tiles (MRR, Owed now, Occupied, Deposits held), range row, Collected by month, MRR by month, Outstanding, Properties. Tiles are 4 across on desktop and 2 by 2 on phones.
- **As of today:** the subtitle names the date and which figures it covers; "Outstanding" repeats "As of today" and "Properties" has a note, because they sit below the range row.
- **Range:** link buttons "Last 12 months", then years, newest first. "Download CSV" is in the same row and downloads the chosen range. It is not offered while a lease cannot be read.
- **MRR tile:** "Rent charged, before fees", then "Up $50.00 since November", "Down ...", or "No change since November". Without last month's snapshot: "5 current leases".
- **Collected chart:** two parts, "Rent" and "Other income" (late fees, deposits kept, transaction fees), with a legend. A small part is never thinner than 3px. The table under it has every category, newest month first, with a total row, and scrolls sideways inside its card on phones.
- **Unknown Stripe fees:** an info notice under the totals gives the count. A month whose fees are all unknown says "Not known yet" instead of $0.00, or "Not available" when Stripe does not have the payments, so the fees will never be known. A month with only some known shows their sum and "4 fees missing".
- **MRR chart:** its own chart. A month that was not recorded has a dash, never a zero column. "Show as a table" opens the same values.
- **Outstanding:** "29 days overdue" is a red badge; otherwise "Due Jan 1, 2027" in plain text. "View payments" goes to the lease's payments page.
- **Properties columns:** Status, Monthly rent, Gross collected, Net collected, Owed now. The note under the list says what net is and, when some Stripe fees are unknown, how many payments it leaves out.
- **Vacant** is an amber badge; "Occupied" is plain text.
- **Chart colors:** primary-600 and warning-900 in light mode, primary-400 and warning-800 in dark mode. Checked for contrast and color-vision separation on the card surface.

## Not drawn, assumption taken

- Dark mode follows the theme's paired colors.
- `DataList` adds its own search, sort and paging controls to Outstanding and Properties; they are left out of the drawing.
- Navigation and card icons are left out; Finances uses a chart icon from the same set.
- A failed page load uses the app's existing error page.
