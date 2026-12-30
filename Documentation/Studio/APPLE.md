# Apple business observations

Studio uses App Store Connect as a read-only source. `sync_apple(db)` refreshes the
public App Store listing aggregate and checks whether Analytics report requests are
visible. Existing Studio collection remains responsible for versions, review totals,
and TestFlight feedback/crash submission counts. Neither those counts nor the public
star average measure sales, paid conversion, or release crash rate.

## Analytics access

On the already configured Mac, run Studio sync. If the analytics status is unavailable
with “API key does not allow analytics report requests,” the current API key lacks the
endpoint permission. Apple says an Admin role is needed to request a report type the
first time; after that, Sales and Reports or Finance roles can download requested
reports. This implementation does not create report requests or change credentials.
The owner can use an already-authorized App Store Connect/ASC session to request the
needed report type, or download an Apple report manually and import it below. Apple
Analytics exports are tab-delimited `.txt.gz`; Sales and Trends exports are compressed
tabular files. Download and decompress reports through the existing App Store Connect
workflow. Do not copy raw reports into the repository.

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
prevent a causal release claim. A missing day is never converted to zero. Revenue and
proceeds are unknown unless the export explicitly identifies their respective USD
columns.

Apple references:

- [Analytics Reports API access and formats](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/)
- [App Store Downloads report fields](https://developer.apple.com/documentation/analytics-reports/app-download)
- [Summary Sales Report fields](https://developer.apple.com/help/app-store-connect/reference/reporting/summary-sales-report)
- [Sales and Trends report availability](https://developer.apple.com/help/app-store-connect/reference/reporting/sales-and-trends-reports-availability)
- [Download and view Sales and Trends reports](https://developer.apple.com/help/app-store-connect/measure-app-performance/download-and-view-reports)


### Minimal owner route

The configured key returned a permission denial for `asc analytics requests`. The
local CLI does not reveal the key's role. This error cannot establish whether a
report request already exists. The web session was unauthenticated. No account
change was made. Open [Users and Access → Integrations](https://appstoreconnect.apple.com/access/integrations/api)
and check the active key's role. For automation an Admin must first request ongoing
reports if missing. Use an existing authorized Sales and Reports or Finance key to
download generated reports. Keep keys outside Studio. See [Apple's report access rules](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/).

No extra permission is needed by Studio to import an authorized aggregate export.
The app ID is 6822230720. For a normalized import use the header
`Date,App Apple Identifier,Downloads,Impressions,Product Page Views` with ISO dates
and complete daily totals. Use percentages for conversion rates. The release view
shows a simple mean of daily rates, not a weighted period rate. Avoid suppressed
or mixed segments. The importer accepts only the listed column subset.
The existing CLI also needs the vendor number from [Payments and Financial Reports](https://appstoreconnect.apple.com/itc/payments_and_financial_reports)
for sales. The scheduled job requests only the latest daily aggregate summary through
the authenticated CLI when configured. It never requests subscriber detail. The report
listing probe does not download all available Analytics reports. Import the authorized
daily exports for historical and unsupported sources. Do not send keys in chat.
