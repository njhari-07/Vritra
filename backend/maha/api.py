import csv
from contextlib import asynccontextmanager, closing
from datetime import date, datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
from secrets import token_hex
from threading import Event, Thread
from typing import Literal
from fastapi import FastAPI, Depends, HTTPException, Query, Request
from fastapi.responses import Response, FileResponse, JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field
from python_multipart.exceptions import MultipartParseError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from .store import ImportSettingsConflict, Store, now, uid
from .limits import ResourceLimitError
from .project_paths import PROJECT_ROOT
from .graph import snapshot, synchronize_projection
from .analytics import analyze, fund_flow
from .nlp import candidates
from .judgments import judgment_records
from .document_intake import extract_document, render_source_page
from .judgment_review import ReviewConflict, load_review, save_review
from .statement_flow import statement_flow, statement_flow_rows
from .suspects import compute_suspect_dossiers
from .ingestion import ibm_records, narrative_records, cdr_records, pdf_records, history_records, json_row
from .intake_profile import inspect_intake
from .report_intake import REPORT_DATASETS, report_rows
from .places import document_place_records, lookup_place
from .court_data import SAMPLE_PACKAGES, sample_case_sources, seed_case_evidence
from .locations import (
    DATASET as LOCATION_DATASET, EARTH_RADIUS_M, LOCATION_HEADER, csv_bytes, location_records,
    pair_matches, place_matches, synthetic_location_scenario, timestamp, window_observations,
)
from .statements import (
    CURRENCIES, IMAGE_EXTENSIONS, MAX_BYTES, METHOD as STATEMENT_METHOD, STATEMENT_DATASET,
    saved_statement_reconciliation, statement_layout_page, statement_page_coverage, statement_preview, statement_reconciliation,
    statement_records, statement_rows, stored_statement_row,
    validate_statement_layout,
)


class StatementRequestTooLarge(MultiPartException):
    pass


async def read_raw_upload(request):
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES:
            raise HTTPException(413, '25 MiB upload limit exceeded')
        chunks.append(chunk)
    return b''.join(chunks)


def clean_statement_name(value):
    name = value.strip() if isinstance(value, str) else ''
    if not 1 <= len(name) <= 100 or not any(char.isalnum() for char in name) or not all(
        char.isalnum() or char in " -–—_.'()" for char in name
    ):
        raise HTTPException(422, 'Use up to 100 characters for the statement name. Letters, numbers, spaces, and simple punctuation are allowed.')
    return name


async def read_statement_form(request, *, with_file):
    limit = MAX_BYTES + 32 * 1024 if with_file else 16 * 1024

    async def bounded_stream():
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > limit:
                raise StatementRequestTooLarge('Statement request exceeds the upload limit')
            yield chunk

    if request.headers.get('content-type', '').split(';', 1)[0].lower() != 'multipart/form-data':
        raise HTTPException(422, 'Submit the statement as a multipart form')
    try:
        form = await MultiPartParser(
            request.headers, bounded_stream(), max_files=int(with_file),
            max_fields=7 if with_file else 1, max_part_size=16 * 1024 if with_file else 4096,
        ).parse()
    except StatementRequestTooLarge as exc:
        raise HTTPException(413, exc.message) from None
    except (MultiPartException, MultipartParseError):
        raise HTTPException(422, 'Invalid statement upload form') from None
    try:
        password = form.get('password', '')
        if not isinstance(password, str) or len(password) > 1024:
            raise HTTPException(422, 'Invalid password field')
        if not with_file:
            return password
        name = clean_statement_name(form['statement_name']) if 'statement_name' in form else None
        source = form.get('file')
        currency, date_order = form.get('currency'), form.get('date_order')
        if not isinstance(source, UploadFile):
            raise HTTPException(422, 'Choose a statement file')
        if not isinstance(currency, str) or currency not in CURRENCIES or date_order not in ('DMY', 'MDY'):
            raise HTTPException(422, 'Choose a statement currency and date order')
        raw_layout = form.get('column_mapping', '')
        manual = None
        if raw_layout:
            try:
                if not isinstance(raw_layout, str):
                    raise ValueError('Invalid statement column mapping')
                try:
                    layout = json.loads(raw_layout)
                except (json.JSONDecodeError, RecursionError):
                    raise ValueError('Invalid statement column mapping') from None
                manual = validate_statement_layout(layout)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
        raw_corrections = form.get('row_corrections', '')
        corrections = {}
        if raw_corrections:
            try:
                if not isinstance(raw_corrections, str):
                    raise ValueError
                corrections = json.loads(raw_corrections)
            except (ValueError, RecursionError):
                raise HTTPException(422, 'Invalid statement row corrections') from None
        pages = form.get('pdf_pages', '')
        if not isinstance(pages, str) or len(pages) > 32:
            raise HTTPException(422, 'Enter a PDF or TIFF page range such as 1 or 1-10')
        page_range = None
        if pages.strip():
            match = re.fullmatch(r'\s*([0-9]+)(?:\s*[-–]\s*([0-9]+))?\s*', pages)
            if match is None:
                raise HTTPException(422, 'Enter a PDF or TIFF page range such as 1 or 1-10')
            start = int(match[1])
            end = int(match[2] or match[1])
            if not 1 <= start <= end:
                raise HTTPException(422, 'Page numbers must start at 1 or later and be in ascending order')
            page_range = (start, end)
        content = await source.read(MAX_BYTES + 1)
        if len(content) > MAX_BYTES:
            raise HTTPException(413, '25 MiB upload limit exceeded')
        filename = Path((source.filename or '').replace('\\', '/')).name
        extension = '.pdf' if content.startswith(b'%PDF-') else next(
            (suffix for signature, suffix in IMAGE_EXTENSIONS.items() if content.startswith(signature)), '.xlsx')
        valid_suffixes = {'.jpg', '.jpeg'} if extension == '.jpg' else {extension}
        if extension == '.xlsx':
            valid_suffixes.add('.xls')
        if extension == '.tiff':
            valid_suffixes.add('.tif')
        if Path(filename).suffix.lower() not in valid_suffixes or len(filename) > 120:
            filename = 'bank-statement' + extension
        return content, filename, password, currency, date_order, page_range, manual, corrections, name
    finally:
        await form.close()


class JudgmentReview(BaseModel):
    decision: Literal['approved', 'corrected', 'rejected']
    reason: str = Field(min_length=3, max_length=2000)
    previous_id: int | None
    start: int | None = None
    end: int | None = None
    label: str | None = None


class Decision(BaseModel):
    state: Literal['accepted','rejected','revoked']
    reason: str=Field(min_length=3,max_length=2000)


class PlaceReview(BaseModel):
    status: Literal['confirmed', 'unresolved']
    match_id: str | None = Field(None, max_length=96)
    person_id: str | None = Field(None, max_length=160)


class Review(BaseModel):
    state: Literal['relevant','not_relevant','insufficient_evidence']
    reason: str=Field(min_length=3,max_length=2000)


class CopilotQuery(BaseModel):
    query: str=Field(min_length=1,max_length=1000)


class CreateCase(BaseModel):
    case_id: str=Field(min_length=2,max_length=64)


