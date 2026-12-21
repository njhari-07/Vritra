# VRITRA technical audit for the project demonstration

Reviewed on 26 November 2026 against the development checkout at `/opt/MAHA`, with Git base `fa48efb` and current local Graph Explorer changes. VRITRA is the application name and MAHA is the Python package and repository directory. The project's brief references SIH26189. [Project brief](reference/project-handoff-v2.md)

## What the system does

VRITRA is a local, evidence-linked investigation workspace. It takes documents and transaction reports already in the investigator's possession, extracts and validates records, and retains their source locations. Investigators can review identity candidates, explore account routes and call patterns, and export selected findings with citations to the case ledger. The strongest contribution is the integration of these steps in one reproducible workflow.

Three different kinds of computation run in the product. **Pretrained extraction** reads text and proposes entity mentions. **Case analytics** compute structure and paths and fit an unsupervised transaction model on the current records. **Human review** records decisions about identities, places, legal mentions and leads. Separate research scripts fit and evaluate additional models. The application's Copilot is a bounded case lookup. [Workspace](../frontend/src/Workspace.jsx) · [API](../backend/maha/api.py) · [Analytics](../backend/maha/analytics.py)

## Technology and data path

```mermaid
flowchart LR
    A["React investigator workspace"] --> B["FastAPI and case authorization"]
    B --> C["File inspection, parsing, OCR and NER"]
    C --> D["SQLite sources, evidence and assertions"]
    D --> E["Case-scoped graph snapshot"]
    D --> F["Optional Neo4j projection"]
    F --> E
    E --> G["NetworkX and Isolation Forest"]
    D --> H["Original pages and review history"]
    G --> A
    H --> A
```

| Layer | Technology | Why it is used |
| --- | --- | --- |
| Web interface | React 19.3.1, React Router, Vite 7.3.7, Tailwind 4.3.5, plain CSS, Radix UI and Lucide | Lets investigators switch between cases, upload files and examine records without leaving the workspace. Vite forwards `/api` to the local backend. |
| Graphs and maps | vis-network 10.1.2, Three.js 0.187, React Three Fiber, Drei, D3 force layout, Canvas 2D, MapLibre GL 6.19 and PMTiles | vis-network renders the 2D graph and call network. Three.js renders the 3D network and individual statement view. The immersive 3D-style Timeline corridor is perspective drawing on a 2D canvas. MapLibre renders reviewed document places with locally served tiles. |
| API and credentials | Python 3.12, FastAPI 0.141.1, Uvicorn 0.53.0, Pydantic 2.13.5, optional Clerk | Pydantic validates inputs and FastAPI routes case operations. Clerk can gate entry to the frontend. The local bearer token independently authorizes API calls and resolves granted cases in the ledger. |
| Evidence and graph storage | SQLite, plus optional Neo4j 5.26 Community via Docker Compose and Python driver 6.3.1 | SQLite stores originals, evidence, assertions and review events. Neo4j is a revision-checked projection. SQLite serves a scoped graph when the Neo4j projection is unavailable or stale. |
| Documents and workbooks | pdfplumber, PDFium via pypdfium2, Pillow, Tesseract English, openpyxl, xlrd and msoffcrypto-tool | Reads digital PDF text, renders PDF pages, OCRs scans, handles Excel formats and opens supported encrypted workbooks for a request. Layout parsing and row validation are deterministic. |
| Analysis | NetworkX 3.6.1, scikit-learn 1.9.1, NumPy 2.5.3, spaCy 3.8.16 | Computes graph measures, ranks unusual transactions and extracts named entities. Each serves a different task with separate evaluation. |

