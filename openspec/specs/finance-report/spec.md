# finance-report Specification

## Purpose
Gives admins one page, and a CSV, showing recurring rent, money collected and kept, what is owed, and how each property is doing, so they do not have to add it up lease by lease.

## Requirements

### Requirement: Finances access
The system SHALL serve the finances page and its CSV only to admins, enforced on the server before any figure is loaded.

#### Scenario: Admin
- **WHEN** an admin opens `/admin/finances`
- **THEN** the page is shown

#### Scenario: Tenant
- **WHEN** a tenant requests the page or the CSV address
- **THEN** the server rejects with 401 and returns no figures

#### Scenario: Signed out
- **WHEN** a signed-out visitor requests the page or the CSV address
- **THEN** they are redirected to `/signin`

### Requirement: Finances on admin home
The system SHALL show a "Finances" card linking to `/admin/finances` among the sections on admin home.

#### Scenario: Card
- **WHEN** an admin opens `/admin`
- **THEN** a "Finances" card links to `/admin/finances`

### Requirement: Monthly recurring revenue
The system SHALL show MRR as the sum of the full monthly rent of every lease in effect today in the business time zone, whether or not it has been paid. Late fees, deposits, transaction fees, and upcoming and ended leases are not part of it, and Stripe's fees are not taken off. The page SHALL label it as rent charged, before fees.

#### Scenario: Current and upcoming leases
- **WHEN** two current leases rent for $1,000 and $1,500 and a third for $900 starts next month
- **THEN** MRR is $2,500.00

#### Scenario: Prorated month
- **WHEN** a lease in effect today for $1,000 started in the middle of this month
- **THEN** it adds $1,000.00 to MRR

#### Scenario: Two leases on one property
- **WHEN** a property has two current leases for $600 each
- **THEN** both count, adding $1,200.00

### Requirement: MRR history
The system SHALL show the MRR of each month in the selected range from that month's saved snapshot, using today's MRR for the current month, and SHALL show a month without a snapshot as not recorded rather than as zero.

#### Scenario: Change since last month
- **WHEN** last month's snapshot is $2,300.00 and MRR today is $2,500.00
- **THEN** the page shows an increase of $200.00 since last month

#### Scenario: Before the first snapshot
- **WHEN** there is no snapshot for last month
- **THEN** no change is shown, and the page says history starts with the first saved month

### Requirement: Collected by month
The system SHALL count money in the month it was received in the business time zone, split into rent, late fees, deposit money kept and transaction fees paid by tenants. Money paid ahead counts as rent. Payments that are still processing and voided payments do not count.

#### Scenario: Paid in a later month
- **WHEN** December 2026 rent is paid on January 3, 2027
- **THEN** it is part of January 2027's rent

#### Scenario: One payment covering several things
- **WHEN** a $1,150 payment covers a $50 late fee and $1,100 of rent
- **THEN** that month shows $50.00 more in late fees and $1,100.00 more in rent

#### Scenario: Bank payment settling next month
- **WHEN** a tenant starts a bank payment on January 30 and it settles on February 3
- **THEN** nothing is counted until it settles, and then it is in January

#### Scenario: Voided check
- **WHEN** an admin voids a recorded check
- **THEN** its amount is no longer in any month

### Requirement: Deposits are not income
The system SHALL never count a received deposit as collected. When a deposit is settled, the deductions kept SHALL count as "Deposits kept" in the month the settlement was recorded.

#### Scenario: Partly kept
- **WHEN** a $1,200 deposit is paid in March and in September a settlement keeps $200 and returns $1,000
- **THEN** March shows nothing for it and September shows $200.00 in "Deposits kept"

### Requirement: Gross and net
The system SHALL show, for each month and for the range, gross as the sum of the four collected categories and net as gross minus the Stripe fees of the payments in that month.

#### Scenario: Card payment
- **WHEN** a month's only payment is $1,000 by card with a $30.00 transaction fee, and Stripe charged $30.17
- **THEN** gross is $1,030.00, Stripe fees are $30.17 and net is $999.83

#### Scenario: Check
- **WHEN** a month's only payment is a $1,000 check
- **THEN** gross and net are both $1,000.00

### Requirement: Unknown Stripe fees are disclosed
The system SHALL say how many online payments in the range have no known Stripe fee, and that net will be lower once they are known. It SHALL say separately how many of them have a fee that is not available and never will be.

#### Scenario: Two unknown
- **WHEN** two card payments in the range have no known fee
- **THEN** a notice says net does not yet include Stripe's fee for 2 payments

#### Scenario: Some known in a month
- **WHEN** a month has payments with a known fee and 4 without
- **THEN** that month shows the known fees and says 4 are missing

#### Scenario: Never available
- **WHEN** Stripe does not have the invoice of a payment in the range, or none was recorded for it
- **THEN** a notice says its fee is not available, and nothing says it is still to come

#### Scenario: Bank payment from before invoice ids were kept
- **WHEN** a bank payment was recorded without its invoice's id, and the fee of its invoice is known
- **THEN** the fee is counted once and nothing says it is missing or not available

