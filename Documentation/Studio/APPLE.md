# Apple business observations

The scheduled adapter reads aggregate reports for Veil (6822230720,
com.maksym1503.veil). The existing ASC CLI profile still reads versions, public
listing, written review totals and counts of TestFlight feedback and crash
submissions. Those counts cannot establish a release crash rate or sales.

## Access and startup

The founder authorized initial report setup and scheduled retrieval. The old
profile's denial is historical. The dedicated client checks app ID and bundle,
then discovers ongoing and snapshot requests. Only an explicitly authorized
operator may run `python3.11 studio/apple_client.py setup`. This has already
been done on the founder's Mac. It records attempt intent before each creation
and re-lists existing requests. If an outcome is uncertain, reconcile against
Apple before any new setup. The scheduler cannot create requests or change
Apple settings. A stopped request requires separate investigation.

Keep `~/.config/veil-apple` owner-only (0700). It contains a single matching
Team key file plus `key_id`, `issuer_id` and `vendor_number` (regular 0600
files). Never send these through chat, the dashboard, Git, environment
variables or command arguments. No CLI profiles are replaced. When available,
install a separate reporting key with the same four-file layout in its
`reports/` subdirectory. A present reporting directory fails closed if invalid.
Otherwise the dedicated local key signs only fixed GET operations during sync.
The reporting credential must be able to verify the Veil app and read the
requested sources. Check [Users and Access](https://appstoreconnect.apple.com/access/integrations/api)
and [Apple’s authorization guidance](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/).
Sales and Reports or Finance can read generated reports as permitted by Apple.
Finance may require separate rights. Do not grant new permissions to clear
a pending file.

## Synchronization and interpretation

`python3.11 studio/studio.py reports` refreshes reports under the calendar
lock. After wake, launchd checks every quarter hour for the six-hour interval
or a due meeting. Read reports in **Product analytics**. Apple prepares files
asynchronously. A registered request proves access even when no instance exists.
All downloads are size-bounded, decompressed locally and normalized before storage.
Only report checkpoints, dates, source statuses, whitelisted dimensions and
aggregates persist. The download host never gets an API bearer token. No
subscription subscriber reports, raw responses or signed links enter evidence.

Check each dataset separately. App units, updates, redownloads and Analytics
downloads have different definitions. Gross customer sales, estimated proceeds
and fiscal Finance totals use separate units, currencies and source periods.
Do not add monthly, weekly and daily totals. Renewals alone cannot establish
MRR or retention. Missing sales files and suppressed observations stay unknown.
If a subscription endpoint rejects the vendor, compare the account in
[Payments and Financial Reports](https://appstoreconnect.apple.com/itc/payments_and_financial_reports)
with the active agreements and the Sales and Trends subscription view before
requesting changes. Other feeds continue independently.

## Local aggregate import

Run `python3.11 studio/studio.py import "/private/path/daily.tsv.gz"`. It accepts UTF-8 CSV or TSV and
`.gz` versions up to 20 MB compressed or expanded. The importer accepts only known
aggregate columns, filters rows to app ID `6822230720` where Apple provides an app
identifier, and keeps only daily date plus numeric aggregates. It never saves source
rows. Unknown columns fail closed, including subscriber/customer/device identifiers.
Empty or suppressed cells invalidate that metric's complete daily aggregate instead
of turning partial sums into totals. Re-imports append corrections; the snapshot uses
the newest point for each metric/date/source while retaining prior points in local
history. Imports normally use source label `Apple`; a supplied territory dimension
creates separate `Apple/<territory>` sources, not combined totals.

Supported fields include Date, App Apple Identifier, Counts with Download Type,
Downloads, App Units, Installations, Impressions, Product Page Views, Crashes,
Subscriptions, Trial Starts, Trial Conversions, Renewals, Cancellations, Conversion
Rate, Sales (USD), and explicit USD proceeds. Counts are treated as downloads only
for recognized first-time or redownload types. Updates are excluded. App Units (Sales
and Trends app product identifiers) and Installations remain distinct from downloads.
Refunds are reported separately. Sales and proceeds remain separate because Apple
proceeds are not sales.
Window conversion rates are unweighted means of daily rates; totals are summed for
count and currency metrics. Sales and Trends per-unit proceeds are multiplied by units
before aggregation. Proceeds in another currency are omitted. Columns not listed
by the importer are rejected; extend the allowlist only for Apple aggregate fields
that do not identify a person or device.

## Release comparisons

`apple_snapshot(db)` returns UI-ready listing/report status, imported daily metrics,
and each saved release hypothesis with equal 7, 14, and 30-day windows before and after
launch. Launch day is excluded. It reports observed-day coverage, totals, delta, and a
target assessment; an incomplete window has unknown totals and no delta. For `crashes`,
after-window totals are compared with the goal as a ceiling; other metrics use it as a
floor. Set the release source to `Apple` for overall imported metrics or `Apple/US`
(for example) for an explicitly territory-scoped hypothesis.

Apple analytics usage reports reflect only users who opted in, may suppress small
cells, and can be corrected in later report batches. Download counts can include
redownloads and vary by selected report; updates are excluded. These comparisons are
observational: traffic mix, seasonality, concurrent changes, and report revisions
prevent a causal release claim. Missing days stay unknown. Manual monetary imports require explicit USD columns.

## Apple references

- [Analytics Reports API access and formats](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/)
- [App Store Downloads report fields](https://developer.apple.com/documentation/analytics-reports/app-download)
- [Summary Sales Report fields](https://developer.apple.com/help/app-store-connect/reference/reporting/summary-sales-report)
- [Sales and Trends report availability](https://developer.apple.com/help/app-store-connect/reference/reporting/sales-and-trends-reports-availability)
- [Download and view Sales and Trends reports](https://developer.apple.com/help/app-store-connect/measure-app-performance/download-and-view-reports)
