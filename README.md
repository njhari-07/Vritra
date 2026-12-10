# VRITRA · Evidence review and criminal-network analysis

VRITRA, implemented in the MAHA repository, is a local investigation workspace for financial investigators, case analysts, evidence reviewers, and supervisors. It brings bank statements, transfer reports, call-detail records, First Information Reports (FIRs), and court documents into one case. A reviewer can follow a graph relationship, transaction pattern, identity candidate, or location mention back to the source page, row, or text passage and record a decision with a reason.

The system combines document extraction, graph analysis, and human review in a single workflow. It is designed for authorized workstation use, with local parsing, a durable evidence ledger, case-scoped access, and an optional graph database. Its outputs support investigative decisions and source verification.

## Research abstract

Investigations often require analysts to reconcile information across tabular financial records, call logs, and narrative documents. VRITRA implements a source-linked workflow that retains original files, records how observations were extracted, and projects authorized assertions into a case graph. The system combines reviewable document parsing, pretrained entity recognition, bounded graph and transaction analysis, and synchronized source inspection. Investigators can review proposed identity and place matches and record dispositions on findings. A separate statement-evidence workflow keeps large imports available for inspection and visualization before graph publication. The design supports reproducible evaluation of extraction, traceability, analyst review, and graph consistency across representations of the same case.

## Engineering contributions

| Contribution | What the implementation demonstrates |
| --- | --- |
| **Traceability from finding to source** | The API resolves finding references against the authorized evidence ledger before displaying results. Retained source bytes, SHA-256 identifiers, extraction methods, and page, row, cell, or text-span locators link derived records to their origin. |
| **Review before publication** | Statement ingestion separates retaining and reviewing a source from publishing transactions to the case graph. Page coverage, corrections, reconciliation, and a graph-capacity preview give the reviewer control over what enters the network. |
| **Linked visual investigation** | A case graph, time-ordered 3D corridor, dedicated financial and call explorers, findings board, and map offer different entry points into the same evidence workflow. A reviewer can move from an aggregate connection to an individual supporting call or transaction. |
| **Evidence-led identity and place review** | Name variants and Indian place references become review candidates. The investigator can compare sources, decide whether to accept a match, and inspect the recorded decision. Place confirmation distinguishes area references from site pins. |
| **A durable ledger with a replaceable graph projection** | SQLite commits evidence and assertions. Neo4j can serve the matching ledger revision. The API uses the SQLite projection while Neo4j catches up or is unavailable. Each authorized view can be reconstructed from the ledger. |

## Investigator workflow

1. **Choose the investigation.** Open a case from **Active Investigation** or create one. The selector keeps bundled fictional cases available as dedicated cases for demonstrations and repeatable walkthroughs.
2. **Import records.** Upload the original document or paste English case text. The intake inspector suggests a reader. For supported statements and reports, the reviewer can check the page range, field mapping, date convention, and timezone where applicable before saving.
3. **Review intake in Quality.** Inspect saved, repeated, and quarantined records and their source positions. Open a source page or spreadsheet row, check statement coverage and reconciliation, and use the dedicated flow explorer for a statement or call report.
4. **Run case analysis.** Open evidence-linked dossiers, review structural connections and flagged transaction patterns, and explore the selected network in 2D or 3D.
5. **Verify entities and events.** Use **Resolution** to compare candidate identities, and **Timeline** to review place matches and recorded events. Confirm a proposed place before it is mapped.
6. **Record and share the review.** Save a disposition and rationale, inspect the case audit trail, and export a case-scoped JSON report with the analysis and referenced evidence. The report is a review artifact for the evidence workflow.