#### Scenario: All known
- **WHEN** every online payment in the range has a known fee
- **THEN** no such notice is shown

### Requirement: Undated amounts are disclosed
The system SHALL leave amounts with no recorded date out of every month and SHALL state their total when there are any.

#### Scenario: Carried-over payment
- **WHEN** $800.00 was carried over without a date
- **THEN** no month includes it and the page says $800.00 has no recorded date

### Requirement: Selectable range
The system SHALL offer the last 12 months ending with the current month (the default), this year to date, and each earlier year with dated income. The range applies to collected figures, MRR history and the CSV; MRR, amounts owed, occupancy and deposits held are always as of today and labeled so.

#### Scenario: Default
- **WHEN** an admin opens the page in December 2026
- **THEN** it shows January 2026 through December 2026

#### Scenario: Earlier year
- **WHEN** the admin chooses 2025
- **THEN** collected figures cover January through December 2025, and MRR and amounts owed do not change

#### Scenario: Unknown range
- **WHEN** the address asks for a range that is not offered
- **THEN** the last 12 months are shown

### Requirement: Outstanding balances
The system SHALL show the total owed on all leases and how much of it is overdue, meaning its due date has passed, and SHALL list each lease that owes, ended ones included, with its property, tenants, amount owed, amount overdue, days since its oldest due date, and a link to its payments. The most overdue are first.

#### Scenario: Overdue and upcoming
- **WHEN** a lease owes $1,000 due 20 days ago and $1,000 due in 5 days
- **THEN** it shows $2,000.00 owed, $1,000.00 overdue and 20 days overdue

#### Scenario: Due today
- **WHEN** a lease owes only rent that is due today
- **THEN** it is listed as owed and not overdue

#### Scenario: Nothing owed
- **WHEN** no lease owes anything
- **THEN** the page says nothing is owed

### Requirement: Per-property breakdown
The system SHALL list every property with whether it is occupied (it has a lease in effect today), its monthly rent from current leases, the gross and net collected from its leases in the range, and what its leases owe now. The rows' gross and net SHALL add up to the page's gross and net.

#### Scenario: Vacant property
- **WHEN** a property has no current lease but collected $3,000.00 in the range
- **THEN** it shows "Vacant", no monthly rent and $3,000.00 gross collected

#### Scenario: Net per property
- **WHEN** a property's only payment in the range is $1,000 by card with a $30.00 transaction fee, and Stripe charged $30.17
- **THEN** it shows $1,030.00 gross collected and $999.83 net collected

#### Scenario: Unknown fee
- **WHEN** a payment in the range has no known Stripe fee
- **THEN** the properties list also says how many payments' fees its net does not include

#### Scenario: Property no longer exists
- **WHEN** a lease with income belongs to a property that was deleted
- **THEN** its money is shown in a "Deleted property" row

### Requirement: Occupancy and deposits held
The system SHALL show how many properties are occupied out of all properties, the total listed rent of the vacant ones, and the total deposits held.

#### Scenario: One vacant
- **WHEN** 3 of 4 properties have a current lease and the fourth lists for $1,100
- **THEN** the page shows 3 of 4 occupied and $1,100.00 a month in vacant listed rent

#### Scenario: Settled deposit
- **WHEN** a lease's deposit has been settled in full
- **THEN** it is not part of deposits held

### Requirement: CSV of monthly totals
The system SHALL let an admin download the selected range as a CSV with one row per month: month, MRR, rent, late fees, deposits kept, transaction fees, gross, Stripe fees, net, and the number of payments whose Stripe fee is unknown. The figures SHALL match the page, and the file SHALL contain no tenant or property details.

#### Scenario: Download
- **WHEN** the admin downloads the CSV for 2026 in December 2026
- **THEN** it has a header and 12 rows whose amounts equal the page's

#### Scenario: Month without a snapshot
- **WHEN** a month has no MRR snapshot
- **THEN** its MRR cell is empty

#### Scenario: Month without a known fee
- **WHEN** a month has online payments and none of their Stripe fees is known
- **THEN** its Stripe fees cell is empty rather than 0.00

### Requirement: Partial data is never silent
The system SHALL still show the page when a lease's records cannot be read, and SHALL warn on the page how many leases were left out. The CSV SHALL NOT be produced from incomplete data.

#### Scenario: One unreadable lease
- **WHEN** one of ten leases cannot be read
- **THEN** the page shows the other nine and warns that 1 lease is missing from the figures

#### Scenario: Download with an unreadable lease
- **WHEN** the CSV is requested while a lease cannot be read
- **THEN** the request fails with an error message and no file

### Requirement: Accessible charts
The system SHALL give every chart a table with the same values, SHALL tell its series apart by more than color, and SHALL make its values reachable by keyboard and touch.

#### Scenario: Without the chart
- **WHEN** a screen reader user reads the "Collected by month" card
- **THEN** a table gives every month's categories, gross, Stripe fees and net

### Requirement: No data yet
The system SHALL show zero totals and explanatory empty messages when there are no leases, payments or properties.

#### Scenario: Empty app
- **WHEN** there are no properties or leases
- **THEN** the page loads with $0.00 totals and says there is nothing to show yet
