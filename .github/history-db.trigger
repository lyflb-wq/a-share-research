Updated bootstrap: add BaoStock historical valuation snapshots and checkpointed progress.

V2 bootstrap: separate cache namespace and concurrency group to bypass legacy 500-symbol job.
DuckDB cursor fix: consume scalar query results before the next statement.

Final DuckDB cursor fix: all aggregate results are fully consumed before subsequent queries.

Mac mini bootstrap: export DuckDB and status as a downloadable GitHub Actions artifact; default batch 500.

Artifact workflow checksum fix: 2026-12-01T06:27:46.062Z

Batch scheduler fix: prioritize currently listed stocks and cool down failed/empty requests.