| Workspace surface | Investigator task |
| --- | --- |
| **Overview** | Check the selected case, the status of its analysis, the number of dossiers and findings, pending review counts, and the network preview. |
| **Dossiers** | Inspect people mentioned in records, their recorded roles, accounts, communications, and supporting evidence where available. Witnesses appear in a distinct group. |
| **Connections** | Review structural findings with an evidence board, nearby entities, and source references. |
| **Flagged behavior** | Review transaction patterns and descriptive anomaly ranks with their inputs, supporting records, and review history. |
| **Graph explorer** | Explore the network in 2D, or use the 3D network and chronological corridor to inspect entities and directed transfers. |
| **Resolution** | Compare name candidates and their source excerpts, then accept or reject the proposed match. |
| **Timeline** | Filter recorded events in India Standard Time, inspect event details, and review places named in documents. |
| **Import records / Quality / Audit** | Bring in sources, inspect extraction and reconciliation, and trace recorded actions across the case. |

## System architecture

```mermaid
flowchart LR
    U["Investigator workspace<br/>React and Vite"] -->|"Case-scoped API requests"| API["FastAPI and Uvicorn"]
    API --> IN["Format inspection<br/>Parsing, OCR and NLP"]
    IN -->|"Source bytes, observations and assertions"| DB["SQLite evidence ledger"]
    DB -->|"Versioned graph projection"| N["Neo4j, optional"]
    DB -->|"Local graph projection"| AN["Graph and transaction analysis"]
    N -->|"When the revision matches"| AN
    AN -->|"Results with evidence references"| API
    API -->|"Original sources, findings and review state"| U
    API -->|"Review and audit events"| DB
```

The ledger distinguishes **source bytes**, **extracted evidence**, **graph assertions**, and **review decisions**. An assertion identifies the nodes or relationship it supports, its case, and its evidence. Review decisions record the reviewer’s action and rationale where required. Original and corrected judgment mentions remain separately inspectable. A finding’s traceability is the ability to retrieve its supporting evidence in scope. Extraction quality and finding relevance are evaluated separately.

The React frontend uses JSON APIs. In development, Vite proxies `/api` to FastAPI. A built frontend can be served by FastAPI for a single-process application without the optional Neo4j service. Key paths include `/api/intake/{case_id}/inspect`, `/api/quality`, `/api/evidence/{id}`, `/api/graph`, `/api/analysis`, `/api/timeline`, and `/api/report`. [API implementation](backend/maha/api.py) · [Evidence ledger](backend/maha/store.py) · [Graph projection](backend/maha/graph.py)

## Evidence ingestion and verification

| Source | Reader and retained detail |
| --- | --- |
| **English FIRs, judgments, and case notes** | Paste **10–50,000 characters** or upload supported PDF, JPEG, or PNG files. The reader uses embedded PDF text when usable and local English OCR for scans. It retains mentions, common printed fields, source wording, and locators. For judgments, reviewers can approve, correct, or reject extracted mentions. |
| **Bank statements** | Supports digital and scanned PDFs, Excel `.xlsx` and `.xls`, JPEG, PNG, and TIFF. Where printed, retained fields include value and post dates, narration, reference, debit, credit, running balance, and source position. The reviewer can inspect bounded page ranges, correct eligible rejected rows, and compare balances and recognized summary totals. |
| **Call-detail reports** | PDF, JPEG, or PNG tables become directed caller-to-callee events with timestamp, duration, and a source row. A reviewed import can record the report’s offset when a timestamp has no printed zone. The 2D and 3D call views share filters, highlight direction, and open the original page with the selected row outlined when coordinates are available. |
| **Wire transfer reports** | Reviewed PDF, JPEG, or PNG rows preserve sender, receiver, amount, currency, time precision, and supporting source locators. Accepted transfers can populate the case graph. |
| **Structured records** | Recognized CSV and JSON layouts cover transactions, narrative records, case-history entries, and call records. Format-specific validation records import outcomes through the same ledger. |

**Statement review.** The importer can retain a statement as evidence, then publish eligible transactions to the graph after a capacity check. The 3D financial explorer shows incoming and outgoing payments, including reciprocal flows, and links counterparty groups to individual rows. Printed names and narration-derived labels are review leads. Supported encrypted PDFs and Excel workbooks use the supplied password for the current request, while the retained source is the original encrypted file. Reopening an encrypted original requires its password. [Intake design](docs/design/document-intake.md) · [Statement reader](backend/maha/statements.py) · [Statement flow implementation](backend/maha/statement_flow.py)