class StatementName(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class StatementOwner(BaseModel):
    account: str = Field(pattern=r'^[a-f0-9]{32}$')
    name: str = Field(min_length=1, max_length=100)
    person_id: str | None = Field(default=None, max_length=160)


class RawTextImport(BaseModel):
    text: str=Field(min_length=10,max_length=50000)
    title: str=Field(default="RAW-TEXT-INTAKE",max_length=120)
    source_type: Literal["police_fir", "court_judgment", "other"] = "police_fir"
    synthetic: bool = False


class TrainConfig(BaseModel):
    contamination: float=Field(default=0.05,ge=0.01,le=0.20)
    weight_financial: float=Field(default=35.0,ge=5.0,le=70.0)
    weight_court: float=Field(default=30.0,ge=5.0,le=70.0)
    weight_centrality: float=Field(default=20.0,ge=5.0,le=50.0)
    weight_cross_case: float=Field(default=15.0,ge=5.0,le=40.0)



def create_app(store=None):
    ledger=store or Store()
    bearer=HTTPBearer(auto_error=False)

    @asynccontextmanager
    async def lifespan(app):
        stop = Event()
        worker = None
        if os.getenv('NEO4J_URI'):
            worker = Thread(target=synchronize_projection, args=(ledger, stop),
                            name='maha-graph-sync', daemon=True)
            worker.start()
        try:
            yield
        finally:
            stop.set()
            if worker:
                await run_in_threadpool(worker.join, 2)

    app=FastAPI(title='VRITRA · Evidence workspace',version='0.1.0',lifespan=lifespan)

    @app.api_route('/api/map-assets/{asset}', methods=['GET', 'HEAD'], include_in_schema=False)
    def map_asset(asset: str):
        if asset in {'india.pmtiles', 'south-karnataka.pmtiles'}:
            media_type = 'application/octet-stream'
        elif re.fullmatch(r'noto-sans-\d{1,5}-\d{1,5}\.pbf', asset):
            media_type = 'application/x-protobuf'
        elif re.fullmatch(r'(light|dark)(@2x)?\.(json|png)', asset):
            media_type = 'application/json' if asset.endswith('.json') else 'image/png'
        else:
            raise HTTPException(404, 'Map asset unavailable')
        path = PROJECT_ROOT / 'data/private/map-assets' / asset
        if not path.is_file():
            raise HTTPException(404, 'Map asset unavailable')
        return FileResponse(path, media_type=media_type, headers={'Cache-Control': 'public, max-age=3600'})

    @app.exception_handler(ResourceLimitError)
    async def resource_limit(request,exc):
        return JSONResponse(status_code=413,content={'detail':str(exc)})

    def user(credentials:HTTPAuthorizationCredentials=Depends(bearer)):
        if not credentials:raise HTTPException(401,'Access token required')
        try:return ledger.authenticate(credentials.credentials)
        except PermissionError:raise HTTPException(401,'Invalid access token')
    def case_scope(u, target_case):
        if target_case is None:
            return u['cases']
        if target_case not in u['cases']:
            raise HTTPException(404, 'Case unavailable')
        return [target_case]

    def graph(u,target_case=None):
        return snapshot(ledger,case_scope(u,target_case))

    def evidence_exists(evidence_id, cases):
        try:
            ledger.evidence(evidence_id,cases)
            return True
        except KeyError:
            return False

    def results(u,target_case=None,*,include_unreviewed=False):
        active_cases=case_scope(u,target_case)
        g=snapshot(ledger,active_cases)
        # Keep cross-case correlation on the same scoped graph as the other findings.
        result=analyze(g)
        # Validate references against the ledger rather than assuming coverage from nonempty IDs.
        valid=[]
        for lead in result['leads']:
            try:
                for eid in lead['evidence_ids']:ledger.evidence(eid,active_cases)
                valid.append(lead)
            except KeyError:pass
        total=len(result['leads'])
        result['traceability_coverage']=len(valid)/total if total else None
        result['blocked_untraceable']=total-len(valid);result['leads']=valid
        with ledger.db() as db:
            reviews={r['id']:json.loads(r['data']) for r in db.execute('SELECT * FROM reviews') if set(json.loads(r['case_scope'])).issubset(active_cases)}
        for lead in valid:
            if reviews.get(lead['id'], {}).get('review_origin') == 'manual':
                lead['review']=reviews[lead['id']]
                lead['review_state']=reviews[lead['id']]['state']
        primary_case=target_case or (u['cases'][0] if u['cases'] else None)
        t_run=ledger.get_training_run(primary_case) if primary_case else None
        result['is_trained']=(t_run is not None)
        result['training_run']={k:v for k,v in t_run.items() if k in {
            'case_id','trained_at','nodes_count','edges_count','leads_count',
            'suspects_count','anomaly_status'
        }} if t_run else None
        result['active_case']=primary_case
        result['case_graph_size']=(len(g['nodes']),len(g['edges']))
        dossiers=[]
        if t_run or include_unreviewed:
            sample_roles = bool(target_case and ledger.is_exchange_sample(
                target_case, {eid for item in g['nodes'] + g['edges'] for eid in item['evidence_ids']}
            ))
            dossiers=compute_suspect_dossiers(g,valid,result['metrics'],score_sample_roles=sample_roles)
        filtered_suspects=[d for d in dossiers if d['evidence_ids'] and
                           all(evidence_exists(eid,active_cases) for eid in d['evidence_ids'])]
        result['suspects']=filtered_suspects
        kingpin_suspect=next((s for s in filtered_suspects if s.get('is_kingpin')), None)
        result['kingpin']={
            'scope': 'bundled synthetic sample review cue',
            'id': kingpin_suspect['id'],
            'name': kingpin_suspect['name'],
            'kingpin_score': kingpin_suspect.get('kingpin_score'),
            'syndicate_role': kingpin_suspect.get('syndicate_role'),
            'role_badge': kingpin_suspect.get('role_badge'),
            'reasons': kingpin_suspect.get('kingpin_reasons', []),
            'breakdown': kingpin_suspect.get('kingpin_breakdown', {})
        } if kingpin_suspect else None
        return result
    @app.middleware('http')
    async def headers(request,call_next):
        response=await call_next(request)
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Cache-Control']='no-store'
        response.headers['Referrer-Policy']='no-referrer'
        return response
    @app.get('/api/health')
    def health():return {'status':'ok','version':'0.1.0'}
    @app.get('/api/me')
    def me(u=Depends(user)):
        return {**u, 'active_case': ledger.workspace_case(u['name'], u['cases'])}

    @app.put('/api/workspace/case')
    def remember_case(body: CreateCase, u=Depends(user)):
        try:
            ledger.remember_workspace_case(u['name'], body.case_id)
        except PermissionError as exc:
            raise HTTPException(403, str(exc)) from None
        except KeyError:
            raise HTTPException(404, 'Case unavailable') from None
        return {'active_case': body.case_id}
    @app.get('/api/cases')
    def get_cases(u=Depends(user)):
        return ledger.case_status(u['cases'])
    @app.post('/api/cases')
    def create_case(body:CreateCase,u=Depends(user)):
        cid=body.case_id.strip()
        if not 2 <= len(cid) <= 64:
            raise HTTPException(422,'Case identifier must be 2–64 characters')
        try:
            cases=ledger.add_case_to_user(u['name'],cid)
        except PermissionError as exc:
            raise HTTPException(403,str(exc)) from None
        except ValueError as exc:
            raise HTTPException(409,str(exc)) from exc
        return {'status':'created','case_id':cid,'cases':ledger.case_status(cases)}
    @app.post('/api/cases/{case_id}/reset')
    def reset_case_endpoint(case_id:str,u=Depends(user)):
        if case_id not in u['cases']:raise HTTPException(403,'Case access required')
        ledger.reset_case(case_id)
        ledger.audit(u['name'],'case_reset',case_id)
        return {'status':'reset','case_id':case_id,'case':ledger.case_status([case_id])[0]}
    @app.get('/api/sample-datasets')
    def sample_datasets(u=Depends(user)):
        opened = ledger.workspace_sample_cases(u['name'], u['cases'])
        return [{'id': key, 'title': package[0], 'case_id': opened.get(key)}
                for key, package in SAMPLE_PACKAGES.items()]

    @app.post('/api/sample-datasets/{dataset}/open')
    def open_sample_dataset(dataset: str, u=Depends(user)):
        if dataset not in SAMPLE_PACKAGES:
            raise HTTPException(404, 'Sample dataset unavailable')
        existing = ledger.workspace_sample_cases(u['name'], u['cases']).get(dataset)
        if existing:
            return {'case_id': existing}
        case_id = f"DEMO-{dataset.replace('_', '-').upper()}-{token_hex(6).upper()}"
        try:
            _, sources, actor = sample_case_sources(case_id, dataset)
            return {'case_id': ledger.open_sample_case(u['name'], dataset, case_id, sources, actor)}
        except PermissionError as exc:
            raise HTTPException(403, str(exc)) from None
        except OSError:
            raise HTTPException(503, 'The bundled sample files or local text model are unavailable.') from None

    @app.post('/api/cases/{case_id}/load-sample')
    def load_sample_endpoint(case_id:str,dataset:str|None='the_exchange',u=Depends(user)):
        if case_id not in u['cases']:raise HTTPException(403,'Case access required')
        try:
            dataset, title, imports = seed_case_evidence(ledger, case_id, dataset or 'the_exchange')
        except KeyError:
            raise HTTPException(404, 'Sample dataset unavailable') from None
        except ImportSettingsConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except OSError:
            raise HTTPException(503, 'The bundled sample files or local text model are unavailable.') from None
        return {
            'status': 'seeded', 'case_id': case_id, 'dataset': dataset, 'title': title, 'details': len(imports),
            'accepted_new': sum(item['accepted_new'] for item in imports),
            'recognized_repeat': sum(item['recognized_repeat'] for item in imports),
            'quarantined': sum(item['quarantined'] for item in imports),
            'case': ledger.case_status([case_id])[0],
        }
    @app.post('/api/import/raw-text/{case_id}')
    def import_raw_text(case_id:str,body:RawTextImport,u=Depends(user)):
        if case_id not in u['cases']:raise HTTPException(403,'Case access required')
        from .nlp import raw_text_records

        try:
            content = body.text.encode('utf-8')
            if body.source_type == 'court_judgment':
                dataset, records = 'court-judgment', judgment_records(content)
            else:
                dataset, records = body.source_type, raw_text_records(body.text)

            text_records = list(records)
            document_text = body.text.removeprefix('\ufeff') if body.source_type == 'court_judgment' else body.text
            text_records.extend(list(document_place_records(document_text, text_records)))

            def marked_records():
                for record in text_records:
                    if body.synthetic:
                        record['locator']['synthetic_input'] = True
                    yield record

            title = body.title.strip() or 'Pasted text'
            result = ledger.import_records(title, content, dataset, body.synthetic,
                                           case_id, list(marked_records()), u['name'])
        except FileNotFoundError as exc:
            raise HTTPException(503, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return {'status':'imported','case_id':case_id,'records_parsed':result['rows_seen'],'summary':result}
    @app.post('/api/cases/{case_id}/train')
    def train_models_endpoint(case_id:str,body:TrainConfig|None=None,u=Depends(user)):
        if case_id not in u['cases']:raise HTTPException(403,'Case access required')
        status=ledger.case_status([case_id])[0]
        if status['facts_count']==0:
            raise HTTPException(400,f"Case {case_id} contains 0 evidence records. Please upload court proceedings, financial transactions, crime FIRs, or telecom CDR logs first, or click 'Load Sample Evidence Package'.")
        res=results(u,target_case=case_id,include_unreviewed=True)
        node_count,edge_count=res['case_graph_size']
        suspects=res['suspects']
        kingpin_suspect=next((s for s in suspects if s.get('is_kingpin')), None)
        train_meta={
            'case_id':case_id,
            'trained_at':now(),
            'nodes_count':node_count,
            'edges_count':edge_count,
            'leads_count':len(res['leads']),
            'suspects_count':len(suspects),
            'kingpin_identified':kingpin_suspect['name'] if kingpin_suspect else None,
            'kingpin_score':kingpin_suspect.get('kingpin_score') if kingpin_suspect else None,
            'anomaly_status':res['anomaly_status'],
            'status':'ANALYSIS_COMPLETE',
        }
        ledger.record_training_run(case_id,train_meta)
        ledger.audit(u['name'],'train_models',case_id)
        return {
            'status':'success',
            'case_id':case_id,
            'training_metadata':train_meta,
            'kingpin':res['kingpin'],
            'suspects':suspects,
            'leads':res.get('leads',[]),
            'metrics':res.get('metrics',{})
        }
    @app.get('/api/charge-sheet/{suspect_id}')
    def retired_charge_sheet(suspect_id:str,u=Depends(user)):
        raise HTTPException(410,'Charge sheet generation was retired. Use the evidence dossier.')

    @app.get('/api/templates')
    def get_templates(case:str|None=None):
        samples_dir = PROJECT_ROOT / 'data/sample_datasets'
        court_f = samples_dir / 'court_proceedings_sample.json'
        wires_f = samples_dir / 'financial_wires_sample.csv'
        crime_f = samples_dir / 'crime_records_sample.csv'
        cdr_f = samples_dir / 'telecom_cdr_sample.csv'
        court_content = court_f.read_text(encoding='utf-8') if court_f.exists() else json.dumps([{"document_id":"CR-COURT-01","case_id":case or "DEMO-C01","filed_date":"2026-03-15","synthetic":True,"text":"PMLA Special Court Charges..."}])
        if case and court_content:
            court_content = court_content.replace('"case_id": "DEMO-C01"', f'"case_id": "{case}"')
        crime_content = crime_f.read_text(encoding='utf-8') if crime_f.exists() else "record_id,person_id,case_id,record_date,record_status,text,synthetic\n"
        if case and crime_content:
            crime_content = crime_content.replace(',DEMO-C01,', f',{case},')
        return {
            'court_narrative': {
                'title': 'Court Case Proceedings & Legal Documents (JSON)',
                'filename': 'court_proceedings_sample.json',
                'description': 'Judicial orders, charge sheets under PMLA Sec 3 & 4 / IPC 420/120B, bail arguments, and witness depositions.',
                'format': 'json',
                'content': court_content
            },
            'transactions': {
                'title': 'Financial Transactions & Bank Statements (CSV)',
                'filename': 'financial_wires_sample.csv',
                'description': 'High-velocity bank transfers, IBM HI-Small format, closed 3-hop layering cycles, and nocturnal structuring.',
                'format': 'csv',
                'content': wires_f.read_text(encoding='utf-8') if wires_f.exists() else "Timestamp,From Bank,Account,To Bank,Account,Amount Received,Receiving Currency,Amount Paid,Payment Currency,Payment Format,Is Laundering\n"
            },
            'crime_records': {
                'title': 'Police FIRs & Criminal History Records (CSV)',
                'filename': 'crime_records_sample.csv',
                'description': 'Police station FIRs, Look Out Circulars (LOC), Non-Bailable Warrants (NBW), and ROC director disqualifications.',
                'format': 'csv',
                'content': crime_content
            },
            'cdr_telecom': {
                'title': 'Call Detail Records (CDR Telecom CSV)',
                'filename': 'telecom_cdr_sample.csv',
                'description': 'Phone call intercept logs coordinating financial layering transfers across syndicate members.',
                'format': 'csv',
                'content': cdr_f.read_text(encoding='utf-8') if cdr_f.exists() else "record_id,caller_person_id,callee_person_id,start_time,duration_seconds,synthetic\n"
            }
        }
    @app.get('/api/graph')
    def get_graph(case:str|None=None,u=Depends(user)):
        active_cases=case_scope(u,case)
        ledger.audit(u['name'],'graph_read',active_cases[0] if active_cases else '')
        return snapshot(ledger,active_cases)
    @app.get('/api/analysis')
    def get_analysis(case:str|None=None,u=Depends(user)):return results(u,target_case=case)
    @app.get('/api/suspects')
    def get_suspects(case:str|None=None,u=Depends(user)):return results(u,target_case=case).get('suspects',[])
    @app.get('/api/dossier/{suspect_id}')
    def get_dossier(suspect_id:str,case:str|None=None,u=Depends(user)):
        active_cases=case_scope(u,case)
        dossiers=results(u,target_case=case)['suspects']
        dossier=next((item for item in dossiers if item['id']==suspect_id),None)
        if dossier is None:
            raise HTTPException(404,'Dossier unavailable in case scope')
        try:
            evidence=[ledger.evidence(eid,active_cases) for eid in dossier['evidence_ids']]
        except KeyError:
            raise HTTPException(409,'Dossier evidence changed. Refresh and retry.') from None
        ledger.audit(u['name'],'dossier_export',case or '',dossier['id'])
        return {'document_title':'Case evidence review dossier','generated_at':now(),
                'case_ids':active_cases,'person':dossier,'source_evidence':evidence}

    @app.post('/api/copilot')
    def copilot(body:CopilotQuery,case:str|None=None,u=Depends(user)):
        analysis=results(u,target_case=case)
        query=body.query.casefold().strip()
        dossiers=[d for d in analysis['suspects'] if query and (
            d['name'].casefold() in query or
            (d['authoritative_id'] and d['authoritative_id'].casefold() in query))]
        findings=[{'title':d['name'],'detail':d['role'] or 'Person referenced in case records',
                   'evidence_ids':d['evidence_ids']} for d in dossiers[:3]]
        return {'query':body.query,'summary':f'{len(dossiers)} matching person dossiers.',
                'findings':findings,'suspects':dossiers[:3]}

    @app.get('/api/evidence/audit')
    def get_evidence_audit(case:str|None=None,u=Depends(user)):
        from .audit_evidence import audit_evidence_correctness
        return audit_evidence_correctness(ledger, cases=case_scope(u, case))

    @app.get('/api/evidence/{eid}')
    def evidence(eid:str,u=Depends(user)):
        try:ev=ledger.evidence(eid,u['cases'])
        except KeyError:raise HTTPException(404,'Evidence unavailable')
        ledger.audit(u['name'],'evidence_read',ev['case_ids'][0],eid)
        return ev
    @app.get('/api/evidence/{eid}/judgment-review')
    def get_judgment_review(eid:str,u=Depends(user)):
        try:
            return load_review(ledger, eid, u['cases'])
        except KeyError as exc:
            raise HTTPException(404, 'Judgment mention unavailable') from exc
        except ReviewConflict as exc:
            raise HTTPException(409, str(exc)) from exc

    @app.post('/api/evidence/{eid}/judgment-review')
    def record_judgment_review(eid:str,body:JudgmentReview,u=Depends(user)):
        try:
            return save_review(ledger, eid, u['cases'], u['name'], body.model_dump())
        except KeyError as exc:
            raise HTTPException(404, 'Judgment mention unavailable') from exc
        except ReviewConflict as exc:
            raise HTTPException(409, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get('/api/evidence/{eid}/source-page')
    def document_source_page(eid:str,highlight_row:bool=False,u=Depends(user)):
        try:
            item = ledger.evidence(eid, u['cases'])
            locator = item['source_locator']
            if not locator.get('text_method'):
                raise KeyError(eid)
            _, content = ledger.source(item['source_id'], u['cases'])
            highlight = locator if highlight_row and 'call_observation' in item else None
            image = render_source_page(content, locator['page'], highlight=highlight)
        except KeyError as exc:
            raise HTTPException(404, 'Source page unavailable') from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        ledger.audit(u['name'], 'source_page_view', item['case_ids'][0], eid)
        return Response(image, media_type='image/png')

    @app.get('/api/source/{source_id}')
    def source(source_id:str,u=Depends(user)):
        try:name,content=ledger.source(source_id,u['cases'])
        except KeyError:raise HTTPException(404,'Source unavailable')
        ledger.audit(u['name'],'source_read',u['cases'][0],source_id)
        return Response(content,media_type='application/octet-stream',headers={'Content-Disposition':f'attachment; filename="source-{source_id[:12]}"'})

    @app.post('/api/evidence/{eid}/statement-row')
    async def verify_statement_row(eid: str, request: Request, u=Depends(user)):
        def read_original():
            item = ledger.evidence(eid, u['cases'])
            if item['extraction_method'] != STATEMENT_METHOD:
                raise KeyError(eid)
            _, content = ledger.source(item['source_id'], u['cases'])
            if hashlib.sha256(content).hexdigest() != item['source_id']:
                raise HTTPException(409, 'The retained original no longer matches its evidence hash')
            return item, content

        try:
            item, content = await run_in_threadpool(read_original)
        except KeyError:
            raise HTTPException(404, 'Statement source unavailable') from None
        password = await read_statement_form(request, with_file=False)

        def verify():
            source_locator = item['source_locator']
            page = source_locator.get('page')
            page_range = (page, page) if source_locator['format'] in {'pdf', 'tiff'} else None
            with closing(statement_rows(content, password, page_range=page_range,
                                        manual=source_locator.get('statement_layout'))) as rows:
                for locator, headers, cells, _ in rows:
                    if locator == source_locator:
                        ledger.audit(u['name'], 'statement_row_verified', item['case_ids'][0], eid)
                        return {
                            'locator': locator, 'headers': headers, 'cells': cells,
                            'matches_ingested': json_row([headers, cells]) == item['passage'],
                        }
            raise HTTPException(409, 'The source row could not be reproduced')

        try:
            return await run_in_threadpool(verify)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        finally:
            del password

    @app.get('/api/candidates')
    def get_candidates(case: str | None = None, u=Depends(user)):
        scopes = case_scope(u, case)
        raw = snapshot(ledger, scopes, resolve=False)
        decisions = {item['id']: item for item in ledger.decisions(scopes)}
        matches = candidates(raw['nodes'])
        refs = ledger.evidence_references({eid for match in matches for eid in match['evidence_ids']}, scopes)
        for match in matches:
            legacy_id = match['id']
            if case:
                scoped_id = uid('case-resolution', case, legacy_id)
                if scoped_id in decisions or legacy_id not in decisions:
                    match['id'] = scoped_id
            if decision := decisions.get(match['id']):
                match.update(state=decision['state'], decision=decision)
            match['left_sources'] = [refs[eid] for eid in match['left_evidence_ids'] if eid in refs]
            match['right_sources'] = [refs[eid] for eid in match['right_evidence_ids'] if eid in refs]
        return matches
    @app.post('/api/candidates/{cid}')
    def decide(cid:str,body:Decision,case: str | None = None,u=Depends(user)):
        allowed_cases = case_scope(u, case)
        options={c['id']:c for c in get_candidates(case, u)}
        if cid not in options:raise HTTPException(404,'Candidate unavailable')
        c=options[cid]
        if body.state=='accepted':
            # Check entire existing components, so a name-only mention cannot bridge two IDs.
            import networkx as nx
            raw=snapshot(ledger,allowed_cases,resolve=False);components=nx.Graph()
            components.add_nodes_from(n['id'] for n in raw['nodes'])
            for decision in ledger.decisions(allowed_cases):
                if decision['state']=='accepted':components.add_edge(decision['left'],decision['right'])
            merged=nx.node_connected_component(components,c['left'])|nx.node_connected_component(components,c['right'])
            identifiers={a['attrs']['authoritative_id'] for n in raw['nodes'] if n['id'] in merged for a in n['assertions'] if a['attrs'].get('authoritative_id')}
            if len(identifiers)>1:raise HTTPException(409,'Conflicting authoritative identifiers; match blocked')
        if body.state=='revoked' and c['state']!='accepted':raise HTTPException(409,'Only an accepted match can be revoked')
        data={**c,'state':body.state,'reason':body.reason,'actor':u['name'],'at':now()}
        for field in ('decision', 'left_sources', 'right_sources'):
            data.pop(field, None)
        # Evidence scopes, not all current user grants, determine visibility of this decision.
        scopes=sorted({case for eid in c['evidence_ids'] for case in ledger.evidence(eid,allowed_cases)['case_ids']})
        ledger.save_decision(data,scopes);return data
    @app.post('/api/leads/{lid}/review')
    def review(lid:str,body:Review,case:str|None=None,u=Depends(user)):
        leads={l['id']:l for l in results(u,target_case=case)['leads']}
        if lid not in leads:raise HTTPException(404,'Lead unavailable')
        data={**body.model_dump(),'actor':u['name'],'at':now(),'review_origin':'manual'}
        ledger.save_review(lid, leads[lid]['case_ids'], data)
        ledger.audit(u['name'],'lead_review',leads[lid]['case_ids'][0],lid);return data
    @app.get('/api/leads/{lid}/history')
    def lead_review_history(lid:str,u=Depends(user)):
        """Return the full ordered event history of review decisions for a specific lead."""
        history=ledger.review_history(lid,u['cases'])
        return {'lead_id':lid,'history':history,'count':len(history)}
    @app.get('/api/quality')
    def quality(case:str|None=None,u=Depends(user)):
        return [{**r,'summary':json.loads(r['summary'])} for r in ledger.history('imports',case_scope(u,case))]

    @app.get('/api/quality/{import_id}/statement-rows')
    def quality_statement_rows(import_id: str, offset: int = 0, all_rows: bool = False, u=Depends(user)):
        if offset < 0 or offset > 5000:
            raise HTTPException(422, 'Invalid row offset')
        try:
            summary, rows, pages, next_page, saved_count, verification, unpublished, publication_impact = ledger.statement_import_review(
                import_id, u['cases'], offset, 25, all_rows=all_rows,
            )
        except KeyError:
            raise HTTPException(404, 'Statement import unavailable') from None
        return JSONResponse({
            'rows': [stored_statement_row(row, summary['statement_settings']) for row in rows],
            'accepted': saved_count if all_rows else summary['accepted_new'],
            'repeats': summary['recognized_repeat'],
            'pages': pages,
            'next_page': next_page,
            'scope': summary.get('statement_scope'),
            'unpublished_rows': unpublished,
            'publication_impact': publication_impact,
            'saved_reconciliation': saved_statement_reconciliation(verification, summary['statement_settings']['currency']),
        }, headers={'Cache-Control': 'no-store'})

    @app.put('/api/quality/{import_id}/statement')
    def rename_statement(import_id: str, body: StatementName, u=Depends(user)):
        name = clean_statement_name(body.name)
        try:
            ledger.rename_statement(import_id, u['cases'], name, u['name'])
        except KeyError:
            raise HTTPException(404, 'Statement unavailable') from None
        return {'statement_name': name}

    @app.get('/api/quality/{import_id}/money-flow')
    def statement_money_flow(import_id: str, account: str | None = None, start: date | None = None, end: date | None = None,
                             direction: Literal['all', 'debit', 'credit'] = 'all',
                             status: Literal['all', 'completed', 'pending', 'failed', 'reversed', 'unknown'] = 'completed',
                             group: str | None = None, party: str | None = None,
                             offset: int = Query(default=0, ge=0, le=5000), u=Depends(user)):
        if start and end and start > end:
            raise HTTPException(422, 'Start date must be on or before the end date')
        try:
            case_id, summary, evidence, owners = ledger.statement_flow_source(import_id, u['cases'])
            settings = summary['statement_settings']
            rows = list(statement_flow_rows(evidence, settings))
            return {'case_id': case_id, **statement_flow(
                summary.get('statement_name') or 'Bank statement', settings, owners, rows, account=account,
                start=start.isoformat() if start else None, end=end.isoformat() if end else None,
                direction=direction, status=status, group=group, party=party, offset=offset,
            )}
        except KeyError:
            raise HTTPException(404, 'Statement or account unavailable') from None

    @app.put('/api/quality/{import_id}/money-flow/owner')
    def confirm_statement_owner(import_id: str, body: StatementOwner, u=Depends(user)):
        name = clean_statement_name(body.name)
        try:
            _, summary, evidence, _ = ledger.statement_flow_source(import_id, u['cases'])
            account = next((row for row in statement_flow_rows(evidence, summary['statement_settings'])
                            if row['account_key'] == body.account), None)
            if account is None:
                raise KeyError(body.account)
            ledger.set_statement_owner(import_id, u['cases'], account, name, body.person_id, u['name'])
        except KeyError:
            raise HTTPException(404, 'Statement or account unavailable') from None
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        return {'name': name, 'person_id': body.person_id}

    @app.delete('/api/quality/{import_id}/statement')
    def delete_statement(import_id: str, u=Depends(user)):
        try:
            count = ledger.delete_statement(import_id, u['cases'], u['name'])
        except KeyError:
            raise HTTPException(404, 'Statement unavailable') from None
        return {'deleted_rows': count}

    @app.post('/api/quality/{import_id}/publish-statement')
    def publish_statement(import_id: str, u=Depends(user)):
        try:
            return {'published_rows': ledger.publish_statement(import_id, u['cases'], u['name'])}
        except KeyError:
            raise HTTPException(404, 'Statement unavailable') from None

    @app.get('/api/audit')
    def audit(case:str|None=None,u=Depends(user)):return ledger.history('audit',case_scope(u,case))
    @app.get('/api/benchmarks')
    def benchmarks(u=Depends(user)):
        reports=[]
        for name in ['montagna-evaluation.json','elliptic-evaluation.json','ibm-evaluation.json','nlp-evaluation.json','evidence-audit.json','demo-evaluation.json']:
            path=Path('artifacts/evaluation')/name
            if path.exists():
                try:
                    data=json.loads(path.read_text())
                    data.pop('source_line_numbers',None)
                    reports.append(data)
                except Exception:
                    pass
        return reports

    @app.get('/api/doctor')
    def get_doctor():
        from .doctor import diagnose_system
        return diagnose_system(str(ledger.root))

    @app.get('/api/adjudication')
    @app.post('/api/adjudicate/run')
    def retired_adjudication(u=Depends(user)):
        raise HTTPException(410,'Lead precision requires independent human labels. Automated adjudication is retired.')

    def location_rows(case_id):
        return [{**row['location_observation'], 'id': row['id'], 'event_time': row['event_time'],
                 'source_locator': row['source_locator'], 'evidence_ids': [row['id']]}
                for row in ledger.location_evidence(case_id) if 'location_observation' in row]

    def locations_in_window(case_id, start, end, subject=None):
        try:
            start = timestamp(start.isoformat()) if start else None
            end = timestamp(end.isoformat()) if end else None
            return window_observations(location_rows(case_id), start, end, subject)
        except (ValueError, OverflowError) as exc:
            raise HTTPException(422, str(exc)) from None

    @app.get('/api/locations/{case_id}/template')
    def location_template(case_id: str, u=Depends(user)):
        case_scope(u, case_id)
        return Response(csv_bytes(LOCATION_HEADER), media_type='text/csv',
                        headers={'Content-Disposition': 'attachment; filename="synthetic-location-template.csv"'})

    @app.post('/api/locations/{case_id}')
    async def upload_locations(case_id: str, request: Request, u=Depends(user)):
        case_scope(u, case_id)
        content = await read_raw_upload(request)
        try:
            return await run_in_threadpool(ledger.import_records, 'synthetic-locations.csv', content,
                                           LOCATION_DATASET, True, case_id, location_records(content), u['name'])
        except (ValueError, UnicodeError, csv.Error) as exc:
            raise HTTPException(422, str(exc)) from None

    @app.post('/api/locations/{case_id}/demo')
    def load_location_scenario(case_id: str, u=Depends(user)):
        case_scope(u, case_id)
        content, records = synthetic_location_scenario()
        return ledger.import_records('synthetic-location-scenario.csv', content, LOCATION_DATASET, True,
                                     case_id, records, u['name'])

    @app.get('/api/locations/{case_id}')
    def get_locations(case_id: str, start: AwareDatetime | None = None, end: AwareDatetime | None = None,
                      subject: str | None = None, u=Depends(user)):
        case_scope(u, case_id)
        return locations_in_window(case_id, start, end, subject)

    @app.get('/api/locations/{case_id}/near-place')
    def locations_near_place(case_id: str, start: AwareDatetime, end: AwareDatetime,
                             latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
                             radius_m: float = Query(gt=0, le=EARTH_RADIUS_M), u=Depends(user)):
        case_scope(u, case_id)
        return place_matches(locations_in_window(case_id, start, end), latitude, longitude, radius_m)

    @app.get('/api/locations/{case_id}/near-pair')
    def locations_near_pair(case_id: str, start: AwareDatetime, end: AwareDatetime,
                            subject: str, other: str, radius_m: float = Query(gt=0, le=EARTH_RADIUS_M),
                            tolerance_seconds: int = Query(60, ge=0, le=3600), u=Depends(user)):
        case_scope(u, case_id)
        if not subject.strip() or not other.strip() or subject == other:
            raise HTTPException(422, 'Choose two different subjects')
        return pair_matches(locations_in_window(case_id, start, end), subject, other, radius_m, tolerance_seconds)

    @app.get('/api/timeline')
    def timeline(case:str|None=None,u=Depends(user)):
        g=graph(u,case);names={n['id']:n['label'] for n in g['nodes']}
        events = []
        for node in g['nodes']:
            attrs = node['attrs']
            if not attrs.get('event_time'):
                continue
            event = {'id': node['id'], 'label': node['label'], 'event_time': attrs['event_time'],
                     'time_basis': attrs.get('time_basis'), 'evidence_ids': node['evidence_ids']}
            if node['type'] == 'Transaction':
                event.update(kind='transaction', amount=attrs.get('amount_paid'),
                             currency=attrs.get('payment_currency'))
            events.append(event)
        for edge in g['edges']:
            attrs = edge['attrs']
            if edge['type'] == 'COMMUNICATED_WITH' and attrs.get('event_time'):
                events.append({'id': edge['id'], 'kind': 'call',
                               'label': f"Call: {names[edge['source']]} → {names[edge['target']]}",
                               'event_time': attrs['event_time'], 'time_basis': attrs.get('time_basis'),
                               'evidence_ids': edge['evidence_ids']})
        if case:
            for row in ledger.location_evidence(case):
                if 'location_observation' in row:
                    observation = row['location_observation']
                    label = f"{observation['subject_id']} · {observation['source_kind'].replace('_', ' ')} observation"
                    context = {'kind': 'location', 'observation_id': row['id']}
                elif context := row.get('location_context'):
                    label = context['label']
                else:
                    continue
                events.append({'id': row['id'], 'label': label, 'event_time': row['event_time'],
                               'time_basis': row['time_basis'], 'evidence_ids': [row['id']], **context})
            for row in ledger.document_places(case):
                if row['event_time'] and row['review'] and row['review']['status'] == 'confirmed':
                    place = row['document_place']
                    events.append({'id': row['id'], 'label': f"{place['subject'] or 'Reported place'} · {row['review']['match']['name']}",
                                   'event_time': row['event_time'], 'time_basis': row['time_basis'],
                                   'kind': 'document_place', 'evidence_ids': [row['id']]})
        def order(event):
            raw = event['event_time']
            try:
                value = datetime.fromisoformat(raw)
            except ValueError:
                return True, 0, raw
            return False, value.replace(tzinfo=value.tzinfo or timezone.utc).timestamp(), raw
        return sorted(events, key=order)

    def scoped_place(case_id, evidence_id, u):
        try:
            item = ledger.evidence(evidence_id, case_scope(u, case_id))
            if 'document_place' not in item:
                raise KeyError(evidence_id)
            return item
        except KeyError:
            raise HTTPException(404, 'Place evidence unavailable.') from None

    @app.get('/api/places/{case_id}')
    def document_places(case_id: str, u=Depends(user)):
        case_scope(u, case_id)
        return JSONResponse([{
            'id': row['id'], 'source': row['source'], 'locator': row['source_locator'], 'passage': row['passage'],
            'place': row['document_place'], 'event_time': row['event_time'], 'time_basis': row['time_basis'],
            'review': row['review'],
        } for row in ledger.document_places(case_id)], headers={'Cache-Control': 'no-store'})

    @app.get('/api/places/{case_id}/{evidence_id}/matches')
    def document_place_matches(case_id: str, evidence_id: str, u=Depends(user)):
        item = scoped_place(case_id, evidence_id, u)
        place = item['document_place']
        query = ', '.join([place['text'], *place.get('address_context', [])])
        return JSONResponse(lookup_place(query), headers={'Cache-Control': 'no-store'})

    @app.put('/api/places/{case_id}/{evidence_id}')
    def review_place(case_id: str, evidence_id: str, body: PlaceReview, u=Depends(user)):
        item = scoped_place(case_id, evidence_id, u)
        match = person = None
        if body.status == 'confirmed':
            place = item['document_place']
            query = ', '.join([place['text'], *place.get('address_context', [])])
            match = next((value for value in lookup_place(query) if value['id'] == body.match_id), None)
            if not match:
                raise HTTPException(422, 'Choose a current place match for this source.')
            if body.person_id:
                if item['document_place']['relation'] != 'reported_presence':
                    raise HTTPException(422, 'A person link requires a reported presence in the source.')
                person = next((node for node in graph(u, case_id)['nodes']
                               if node['id'] == body.person_id and node['type'] == 'Person'), None)
                if person is None:
                    raise HTTPException(422, 'Choose a person from this case.')
        try:
            return ledger.save_place_review(case_id, evidence_id, {
                'status': body.status, 'match': match,
                'person': {'id': person['id'], 'label': person['label']} if person else None,
            }, u['name'])
        except KeyError:
            raise HTTPException(404, 'Place evidence unavailable.') from None
    @app.get('/api/flow')
    def flow(start:str,end:str|None=None,u=Depends(user)):
        g=graph(u);ids={n['id'] for n in g['nodes']}
        if start not in ids or (end and end not in ids):raise HTTPException(404,'Entity unavailable')
        return fund_flow(g,start,end)
    async def process_statement(case_id, actor, content, filename, password, currency, date_order, page_range,
                                *, preview, manual=None, corrections=None, name=None, recovery_batch=None,
                                destination='graph'):
        summaries = []
        try:
            records = await run_in_threadpool(statement_records, content, password, currency, date_order,
                                              page_range=page_range, preview=preview, manual=manual,
                                              corrections=corrections, summaries=summaries)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        finally:
            del password
        reconciliation = statement_reconciliation(records, summaries)
        if preview:
            result = statement_preview(records, currency, page_range)
            result['graph_impact'] = await run_in_threadpool(
                ledger.statement_graph_impact, case_id, hashlib.sha256(content).hexdigest(), records,
            )
            if reconciliation is not None:
                result['reconciliation'] = reconciliation
            return JSONResponse(result, headers={'Cache-Control': 'no-store'})
        source_format = next(record['locator']['format'] for record in records if 'facts' in record)
        if source_format in {'xls', 'xlsx'} and Path(filename).suffix.lower() != f'.{source_format}':
            filename = f'{Path(filename).stem}.{source_format}'
        settings = {'currency': currency, 'date_order': date_order}
        if manual:
            settings['column_mapping'] = manual
        try:
            coverage = statement_page_coverage(records)
            scope = {'requested': list(page_range) if page_range else None,
                     'processed_pages': [page['page'] for page in coverage],
                     'accepted_pages': [page['page'] for page in coverage if page['accepted']],
                     'coverage': coverage}
            if reconciliation is not None:
                scope['reconciliation'] = reconciliation
            return await run_in_threadpool(
                ledger.import_records, filename, content, STATEMENT_DATASET, False, case_id,
                (record for record in records if 'row' in record['locator']), actor,
                statement_settings=settings, statement_scope=scope, statement_name=name, recovery_batch=recovery_batch,
                statement_destination=destination,
            )
        except ImportSettingsConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except KeyError:
            raise HTTPException(404, 'Saved statement unavailable') from None

    @app.post('/api/quality/{import_id}/statement-page')
    async def recover_statement_page(import_id: str, request: Request, page: int = Query(ge=1, le=10000),
                                     preview: bool = True, u=Depends(user)):
        try:
            case_id, filename, content, settings, destination = await run_in_threadpool(
                ledger.statement_import_source, import_id, u['cases'])
        except KeyError:
            raise HTTPException(404, 'Saved statement unavailable') from None
        password = await read_statement_form(request, with_file=False)
        try:
            return await process_statement(case_id, u['name'], content, filename, password,
                                           settings['currency'], settings['date_order'], (page, page),
                                           preview=preview, manual=settings.get('column_mapping'), recovery_batch=import_id,
                                           destination=destination)
        finally:
            del password

    @app.post('/api/import/bank-statement/{case_id}')
    async def upload_statement(case_id: str, request: Request, preview: bool = False,
                               layout_page: bool = False, destination: Literal['graph', 'evidence'] = 'graph', u=Depends(user)):
        if case_id not in u['cases']:
            raise HTTPException(403, 'Case access required')
        content, filename, password, currency, date_order, page_range, manual, corrections, name = await read_statement_form(
            request, with_file=True)
        try:
            if layout_page:
                page_number = page_range[0] if page_range else 1
                try:
                    page_image = await run_in_threadpool(statement_layout_page, content, password, page_number)
                except ValueError as exc:
                    raise HTTPException(422, str(exc)) from None
                return Response(page_image, media_type='image/png',
                                headers={'Cache-Control': 'no-store', 'X-Statement-Page': str(page_number)})
            return await process_statement(case_id, u['name'], content, filename, password,
                                           currency, date_order, page_range,
                                           preview=preview, manual=manual, corrections=corrections, name=name, destination=destination)
        finally:
            del password

    @app.post('/api/intake/{case_id}/inspect')
    async def inspect_document(case_id: str, request: Request, u=Depends(user)):
        if case_id not in u['cases']:
            raise HTTPException(403, 'Case access required')
        content = await read_raw_upload(request)
        try:
            return await run_in_threadpool(inspect_intake, content)
        except (ValueError, csv.Error) as exc:
            raise HTTPException(422, str(exc)) from None

    @app.post('/api/report-intake/{kind}/{case_id}')
    async def import_report_document(kind: Literal['calls', 'wires'], case_id: str, request: Request,
                                     first: int = Query(1, ge=1, le=10000),
                                     last: int | None = Query(None, ge=1, le=10000),
                                     offset: str = Query('', max_length=6),
                                     date_order: Literal['DMY', 'MDY'] = 'DMY',
                                     mapping: str = Query('', max_length=360),
                                     dividers: str = Query('', max_length=250),
                                     review_digest: str | None = Query(None, pattern=r'^[a-f0-9]{32}$'),
                                     accept_partial: bool = False, u=Depends(user)):
        case_scope(u, case_id)
        content = await read_raw_upload(request)
        try:
            extension, source_id, rows, pages = await run_in_threadpool(
                report_rows, content, kind, first, last, offset, date_order, mapping, dividers,
            )
            accepted = sum('error' not in row for row in rows)
            rejected = len(rows) - accepted
            review = {'kind': kind, 'pages': [page['page'] for page in pages],
                      'accepted_pages': sorted({row['locator']['page'] for row in rows if 'error' not in row}),
                      'digest': uid(case_id, source_id, kind, rows, pages)}
            if review_digest is None:
                return JSONResponse({'review_digest': review['digest'], 'accepted': accepted, 'rejected': rejected,
                                     'pages': pages, 'rows': [{key: row[key] for key in ('locator', 'fields', 'error', 'event_time', 'time_basis') if key in row}
                                                             for row in rows]}, headers={'Cache-Control': 'no-store'})
            if review_digest != review['digest']:
                raise HTTPException(409, 'The source or extraction changed. Preview the report again.')
            if not accepted:
                raise HTTPException(422, 'No valid rows are available to import.')
            if (rejected or any(page['issue'] for page in pages)) and not accept_partial:
                raise HTTPException(422, 'Review skipped pages and rows before saving valid records.')
            for page in pages:
                if page['issue']:
                    rows.append({'locator': {'page': page['page']}, 'error': page['issue']})
            title = 'Call detail report' if kind == 'calls' else 'Wire transfer report'
            return await run_in_threadpool(ledger.import_reviewed_report, case_id, f'{title}.{extension}',
                                           content, source_id, REPORT_DATASETS[kind], rows, review, u['name'])
        except ImportSettingsConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except FileNotFoundError:
            raise HTTPException(503, 'The local OCR engine is unavailable.') from None
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None

    @app.post('/api/report-intake/{case_id}/source-page/{page}')
    async def report_review_page(case_id: str, page: int, request: Request, u=Depends(user)):
        case_scope(u, case_id)
        content = await read_raw_upload(request)
        try:
            image = await run_in_threadpool(render_source_page, content, page)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        return Response(image, media_type='image/png', headers={'Cache-Control': 'no-store'})

    @app.get('/api/quality/{import_id}/call-report')
    def call_report(import_id: str, u=Depends(user)):
        try:
            case_id, evidence = ledger.report_evidence(import_id, u['cases'], 'calls', REPORT_DATASETS['calls'], 'CALL_REPORT_ROWS')
        except KeyError:
            raise HTTPException(404, 'Call report unavailable.') from None
        calls = sorted(({'id': row['id'], 'time': row['event_time'], 'time_basis': row['time_basis'],
                         'locator': row['source_locator'], **row['call_observation']} for row in evidence),
                       key=lambda call: (call['time'], call['id']))
        return JSONResponse({'case_id': case_id, 'calls': calls}, headers={'Cache-Control': 'no-store'})

    @app.get('/api/quality/{import_id}/wire-report')
    def wire_report(import_id: str, offset: int = Query(0, ge=0), u=Depends(user)):
        try:
            _, rows = ledger.report_evidence(import_id, u['cases'], 'wires', REPORT_DATASETS['wires'], 'GRAPH_FACTS')
        except KeyError:
            raise HTTPException(404, 'Wire report unavailable.') from None
        return JSONResponse({'count': len(rows), 'rows': [
            {'id': row['id'], 'locator': row['source_locator'], 'fields': row['report_fields']}
            for row in rows[offset:offset + 25]
        ]}, headers={'Cache-Control': 'no-store'})

    @app.post('/api/import/{kind}/{case_id}')
    async def upload(kind:Literal['ibm','narrative','cdr','pdf','history','judgment','judgment-document','fir-document'],case_id:str,request:Request,u=Depends(user)):
        if case_id not in u['cases']:raise HTTPException(403,'Case access required')
        content = await read_raw_upload(request)
        if kind in {'judgment', 'judgment-document', 'fir-document'}:
            def import_document():
                judgment = kind != 'fir-document'
                dataset = 'court-judgment' if judgment else 'police_fir'
                if kind == 'judgment':
                    extension, records = 'txt', list(judgment_records(content))
                else:
                    extension, records = extract_document(content, judgment=judgment)
                return ledger.import_records(f'{dataset}.{extension}', content, dataset,
                                             False, case_id, records, u['name'])

            try:
                return await run_in_threadpool(import_document)
            except FileNotFoundError as exc:
                raise HTTPException(503, str(exc)) from exc
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
        def import_structured(data):
            adapter = {
                'ibm': ibm_records, 'narrative': narrative_records, 'cdr': cdr_records,
                'pdf': pdf_records, 'history': lambda body: history_records(body, case_id),
            }[kind]
            if kind == 'narrative':
                docs = json.loads(data)
                if not isinstance(docs, list) or any(not isinstance(doc, dict) for doc in docs):
                    raise ValueError('Narratives must be a JSON array of objects')
                if any(doc.get('case_id') and doc['case_id'] not in (case_id, 'DEMO-C01') for doc in docs):
                    raise ValueError('Document case does not match selected case')
                for doc in docs:
                    doc['case_id'] = case_id
                data = json.dumps(docs).encode('utf-8')
            dataset = 'ibm-hi-small' if kind == 'ibm' else 'team-authored'
            return ledger.import_records(f'upload-{kind}', data, dataset, True,
                                         case_id, adapter(data), u['name'])

        try:
            return await run_in_threadpool(import_structured, content)
        except (ValueError,UnicodeError,csv.Error,TypeError,KeyError) as e:
            reference = uid(kind, hashlib.sha256(content).hexdigest())
            await run_in_threadpool(ledger.audit, u['name'], 'import_failed', case_id, reference)
            raise HTTPException(422, str(e)) from e
    @app.get('/api/report')
    def report(case:str|None=None,u=Depends(user)):
        cases=case_scope(u,case)
        result=results(u,target_case=case)
        eids=sorted({eid for item in result['leads']+result['suspects'] for eid in item['evidence_ids']})
        data={'title':'Investigator review report','generated_at':now(),'case_ids':cases,'notice':'Decision support only. Synthetic demo results do not establish guilt. Structural context is separate from flagged behavior.','analysis':result,'evidence':[ledger.evidence(e,cases) for e in eids]}
        ledger.audit(u['name'],'report_export',cases[0] if cases else '')
        return Response(json.dumps(data,indent=2),media_type='application/json',headers={'Content-Disposition':'attachment; filename="investigator-review.json"'})

    dist_candidates = [
        PROJECT_ROOT / 'frontend/dist',
        PROJECT_ROOT / 'dist',
        Path.cwd() / 'frontend/dist',
        Path.cwd() / 'dist'
    ]
    dist = next((d for d in dist_candidates if d.exists()), None)
    if dist and (dist / 'index.html').exists():
        if (dist / 'assets').exists():
            app.mount('/assets', StaticFiles(directory=dist / 'assets'), name='assets')
        @app.get('/')
        def index():
            return FileResponse(dist / 'index.html')

        for route in ('/app', '/sign-in', '/sign-up'):
            app.add_api_route(route, index, methods=['GET'], include_in_schema=False)
            app.add_api_route(f'{route}/{{rest:path}}', index, methods=['GET'], include_in_schema=False)
    return app



app=create_app()
