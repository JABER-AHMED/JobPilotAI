# Remaining engineering work

- **Hosting.** Add account recovery, traffic limits across addresses and data retention controls before public hosting. Verify the restricted role and external backups in the deployment environment.
- **Background work.** The scheduler and run locks are process-local. Introduce durable jobs, per-account leases and provider-wide fetch budgets before scaling to multiple workers.
- **Discovery.** Matching uses bilingual rules and a limited technology dictionary. Expand the synthetic benchmark with independently labelled postings, semantic quality evaluation, publication and expiry data, and more permitted sources. Profile changes currently rescore eligible jobs synchronously.
- **Review.** Prepared applications keep their snapshots across preference changes. The submission step rechecks eligibility. Add regeneration tools for stale drafts. Discovery review items need a richer resolution workflow.
- **Documents.** Uploaded PDFs need manually entered matching text. Add text extraction, structured evidence references, version comparisons and storage lifecycle management. The AI checks cannot validate every statement.
- **Recruitment.** Stage history uses audit events. Retain them when backing up. Future work includes correction of inaccurate milestones, calendar integration and interview feedback.
- **Browser automation.** Live employer submission is unverified. Only single-page forms are supported. URL checks are limited to literal hosts. Isolate browsers and limit network egress before enabling this in a hosted environment.
