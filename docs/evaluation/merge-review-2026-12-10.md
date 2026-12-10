# Workspace merge review - 10 December 2026

## Scope

- Reviewed and integrated upstream PR #10, `9da9178` (`b7b34c6`: forensic-lab theme and redesigned workspace pages).
- Fast-forwarded the existing `codex/investigation-features` checkout from `177acd1` to `origin/master`.
- Preserved the pre-existing local backend relocation, call-report explorer, sample-case workflow, location work, and documentation edits.
- Reviewed the incoming frontend diff and exercised the integrated application. This is a focused merge review, not a claim that every project feature is production-certified.

## Resolved integration conflicts

The restored local work overlapped the incoming workspace, location timeline, and theme styles. All three conflicts are resolved. The new workspace layout and theme remain in place; local backend and investigation-workflow changes remain available.

| Finding | Resolution |
| --- | --- |
| New workspace controls referenced the removed local sample-picker function. | Reconnected the sample-case options to the existing isolated sample-case API and removed the stale picker action. |
| New timeline expected a render callback, while the local timeline rendered its event list directly. | Added the compatible callback interface while preserving IST date filtering, date-only interval handling, and reversed-window validation. |
| Place-to-timeline links targeted an anchor removed by the redesign; the one-day view could also hide the linked event. | Restored the anchor and made the link clear date filters, select the event's day, and focus its event detail. |
| Editing an example or clicking its selected preset could silently remove its synthetic marker. | Track synthetic provenance separately from preset selection. Edits retain the marker; the import form exposes an explicit synthetic-input checkbox. Clearing the text resets the marker. |
| New paste form enabled extraction for fewer than the API's required 10 characters. | Match the form's minimum text length to the backend requirement. |
| Readiness check queried `MAHA`, while the graph uses `Maha:Entity`; nonzero counts were also an unreliable sync test. | Query the correct labels and compare projection revision and ledger identity to the authoritative ledger revision. |
| Readiness check reported Docker ready merely because its socket file existed. | Probe the Docker daemon and report unavailable sockets accurately. |

## Backend verification

- Existing regression suite: **112 passed, 2 live Neo4j tests initially skipped**.
- After starting Docker Desktop and Neo4j and synchronizing the ledger: **2 live Neo4j tests passed** (projection parity/access scope and transaction rollback on a failed rebuild).
- Added diagnostic regressions for synchronized empty graphs, synchronized populated graphs, stale projections, and an unavailable Docker daemon: **4 new tests passed**. The existing diagnostic test also passed in that targeted run (**5 passed**).
- Readiness command reports **HEALTHY (ALL GREEN)** after the corrections.
- Existing case records were retained. Verification did not reset cases or save investigation decisions.

## Frontend verification

- Production build completed successfully after reconciliation and the final source-navigation fix.
- Browser checks covered authenticated workspace startup, import validation, paste/upload switching, edited-example provenance, Quality, batch-to-Audit navigation, Connections, Flagged behavior, Resolution, Timeline, 2D graphs, 3D graphs, and light/dark themes.
- Confirmed a document-place link selects the matching dated event and opens its retained original source excerpt.
- Confirmed the existing local map loads and the workspace reports the Neo4j projection.
- No browser error-level messages were observed in the checked flows.
- Non-blocking dependency notices remain: third-party `use client` build directives, large lazy-loaded visualization bundles, test-client deprecations, and a Three.js clock deprecation. They did not fail the build or the exercised flows.
- Saving new imports, identity decisions, and investigation review decisions was covered by backend tests rather than changing the user's existing investigations during browser review.

## Running services

| Service | Address | Framework |
| --- | --- | --- |
| Frontend | http://127.0.0.1:5173/app | React and Vite |
| Backend | http://127.0.0.1:8765/api/health | FastAPI and Uvicorn |
| Graph database | bolt://127.0.0.1:7687 | Neo4j 5.26 Community |

Vite forwards `/api` requests to the FastAPI backend. SQLite remains the evidence ledger; Neo4j contains its synchronized graph projection.

## Recovery and Git state

- The pre-integration tracked diff and copies of local changed/untracked files are backed up in `/tmp/maha-merge-review-20261210/`.
- The `pre-review local changes 2026-12-10` Git stash was retained as an additional recovery point. `/tmp` is temporary storage; the Git stash is the durable tracked-change recovery point.
- No unmerged Git entries remain. Existing edits and review fixes are left uncommitted and unstaged for the owner to inspect.
- No changes were pushed.