**Import controls.** A reviewer can see accepted, repeated, and quarantined records, extraction issues, and page coverage. Call and wire review requires acknowledgment of skipped or unreadable material before saving an eligible partial import. By default the document and report readers handle up to 20 PDF pages per selection, and the statement reader handles up to 200 selected PDF or TIFF pages, subject to size, processing, and row budgets. [Import API](backend/maha/api.py) · [Processing limits](backend/maha/limits.py)

## Analysis methods

| Method | Implementation and use |
| --- | --- |
| **Named entity recognition** | The pretrained spaCy `en_core_web_sm` model extracts general English mentions. The optional pretrained OpenNyAI `en_legal_ner_sm` model handles Indian English judgments, including legal person roles, courts, statutes, provisions, and case numbers. Both retain spans for review. Printed-field rules complement the models. |
| **Indian place extraction and lookup** | Contextual rules and entity spans identify place mentions, printed addresses, reported presence, and event locations. A bundled catalogue and an optional offline India Post and Local Government Directory index help rank candidates by place name, district, state, and PIN. MapLibre displays confirmed results with area or site precision, and links them to evidence. Dated confirmed locations can appear alongside other recorded events. |
| **Identity candidate generation** | Normalized names, reordered tokens, initials, and spelling similarity propose candidate pairs. Distinct authoritative IDs block incompatible candidates. The review queue provides both sets of supporting records for the investigator’s decision. |
| **Network structure** | NetworkX computes degree centrality, sampled betweenness, PageRank, and Louvain communities over the authorized analytical projection. Case and document containers provide visual context. Structural metrics describe relationships and positions in the observed network. |
| **Fund-flow search** | Bounded directed traversal searches chronological same-currency paths and cycles, with a default maximum of five hops. Date-only records retain their day precision. Returned paths carry transaction identifiers and source references. |
| **Transfer motifs** | Deterministic rules identify fan-in and fan-out within a 60-minute window, rapid pass-through within 30 minutes, and scatter-gather through separate intermediaries. The reviewer can inspect the chronological supporting transfers. |
| **Transaction anomaly ranking** | scikit-learn Isolation Forest fits in memory on eligible records grouped by dataset, currency, and time precision. A group needs at least eight transactions. Features include `log1p(amount)` and the UTC hour when available. The top five records per eligible group are ranked by their in-group anomaly scores for review. |

A case-analysis run records analysis metadata. The general and legal NLP components use pretrained models. Graph metrics, fund-flow traversal, and motif detection apply deterministic or seeded algorithms. Isolation Forest produces a descriptive transaction ranking for the current group. Investigators review findings as relevant, not relevant, or needing more evidence. [Analysis engine](backend/maha/analytics.py) · [Transfer patterns](backend/maha/fund_patterns.py) · [NLP and resolution](backend/maha/nlp.py) · [Place recognition](backend/maha/places.py)

## Complete software stack

