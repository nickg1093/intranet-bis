# ALI Utility — service-day vessel assignments (v125)

The initial legacy row is still the service-start assignment; the new table records explicit change boundaries in GTFS service-day seconds. No reconstruction of past changes. A null boat at a change boundary is an explicit uncovered interval; removal does not extend an adjacent boat. Historical administrative events remain, and new events include before/after bands. Revisions cover service/feed context and stored rows, and are checked in the write transaction. An outdated GTFS anchor is unresolved rather than silently rematched.

Read projections are produced by one server-side resolver. Scheduled passages require a verified boat throughout the entire passage window; an ambiguous or missing interval is not assessed. The UI displays the same projections, while crew remains independently reconstructed from consenting calendars. No consent or access-rule migration.

The departure selector uses time from the terminal and route/direction, with Venice terminals first; internal GTFS identifiers remain values, not labels. The initial editor defaults to start of service, subsequent changes default to a departure. Time within a trip requires a precise programmed stop or later departure. Corrections explicitly replace a band, not the whole day.

Release candidate checks run on release-candidate/**, with the same commit parent as main, before fast-forward to main. Render remains manual. Fixture tests use isolated databases; never edit real service assignments for verification. The assignment SVG uses the compact calendar-check fallback to keep a single legible icon. Canonical privacy notice unchanged; only page navigation is enhanced on delivery.

The map marker shows the assigned boat name resolved at the simulated instant, or the scheduled departure for a preview, with explicit missing/unverified states. The machine code remains available in the accessible label and details. The overview keeps the vessel name. Browser sessions reuse isolated QA cookies instead of raising production rate limits.

The departure choice contains all GTFS trips of the selected machine and service day, with no current-time or destination filter. The full count is visible; Venice groups first, chronological within each group. Post-midnight departures retain their GTFS service-day identity and display civil 24-hour time with a next-day indication. A browser assertion compares the actual choices to every matching trip in the authoritative schedule.

The app, schedule and map must share the same versioned assignment module; otherwise role and assignment state split across JS module instances. The browser test requires administrator controls and the entire departure selector to be visible before selection.
