# Roster architecture
- Roster form validation and identity/category derivation live in pure roster-rules.ts; compute age/category rather than persisting stale values.
- Preserve legacy club name and athlete active_status compatibility through database synchronization triggers; new forms use full_name and is_active without breaking importers.
- Club codes are unique per owner; identity collision guards lock owner/ID atomically so private accounts remain independent.
- Tournament arithmetic lives in pure tournament-rules.ts; use December-31 eligibility and eligible nine-month event/course results, while retaining cutoff age as an explicit separate utility.
- Reuse existing events, entries, results and splits; relay entries have owner and parent guards, with deferred club consistency for atomic merges.
- Live meet operation uses existing results/splits and relay entries, an invoker atomic heat RPC and round-aware scoring; browser timing is manual backup, never certified hardware timing. Leaderboards remain owner-scoped.
- Entry assistant calculations are pure; owner-private drafts commit through an invoker RPC to existing entries, preserving tournament guards. Pool conversion requires an explicit coach-entered factor and remains estimated.
- Workspace navigation preserves published routes; shared presentation filters are keyed by authenticated account and never authorize data access or modify export/calculation rules.
- Standalone attendance PDFs reuse attendance rows and summaries with explicit period/club/athlete filters; preserve optional attendance inclusion in individual reports and the prepared-file delivery flow.

- Relay age-scope filtering uses relay-category.ts and account categories at December-31 competition age; open removes only the optional category filter, never official event eligibility.
- Club/association/state classification: `entity_mappings` is the owner-scoped catalog (one row per code, extra codes are aliases; global rows are read-only seeds). Results keep the file's team code in `representation_code` and its level in `representation_type`; a catalogued code decides the level, and imports never overwrite an athlete's base club. Pure rules live in `affiliations.ts` and `hytek/representationFilter.ts`; do not add a parallel affiliations table.
- Migrations 0045/0046 (ADAEL 2026 tables) are intentionally commented out: they opened public read and any-user write access; that module stays browser-local.
- Result extraction (link, pasted table, browser capture, live reader) passes `registeredOnly` to `executeUnifiedImport`, which applies pure `restrictToRegistered` in `results-link.ts`; it never creates athletes or honours club/ranking selections, so other clubs cannot leak in.
- Meet2Web links (`meet2web.live`) use pure `meet2web.ts` to read the page's embedded payload without evaluating code; server functions fetch only the public athlete list and the pages of already-registered athletes. Events whose organiser sells result access are reported as locked and never bypassed; the coach pastes copied event cards instead.