| Layer | Software and role |
| --- | --- |
| **Browser application** | **React 19**, React DOM, and React Router 7 for workspace components, navigation, and the dedicated report routes. |
| **Build and styling** | **Node.js 22** and npm, **Vite 7**, **Tailwind CSS 4** and its Vite plugin, standard CSS, Radix UI primitives, Lucide icons, `tw-animate-css`, class-variance-authority, clsx, and tailwind-merge. |
| **Network and map visualization** | **vis-network** and **vis-data** for interactive 2D graphs, **Three.js**, React Three Fiber, Drei, React Three Postprocessing, and d3-force-3d for 3D views. **MapLibre GL JS**, PMTiles, and Protomaps Basemaps render local geographic assets derived from OpenStreetMap with a Natural Earth outline. A local Nominatim instance is optional. |
| **Service and access** | **Python 3.12** in the documented setup, **FastAPI**, **Starlette**, **Uvicorn**, **Pydantic**, and python-multipart. The API enforces local bearer tokens and case grants. **Clerk React** is an optional frontend sign-in layer. |
| **Persistence and projection** | **SQLite** via Python’s sqlite3, **Neo4j 5.26 Community** and its Python driver, **Bolt** and **Cypher**, and optional **Docker Compose** for the graph service. Python’s hashlib and secrets support source identifiers and local credentials. |
| **Document and image processing** | **pdfplumber/pdfminer.six** for text and table inspection, **PDFium via pypdfium2** for rendering and alternate parsing, **Tesseract** with English language data for local OCR, and **Pillow** for image processing. |
| **Spreadsheet and file parsing** | **openpyxl**, **xlrd**, **msoffcrypto-tool**, **olefile**, and **defusedxml** for workbook types, secure XML parsing, and supported encrypted inputs. Python’s csv, json, zipfile, and Decimal handle interchange, containers, and monetary arithmetic. |
| **NLP and analytics** | **spaCy** and the general English and OpenNyAI model packages, **NetworkX**, **NumPy**, and **scikit-learn**. PyArrow is used by optional offline reference-data tooling. |
| **Verification and packaging** | **pytest**, **HTTPX/FastAPI TestClient**, **Chrome**, **ReportLab** and **xlwt** for controlled PDF and workbook fixtures, and **setuptools** for the Python package. Git tracks code and reproducibility documentation. |

The [frontend lockfile](frontend/package-lock.json), [Python project manifest](pyproject.toml), and [Python dependency lockfile](backend/requirements.lock) record dependency details. The [Compose configuration](compose.yaml) defines the optional Neo4j service.

## Operational controls and verification

- **Local evidence handling.** OCR, NLP, source previews, and configured place lookup run locally. The SQLite ledger, tokens, and optional model and map assets have private paths. Case data stays in the configured local runtime directory.
- **Case scope and audit.** Bearer tokens are checked against hashed credentials and case grants. Graph, evidence, review, and export requests enforce case scope. The audit view links activity to its actor, action, time, and case where applicable. The CLI provides case closure and retention management.
- **Consistency and recoverability.** Evidence commits to SQLite before background graph synchronization. The API checks the ledger identity and revision before serving Neo4j results. Resource budgets bound import rows, graph size, name comparisons, and path search. Readiness diagnostics check the configured local services and graph synchronization state.
- **Verified workflows.** The integration review exercised the workspace in Chrome, including import and provenance controls, Quality and Audit navigation, 2D and 3D graphs, both themes, and map-to-source navigation. Live Neo4j checks covered case-scoped projection parity and rollback after a failed rebuild. [Integration verification record](docs/evaluation/merge-review-2026-12-10.md)

The documented deployment target is an authorized local review workstation. The operational readiness plan identifies the controls an organization should validate for its deployment, including access administration, backup and recovery, and retention. [Operational readiness](docs/production-readiness.md)

## Research paper outline

| Section | Material available in VRITRA |
| --- | --- |
| **Problem and design objectives** | Fragmented evidence formats, reproducible links to original sources, reviewable inferences, and maintaining case scope across analytical views. |
| **System and data model** | Source hashing, evidence locators, retention of original source bytes, assertions, review records, and revision-checked graph projection. |
| **Methods** | Parser selection, extraction and reconciliation, named entity recognition, Indian place candidate ranking, network metrics, bounded path search, and contextual transaction anomaly ranking. |
| **Case study** | Demonstrate intake, statement or call drill-down, identity or location review, a source-linked finding, and export using the same controlled investigation. |
| **Evaluation design** | Measure source-reference resolution, exact-span and row-field accuracy by input format, map candidate accuracy, graph parity and recovery, and time to verify a finding in an investigator study. Report denominators and distinguish measured results from proposed user-study outcomes. |