Versions are from the local installed Python environment and the frontend npm lock. The development entry point is [VRITRA](http://127.0.0.1:5173/app). Uvicorn binds to loopback on port 8765. A built frontend can also be served by FastAPI. [Frontend lock](../frontend/package-lock.json) · [Vite proxy](../frontend/vite.config.js#L15) · [Python lock](../backend/requirements.lock) · [Compose](../compose.yaml) · [Run instructions](../README.md#local-setup)

### What a source becomes

1. **Source.** SQLite retains a source blob and SHA-256 hash. The narrative JSON upload normalizes case metadata before retaining its JSON. Original PDFs and supported encrypted statements retain their uploaded bytes.
2. **Evidence.** A record has a case, import, source and stable locator. Locators include page/table/row and bounding box, CSV record or line range, workbook sheet/row, or character span in extracted text. The record keeps its extraction method, version, event time, time basis and ingestion time.
3. **Assertions.** Adapters add typed entities and links to the graph when their data contract supports that. A generic OCR mention or legal NER label can remain evidence-only. A transfer's sending account, receiving account and time come from a validated source row. Exact repeat imports reuse the observation, while invalid records can be quarantined with reasons.
4. **Review and reporting.** A finding points back to the evidence. A manual decision has a reason, actor and time. A source replay compares a saved observation with the original. Page rendering and original downloads check source access.

This distinction is why a person named by NER, a postal address in a document and the sender on a wire have different meanings. [Ledger writes](../backend/maha/store.py#L287) · [Graph snapshot](../backend/maha/graph.py#L117) · [Evidence endpoints](../backend/maha/api.py#L541)

## What happens behind every tab

### Overview

- The workspace calls `GET /api/me` and `GET /api/cases` with the local token. It uses the stored case preference and loads `/api/graph?case=` and `/api/analysis?case=`. Switching cases cancels stale requests and updates the persisted preference.
- Status cards use case and analysis data. The graph preview renders the authorized snapshot. Creating a case gives its creator access. **Sample datasets** loads bundled fictional fixtures into the selected case.
- The tab reuses the shared result engine. Its counts and preview have no separate model. [Workspace load](../frontend/src/Workspace.jsx#L173) · [Cases and samples](../backend/maha/api.py#L337)

### Dossiers

- **Run case analysis** sends `POST /api/cases/{case_id}/train`. It requires a case with graph facts, computes the analysis and records timestamp, counts and status. The endpoint name is legacy terminology. The persisted run record contains metadata. Models and metrics can be computed again on subsequent analysis requests.
- The dossier builder assembles a person record from case roles, account assertions, prior records, calls, neighboring entities, structural metrics and related findings where present. Ordinary cases get evidence-linked dossiers. The historical organizer score and designation are explicitly limited to the bundled Exchange sample and require its evidence lineage.
- `GET /api/dossier/{id}` returns the sourced dossier as authorized JSON and records an export event. “Case role” means an assertion drawn from a record and retains that provenance. [Analysis action](../backend/maha/api.py#L425) · [Dossier response](../backend/maha/api.py#L514) · [Dossier builder](../backend/maha/suspects.py#L131) · [Exchange scope](../backend/maha/store.py#L147)

### Connections

- Reads `connection` findings from the shared `/api/analysis?case=` response. NetworkX builds a simple projection using allowed relationship types. Documents, self-links and the direct account-to-account transfer shortcut are outside the structural calculation. Transaction-leg direction is corrected for the directed graph.
- **Degree** measures direct connectivity. **Betweenness** estimates how often a node lies between other nodes, using up to 100 sampled nodes with seed 42. **PageRank** measures importance through incoming connections in the directed projection. **Louvain** partitions the unweighted graph by community structure. The analysis emits structural leads around the top ten PageRank nodes with supporting evidence.
- A wider authorized query can surface shared entities across cases. The main workspace requests the active case. Structural scores describe the observed network's topology. [Network projection and metrics](../backend/maha/analytics.py#L12) · [Connection findings](../backend/maha/analytics.py#L68)

### Flagged behavior

- The same analysis response contains two types of findings. **Isolation Forest** ranks unusual comparable transactions. **Fund flow** follows directed `TRANSACTED_WITH` edges in strictly increasing time, within the same currency and time basis. The path search uses a default five-hop bound, up to 50 results and an exploration budget of 20,000 edges.
- The path represents an ordered set of observed transfers. The rule checks neither balance continuity between edges nor whether the same funds funded every hop. The chronological constraint prevents same-day date-only records from supplying a time order.
- The analyst can save `relevant`, `not_relevant`, or `insufficient_evidence` plus a reason with `POST /api/leads/{id}/review`. The case stores the decision and history and exports its sources. [Flow and anomaly code](../backend/maha/analytics.py#L29) · [Lead review](../backend/maha/api.py#L675)

### Graph Explorer

- `GET /api/graph?case=` returns nodes and edges with constituent assertions and evidence IDs. The API audits graph reads. The snapshot resolves accepted identity links for display and retains the underlying evidence. The 3D mode also requests `/api/timeline?case=` for additional dated observations.
- The **2D map** uses vis-network. The **3D Network** uses React Three Fiber, Three.js and client-side force layout. The **Timeline corridor** arranges actual dates into frames, places an event above its IST time on the floor, and groups equal or unrecorded times appropriately. The bright frame follows the current date. Selecting an account emphasizes its direct links, and source-to-destination arrows follow recorded transfers. The side panel labels incoming/outgoing relative to the selected account.
- Layout positions aid navigation. Multiple days can remain visible at once, so a projected line may pass near an unrelated node. **The recorded endpoint and source row establish the connection.** Account ownership is a separate relation with a static line. [Snapshot](../backend/maha/graph.py#L117) · [Frontend entry point](../frontend/src/components/GraphExplorerTab.jsx) · [3D network](../frontend/src/components/three/Graph3D.jsx) · [Timeline renderer](../frontend/src/components/three/corridorEngine.js)

### Resolution

- `GET /api/candidates?case=` uses an unmerged snapshot. Python `SequenceMatcher` compares case-folded, whitespace-normalized person names. The default threshold is 0.90 and the default comparison budget is 20,000 pairs. Conflicting explicit authoritative IDs block a candidate. The percentage measures similarity between strings.
- The UI displays original source references for both sides. Accepting, rejecting and undoing a candidate uses `POST /api/candidates/{id}` with a reason. Acceptance checks all already-accepted links in the affected identity components for conflicting authoritative IDs. The snapshot applies accepted matches and aggregates assertions and evidence for the resulting display node.
- This is rules-based human-reviewed identity resolution. Phone subscriber attribution, cross-format account identity and transliteration need separate evidence or evaluation. [Candidate algorithm](../backend/maha/nlp.py#L82) · [Decision validation](../backend/maha/api.py#L634) · [Merged projection](../backend/maha/graph.py#L155)

### Timeline

- `GET /api/timeline?case=` collects timed graph nodes, call edges, synthetic location/context records and confirmed dated place observations. The API keeps normalized timestamps and date precision. The UI displays IST. A source with only a date displays only a date.
- `/api/places/{case}` supplies document mentions and review status. The importer extracts place names using NLP and explicit wording patterns. Candidate geocoding uses the bundled India catalogue or a configured loopback Nominatim service. Reviewers confirm an area or site; reported presence can be linked to an existing person in the same case. A city reference is an area-level location.
- **Synthetic coordinate tools** support demonstration observations, reported accuracy radii, time windows and proximity checks. Distance uses a great-circle calculation and reports how uncertainty affects the estimate. The tool can compare different reported devices within a time tolerance. The street map reads local PMTiles archives with an India overview and street detail near Bengaluru and Mysuru when installed. Elsewhere the Natural Earth outline can provide context.
- These views display evidence and supplied measurements. They establish what a source reports and which location match the investigator reviewed. [Timeline and places APIs](../backend/maha/api.py#L799) · [Place lookup](../backend/maha/places.py) · [Location math](../backend/maha/locations.py) · [Map coverage](design/location-timeline.md)

### Import records

- **File inspection** uses `POST /api/intake/{case}/inspect`. It checks file signatures and headers and may run a bounded scan to suggest a reader. The investigator can correct the suggestion. The inspection is a read-only step and uses heuristics.
- **FIR, judgment or pasted text** uses the raw-text or document import routes. Digital PDF text is preferred when usable. PDF scans and JPEG/PNG can use local English Tesseract. Generic NER, legal NER, printed field patterns and place extraction produce source-linked observations. Structured narrative JSON can carry explicit synthetic person IDs, case roles and account ownership templates and create corresponding graph relationships.
- **Bank statement** uses `/api/import/bank-statement/{case}`. Supported formats include digital or scanned PDFs, supported image formats including TIFF, and XLSX/XLS. The reviewer can preview accepted and rejected rows, map column aliases, select page ranges, correct eligible rows and check balances and recognized summary totals. Protected files are opened using the request's password. The stored original keeps its encryption. Saving as statement evidence preserves rows for review and the money-flow explorer. Publishing later creates permitted graph facts subject to the case budget.
- **Wire and call reports** use `/api/report-intake/{kind}/{case}`. Import reads a PDF or supported scan, asks for a timezone when none is printed, and accepts manual column mapping or dividers. Review previews have a digest that binds input bytes, settings and reviewed rows. A change requires another preview. Partial imports require acknowledgement of unreadable rows or skipped pages. Wire reports publish namespaced accounts, transactions and directional relationships. Reviewed call reports populate a separate report explorer.
- **Structured adapters** also recognize exact schemas for IBM-format transfers, narrative JSON, synthetic CDR CSV, FIR history and the legacy fixed-layout PDF fixture. The standard raw upload cap is 25 MiB. Document and report reading is bounded, typically 20 PDF pages and 20 megapixels per OCR image. Statements allow up to 200 selected PDF or TIFF pages, 48 columns and a default 5,000-row budget. General document extraction has a 100,000-character cap. [Intake API](../backend/maha/api.py#L940) · [Inspection heuristics](../backend/maha/intake_profile.py) · [Report parser](../backend/maha/report_intake.py) · [Statement parser](../backend/maha/statements.py) · [Resource limits](resource-management.md)

### Quality

- `GET /api/quality?case=` lists recent visible imports with accepted, repeated and quarantined counts. Specialized endpoints offer paged statement and wire rows, source positions, balance reconciliation, and original-page preview. An investigator can rename a statement, recover a range, publish staged rows to the graph, or delete the statement from the case.
- The **statement row replay** endpoint hashes and reparses the retained source at the saved locator. Encrypted sources require the original password again. The **judgment review** endpoint supports approval, correction and rejection. Corrections use an allowed label and original excerpt offsets. The review's previous ID guards against stale edits and originals remain traceable.
- The **individual statement graph** uses `/api/quality/{id}/money-flow`. It aggregates normalized debits and credits with Decimal arithmetic, filters by date, direction, status and party, and draws an account-centric Three.js view. A printed identifier can group payments. A narration label, payment channel or unresolved bucket carries weaker evidence. Owner confirmation links that statement account to an authorized person using a recorded decision. The wire importer uses its own account namespace.
- The **call report explorer** uses `/api/quality/{id}/call-report`. It groups saved caller-to-callee rows into directed edges with call counts, supports time and phone filtering and opens the original page row. The browser previews up to the latest 180 matching calls in the graph and paginates the table. A printed phone number shows a report endpoint. It does not establish the named subscriber.
- The evidence drawer is shared across tabs. It can open the retained passage and source page with locator and timestamps. A source shared across cases requires all relevant source grants. [Quality routes](../backend/maha/api.py#L687) · [Call and wire routes](../backend/maha/api.py#L1089) · [Payment grouping](../backend/maha/statement_flow.py) · [Judgment review](../backend/maha/judgment_review.py)

### Audit

- `GET /api/audit?case=` returns case-scoped activity such as imports, graph reads, evidence access, analyses and exports, with actor and timestamps. The view shows the most recent 200 entries.
- A separate on-demand evidence audit reopens a bounded sample and tests source hashes and locator fidelity. Unsupported or unreplayable observations are reported separately. A matching source hash or locator measures traceability or fidelity. Investigative relevance remains a reviewer decision.
- The local ledger persists actions. Its presence does not by itself provide independent tamper-evident custody. [Audit routes](../backend/maha/api.py#L541) · [Audit service](../backend/maha/audit_evidence.py) · [Ledger history](../backend/maha/store.py#L543)

### Benchmarks

- `GET /api/benchmarks` reads existing Montagna, Elliptic, IBM, NLP, evidence-audit and demo JSON reports under `artifacts/evaluation`. It skips missing files and strips the optional IBM source line index.
- Opening the tab reads experiment output. It performs no fit and does not apply those benchmark models to the current case. Dedicated ICIJ, InLegalNER and organizer reports have separate artifacts.
- One deployment gap is that the Benchmarks API is token-gated but reads its optional evidence-audit artifact globally. That file can contain case/evidence identifiers for sample entries. An operational deployment would need a sanitized public benchmark snapshot or case-scoped reporting. The on-demand audit endpoint uses case grants. [Benchmark route](../backend/maha/api.py#L775) · [Audit artifact generation](../backend/maha/audit_evidence.py#L163)

### Shared controls and export

- The authorized account sees only its case grants. The browser keeps the MAHA bearer token in memory and clears it on reload or lock. Backend permissions operate independently of the optional Clerk frontend gate.
- **Export report** returns JSON containing analysis, decisions and cited evidence for the authorized scope and records the export. Raw source files have separate authenticated endpoints. The legacy charge-sheet and automated adjudication endpoints return HTTP 410.
- The internal Copilot endpoint does a deterministic lookup against authorized names and IDs, limited to three matches. Its output depends on stored case data and uses no generative language model.
- The graph projection has default budgets of 2,000 nodes and 20,000 facts. The ledger checks import capacity transactionally, and heavier benchmark datasets are analyzed outside the interactive graph. [Access](../backend/maha/api.py#L258) · [Lookup](../backend/maha/api.py#L529) · [Export](../backend/maha/api.py#L1156) · [Projection budget](../backend/maha/graph.py#L173)

## ML and algorithm inventory

### Models the live workspace uses

| Model | Training provenance | When and why VRITRA uses it | Output and boundary |
| --- | --- | --- | --- |
| Tesseract English OCR with `eng` data | Uses the locally installed or bundled pretrained English OCR data. The repository does not record the exact training inventory for the binary's installed `eng.traineddata`. VRITRA does not retrain it. | Converts image-only pages to text. Word-level TSV helps locate table columns and cells on scanned bank, call and wire reports. | Characters and word positions. Downstream layout rules, NER and reviewer checks supply interpretation. [OCR invocation](../backend/maha/document_intake.py#L43) · [Tesseract English model artifact](https://github.com/tesseract-ocr/tessdata/blob/main/eng.traineddata) |
| spaCy `en_core_web_sm` 3.8.0 | Pretrained by spaCy's publisher. The model card names OntoNotes 5 and ClearNLP conversion. Its domain is general written English. VRITRA loads packaged weights through the Python lock. | Reads generic names, organizations and places in pasted text, FIR extracts and synthetic narrative spans. Explicit rules add relations only where the input format asserts them. | Named spans, source offsets and extraction metadata. A name mention does not establish a person's identity or role. [spaCy model card](https://spacy.io/models/en/#en_core_web_sm) · [NLP adapter](../backend/maha/nlp.py#L10) |
| OpenNyAI `en_legal_ner_sm` 3.2.0 | Publisher-trained on InLegalNER Indian court judgment annotations. The published corpus has 46,545 annotated entities across 14 types. The small model uses a token-to-vector and NER pipeline. The locally compatible artifact was reserialized for spaCy 3.8.16, with equal predictions against the original on the evaluated test file. | Extracts legal names and roles such as judge, lawyer, witness, petitioner, respondent, court, case number, statute and provision from English judgments. Users can approve, correct or reject each mention. | An extracted span and role label, with review history. OpenNyAI reports 74.87% F1 for this small model. The local 4,501-record test gave 0.740 exact span-and-label micro F1. On five pooled person roles, local exact-span F1 was 0.839 for legal NER and 0.308 for generic NER. Those are judgment-domain measurements. [OpenNyAI model card](https://huggingface.co/opennyaiorg/en_legal_ner_sm) · [InLegalNER paper](https://arxiv.org/abs/2211.03442) · [Local evaluation](evaluation/inlegalner.md) |
| scikit-learn Isolation Forest | Fits in memory on the **selected case's eligible transaction nodes**, grouped by source dataset, payment currency and whether only the date is known. Each group needs at least eight rows. No fraud labels are supplied to the fit. | Gives an anomaly ranking even when the investigator has transactions without adjudicated labels. It is refit when the analysis result is computed. Breakwater's model input is the case's 13 INR wire transactions. | Up to five ranked leads per eligible group with feature values and evidence IDs. It uses 200 trees, seed 42 and `contamination='auto'`. It ranks negative `score_samples` on the same group it fitted. [Implementation](../backend/maha/analytics.py#L93) · [Isolation Forest API](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.IsolationForest.html) |

**What features does Isolation Forest see?** Timestamped rows use `log1p(amount_paid)` and the hour from the normalized event timestamp. Date-only rows use `log1p(amount_paid)` alone. It does not use complainant statements, names, balances, graph influence, transaction counts per phone or defendant labels as inputs. Random trees split values and tend to isolate unusual observations in fewer steps. The workspace takes the highest scores directly and does not apply a calibrated production alert cutoff. A normal group can still have five ranked rows. Date-only statements can contribute if transaction nodes have been published and the group reaches the minimum. Breakwater's statement was saved for account-level review, so its eight rows are not part of the wire fit. [Live feature construction](../backend/maha/analytics.py#L93) · [Statement publication](../backend/maha/api.py#L766) · [Isolation Forest algorithm](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.IsolationForest.html)

### Algorithms and rules used without model fitting

| Feature | Method and rationale |
| --- | --- |
| File routing and columns | Magic bytes, expected layouts, recognizable headers, bounded OCR and manual mappings. A scanner records and validates structure without training a format classifier. |
| Digitized financial values | Decimal amounts, field normalization, direction markings and balance arithmetic. This catches arithmetic discrepancies and maintains monetary precision. |
| Names and identities | Normalized name similarity proposes cases to inspect. Explicit identifier and reviewer decisions control accepted identity links. |
| Network structure | Degree, sampled betweenness, PageRank and Louvain summarize edges within the current graph. These algorithms use the observed graph directly. |
| Money routes | Bounded traversal of authorized, dated and directed transfer edges. It answers whether records form an ordered route or cycle. |
| Location | NLP and phrases propose place mentions. Gazetteer matching and optional local geocoding propose candidates. Haversine and reported radius bounds compute distances. |
| Exchange organizer score | A hand-authored weighted rule for one bundled fictional package. It uses source role cues and selected graph, financial, telecom and prior-record signals. It has no trained weights, and applies only when the Exchange evidence scope check succeeds. |
| Timeline and highlights | Frontend geometry based on event dates, times and source edges. Colors and arrows encode navigation, relationship type and recorded direction. They provide no independent risk score. |

[Parser routing](../backend/maha/intake_profile.py) · [Analytics](../backend/maha/analytics.py) · [Resolution](../backend/maha/nlp.py#L82) · [Exchange sample rule](../backend/maha/suspects.py#L35)

### Models trained offline by the project

| Experiment | Dataset and fitting | Observed result and intended use |
| --- | --- | --- |
| Elliptic supervised Random Forest | Public Elliptic Bitcoin transaction benchmarks contain 203,769 nodes and 234,355 reported edges. The experiment uses 93 local predictors and excludes time step, IDs, labels and 72 aggregate features from input. Fits a class-balanced 300-tree forest on labeled steps 1–29, tunes the cutoff on labeled steps 30–34 and tests on labeled steps 35–49. Unknown labels are excluded from the supervised fit and metrics. | Test precision 0.9005, recall 0.7018, F1 0.7888 and AP 0.7824. A labeled Bitcoin classification benchmark. [Implementation](../backend/maha/benchmark.py#L89) · [Results](evaluation/elliptic-evaluation.json) |
| Elliptic unsupervised Isolation Forest | Fits 200 trees on every transaction in steps 1–29, including unlabeled ones. The labeled validation set chooses the cutoff and the labeled held-out set measures performance. | Test precision 0.0651, recall 1.0000, F1 0.1223 and AP 0.0386. At the chosen cutoff it flags 16,627 of 16,670 labeled test rows, including 15,544 false positives. This shows how high recall can coexist with an unusably broad threshold. [Results](evaluation/elliptic-evaluation.json) |
| IBM HI-Small unsupervised Isolation Forest | The project's profile counted 5,078,345 synthetic transactions. A seed-42 reservoir of 50,000 spans the source file and is chronologically split into 29,997 training, 10,003 validation and 10,000 test rows, preserving timestamp ties. Uses log amounts sent and received, hour, and one-hot currency/format. The preprocessing fits on training data. The 200-tree model fits without labels and tunes the cutoff against labeled validation F1. | On the 10,000-row test with 17 positives, 2 true positives and 1,125 false positives give precision 0.001775, recall 0.11765 and AP 0.001764. Baseline on synthetic transactions. [Profile](evaluation/ibm-profile.json) · [Implementation](../backend/maha/benchmark.py#L142) · [Results](evaluation/ibm-evaluation.json) |
| MAHA research passage ranker | Balanced logistic regression over unigram/bigram TF-IDF, lexical cue, query and passage-position features, with per-document weighting. The saved fit reports 21 development sources, 343 candidate units and 22 annotated positives. Other units serve as weak negatives. The full private collection includes court opinions, agency reports, news and fiction; the training subset is smaller. | In the saved 20-annotation test, learned retrieval found 14 in the top five and the keyword baseline found 17. It is a separate passage-retrieval experiment with mixed results. [Training code](../scripts/train_case_passage_ranker.py#L69) · [Corpus history](evaluation/case-text-corpus.md) |
| MAHA research organizer actor linker | Balanced logistic regression over dictionary-vectorized candidate traits, paired with spaCy and local syntax and wording rules. The documented fit used 22 reviewed candidate examples including 15 positives. Cases are separated by group in experiment splits. | Latest recorded top-ten regression spans 59 documents across 56 case groups. Retrieval surfaced evidence for 44 expected actor links. The hybrid recovered 34, with 7 candidate-generation misses and 3 filtering misses. This run included sources used in rule refinement. [Training code](../scripts/train_case_actor_linker.py#L192) · [Recorded regression](evaluation/case-text-corpus.md#pooled-document-regression) · [Standalone prediction entry point](../scripts/predict_case_document.py) |

**These offline estimators do not feed the dashboard.** The prototype uses separate training and evaluation commands with saved metrics, while the case workspace computes its own lead ranks from its selected evidence.

### Datasets evaluated without training a new live model

- **Montagna Operation.** Small anonymized Mafia network used to examine rank and community behavior against provided roles and clans. The local meeting projection had 95 nodes and 248 links. The phone projection had 94 nodes and 120 links, with 46 shared nodes. Louvain adjusted Rand index was about 0.410 and 0.370 on the labeled subsets. Boss ranks were mixed. This is a structural sanity check on one historical network. [Montagna data and results](evaluation/montagna.md)
- **ICIJ Offshore Leaks.** Used for name collision and graph workload research. The local workload used 22,989 sample nodes and 3,389 edges and found 104 exact-normalized name-collision groups. Presence in the database is no crime label. [Local benchmark entry point](../backend/maha/icij_benchmark.py) · [ICIJ Offshore Leaks database](https://offshoreleaks.icij.org/)
- **InLegalNER.** Used for verifying pretrained legal extraction and checking the local compatibility serialization. The model above was trained by OpenNyAI. The local 4,501-record test is an evaluation run.
- **River Lantern and Breakwater.** Authored investigations with known answer keys, used for ingestion, source replay, review, graph navigation and interpretation exercises. They test that the workflow can carry chosen evidence through the system.

## Project Breakwater as a complete worked case

The live case is `DEMO-BREAKWATER`. Its exhibits are fictional and informed by a documented public fraud case. The rehearsal used a separate ledger and tested the review decisions before presentation.

| Exercise | Rehearsal outcome |
| --- | --- |
| Load the evidence | 60 observations across six sources, including 13 wire rows, 8 statement rows and 4 scanned call rows. Five PDFs were recovered byte-for-byte. |
| Check the bank statement | All seven adjacent balance transitions matched. Printed counts and totals matched 5 debits and 3 credits, ₹11.40 lakh out and ₹21.70 lakh in. The ending balance was ₹11.10 lakh. |
| Follow the money | The ordered loop was `BW-W02 → BW-W03 → BW-W04`, returning ₹9.50 lakh to BW-101. The preceding ₹12 lakh payment, `BW-W01`, came from GRANT-01. OPS-02 belongs to the separate routine payments branch. |
| Compare behavior with evidence | The live ranker surfaced `BW-CONTROL`, the documented ₹12.50 lakh emergency-pump payment. It provides a control for demonstrating why source review changes the interpretation of a score. |
| Resolve names and places | The Devika Sen name-only occurrence yielded two candidate pairs. The custody exhibit supports director BW01, and BW09 is the distinct witness. The Bengaluru mention could be confirmed at area precision. |
| Analyze and review | The rehearsal graph after review had 38 nodes and 57 edges. It produced four sourced dossiers. The cycle review was saved, and all cited cycle evidence was present in the exported report. |
| Interpret model scope | The bank statement owner association and the graph's wire accounts are held separately. Use the printed reference to reconcile them. The telecom report stays in its own explorer. Organizer scoring is outside this fresh case's scope. |

[Presentation guide](../data/demo_cases/demo-breakwater/DEMONSTRATION.md) · [Verified rehearsal aggregates](../data/demo_cases/demo-breakwater/verified-results.json) · [Karnataka demo guide](../data/demo_cases/demo-breakwater-karnataka/DEMONSTRATION.md)

## Novelty in the Indian context

**Assessment.** VRITRA shows a useful integration of known methods for an Indian-oriented classroom investigation. Public precedents cover every broad capability class, including cross-source criminal intelligence, FIR digitization, financial network analytics, bank statement analysis and source-linked investigations. The available evidence supports a project-level contribution in workflow and interaction design. A national first or proven advantage over deployed systems would require a systematic comparison and independent evaluation.

| Public comparator | Publicly documented overlap | What VRITRA demonstrates |
| --- | --- | --- |
| **CCTNS and ICJS** | MHA documents digital FIR and case processes, national search, standardized investigation forms and exchange with courts, prisons, forensics and prosecution. [CCTNS scale and forms](https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=2238241&lang=1&reg=3) · [ICJS integration](https://www.mha.gov.in/MHA1/Par2017/pdfs/par2022-pdfs/LS-05042022/480.pdf) | A local, manually supplied case-packet analysis flow linked to individual pages, source rows and reversible reviews. |
| **NATGRID and GANDIVA** | The government describes authorized multi-source intelligence across banking, telecom, immigration and travel, with GANDIVA supporting analysis. [Government backgrounder](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2275007&lang=2&reg=48) | A reproducible sandbox for evidence uploaded to a single case, with user-controlled interpretation of links and dates. |
| **FIU-India FINnet 2.0** | The FIU annual report describes collection, validation, enrichment, entity/relation resolution, risk analytics and dissemination to law-enforcement agencies. [FIU annual report, pp. 74–77](https://fiuindia.gov.in/pdfs/downloads/AnnualReport2024_25.pdf) | Case-level exploratory ranking, known answer keys and original-row review. Regulatory intelligence and national reporting operate at a different scale. |
| **I4C CFCFRMS and Suspect Registry** | MHA describes coordination for immediate financial cyber fraud reporting, bank response and sharing identifiers through the registry. [Lok Sabha reply](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290377&lang=2&reg=3) | Retrospective review of supplied records and their provenance in a local teaching case. |
| **Commercial forensic analysis** | iAcuity FundTrail documents statement/ledger intake, anomalies and fund-flow mapping. CypherIQ describes an offline forensics deployment. Martion describes graph-to-source pages and evidence review. These are publisher descriptions. [FundTrail Sentinel](https://www.iacuityfintech.com/fundtrail-sentinel) · [CypherIQ](https://cyphersol.co.in/cypheriq-forensic-accounting-tool) · [Martion Investigator](https://smartionix.com/investigator/) | A demonstrable intersection of scanned FIR and judgment review, manual identity decisions, separate statement and call explorers, and a navigable IST case timeline. |
| **Adjacent student project** | NetIntel publicly describes police, financial and call intake, an evidence-backed graph, scoped review, centrality and synthetic evaluation. This is the project's own account of its work. [NetIntel repository](https://github.com/Kartikeya-trivedi/netintel) | The presence of comparable student work makes the specific controls, UI execution and reproducible demo more valuable than a broad novelty claim. |

**Defensible presentation sentence:** “We built an Indian-oriented, evidence-first workspace that lets an investigator move from a scanned complaint and a bank or call report to a source-linked graph, review a plausible identity match, and trace a dated transfer route back to the original record.”

The distinctive parts you can show are the **end-to-end case experience**, **exact time at the base of each event**, **separate case, statement and call views**, **source-page replay**, and **the demonstration of a plausible false alarm and same-name control**. Individual methods here are established. The public descriptions above cannot establish which exact combinations are absent in closed products.

## What still limits the current evidence

- **Source and format coverage.** Controlled and representative printed English are supported. Reliable intake across Indian languages, handwriting, camera scans, every bank layout and every telecom format needs measured field-level verification.
- **Cross-modal identity.** Wire accounts, statement account keys, people and printed phone numbers can describe related real-world objects. Their namespaces and review flows are distinct. A supported future bridge needs authoritative, source-linked identities and time-bounded ownership or subscription.
- **Case analysis gating.** An evidence-only case can have valid OCR and reviewable records with zero graph facts. The analysis action still requires facts. Imported evidence may also change what a fresh result shows while the earlier saved run counts remain.
- **Validation.** Main evidence so far comprises software tests, synthetic end-to-end rehearsals and modality-specific benchmarks. There is no independently measured cross-source identity accuracy, false lead rate on representative authorized cases, field trial result, or verified scale beyond the interactive budgets.
- **Deployment controls.** The local ledger is suitable for the demo workflow. An operational deployment needs a security and access review, case-scoped benchmark artifacts, independent tamper evidence, backup and retention verification, and representative performance tests. Resetting a case and purging retained sources are different operations.

## Questions your professor may ask

**What did you train yourselves?** In the live app, Isolation Forest fits the selected case's transactions. Offline we fitted Elliptic and IBM benchmark estimators and two organizer text research models. The general and legal NER weights are from their publishers. OCR uses existing English training data.

**Can the system tell who committed the crime?** It can identify what the sources record, suggest identity matches and surface unusual transactions or paths. The Breakwater evidence supports asking why the transfer route occurred and which Devika Sen signed a record. It leaves intent, exact fund continuity and criminal liability for further investigation.

**Why both SQLite and Neo4j?** SQLite keeps original bytes, permissions, assertions and decisions together. Neo4j provides a queryable graph projection. Revision checks preserve a consistent scoped read through SQLite during sync or outages.

**Why use Isolation Forest when the offline scores vary so much?** It works without case labels and provides a way to rank uncommon amounts or hours. The poor results on some benchmarks are a reason to show the scores as leads and validate them against evidence before acting.

**How do you know a connection has evidence?** The graph returns evidence IDs for the underlying assertions. The investigator can open the source page, row or passage, inspect its extraction basis and record a decision. The export carries those references.

**How new is this?** India already operates and develops tools for those problem classes. Our contribution is the particular way we combine local intake, provenance, visual timelines and reviewer control in a working study case. A country-wide uniqueness claim would need stronger evidence.

## Verification for this review

- The current backend test suite passed **102 tests**. Two tests that require a running, seeded Neo4j instance were skipped.
- The Breakwater API rehearsal in a separate ledger exercised all six exhibit imports, statement balance reconciliation, evidence row replay, candidate acceptance/rejection, place confirmation, legal-mention review, graph analysis, a manually reviewed fund-flow lead and JSON report export. The live demo keeps decisions pending for presentation.
- Current graph interactions and direction indicators were checked through a frontend build and an isolated Chrome run using Breakwater.