The contribution to foreground is the **integrated, source-linked investigator workflow**. The system uses established extraction and analysis algorithms, then makes their outputs reviewable alongside original evidence in an authorized case. A reproducible fictional investigation script generates its sources and checks in an isolated ledger. [Reproduction script](scripts/evaluate_synthetic_investigation.py) · [System handoff](docs/SYSTEM_HANDOFF.md)

## Run locally

From the repository root, use Python 3.12 and a compatible Node.js 22 installation. Initialize a new ledger once. An existing installation can go straight to startup.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
.venv/bin/python -m pip install --no-deps -e .
npm --prefix frontend ci
.venv/bin/python -m maha.cli init
```

For an environment installed before the backend moved into `backend/`, refresh the editable install with `.venv/bin/python -m pip install --no-deps -e .`. For local OCR on Ubuntu, install `tesseract-ocr` and `tesseract-ocr-eng`. To enable judgment extraction, point `MAHA_LEGAL_MODEL` at the compatible model directory containing `config.cfg`. [Optional judgment model setup](docs/evaluation/inlegalner.md)

Run the backend and frontend in separate terminals.

```bash
.venv/bin/python -m maha.cli serve
```

```bash
npm --prefix frontend run dev -- --port 5173 --strictPort
```

Open the [workspace](http://127.0.0.1:5173/app). The API runs on port 8765. Check its [health endpoint](http://127.0.0.1:8765/api/health). Paste the investigator token from the local access file into the workspace sign-in. Use the configured `MAHA_DATA` directory if it differs from the default.

```bash
.venv/bin/python -c 'import json; from pathlib import Path; print(json.loads(Path("data/private/runtime/access.json").read_text())["investigator"])'
```

Optional setup and verification:

- **Single-process application.** Run `npm --prefix frontend run build`, then serve the built app with FastAPI at [port 8765](http://127.0.0.1:8765/app).
- **Neo4j.** Configure a root `.env`, set a local password, run `docker compose up -d neo4j`, then run `.venv/bin/python -m maha.cli sync`. Restart the backend to load configuration. Set `NEO4J_URI=` when launching the backend for SQLite-only operation. [Backend configuration](.env.example)
- **Map assets and the Indian reference index.** Install the local map archives for detailed tiles and build the optional postal and village reference index for wider lookup coverage. [Map setup](docs/design/location-timeline.md#install-map-assets) · [Reference index setup](docs/evaluation/india-location-extraction.md#offline-index-and-reproduction)
- **Clerk.** Set the frontend publishable key to enable the optional sign-in layer. The API still checks its own bearer token and case grants. [Frontend configuration](frontend/.env.example)

```bash
npm --prefix frontend run build
.venv/bin/python -m pytest -q
.venv/bin/python -m maha.cli doctor
```

To include live graph checks, use a disposable, seeded, synchronized Neo4j instance and run `MAHA_NEO4J_TEST=1 .venv/bin/python -m pytest -q`. Use a new output directory for the controlled end-to-end investigation.

```bash
.venv/bin/python scripts/evaluate_synthetic_investigation.py \
  --case DEMO-RIVER-VERIFY --out /tmp/maha-river-verify
```

## Repository guide

| Path | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React screens, the evidence drawer, workspace UI, and graph, call, financial, and map visualizations. |
| [`backend/maha/`](backend/maha/) | FastAPI, CLI, parsers, ledger, location index, graph projection, resolution, and analytics. |
| [`backend/tests/`](backend/tests/) | Backend, API, parsing, authorization, and graph synchronization tests. |
| [`scripts/`](scripts/) | Sample case preparation, reproducible evaluation, reference-index construction, and utilities. |
| [`docs/`](docs/) | Design, reproducibility, technical handoff, and operational readiness records. |
| [`data/`](data/) | Bundled fictional cases. Local evidence, tokens, downloaded sources, and generated assets belong in Git-ignored directories. |
