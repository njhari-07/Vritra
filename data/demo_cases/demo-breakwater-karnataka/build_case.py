"""Build and rehearse Project Breakwater: Karnataka from the repository root."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
from decimal import Decimal
from datetime import datetime
from io import BytesIO
from tempfile import TemporaryDirectory

import httpx
from fastapi.testclient import TestClient
from reportlab.lib import colors
from reportlab import rl_config
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Table

DEST = Path(__file__).resolve().parent
ROOT = DEST.parents[2]
sys.path.insert(0, str(ROOT))
from scripts.evaluate_synthetic_investigation import scan_pdf, api_json
from maha.api import create_app
from maha.store import Store

rl_config.invariant = 1
CASE = 'DEMO-BREAKWATER-KA'
PDFS = DEST / 'output/pdf'
EXHIBITS = {
    'fir': '01-fir-floodgate-milestone.pdf', 'wires': '02-bank-wire-register.pdf',
    'bank': '03-north-quay-bank-statement.pdf', 'calls': '04-call-detail-report.pdf',
    'court': '05-court-preservation-order.pdf', 'dispatch': '07-certified-gate-and-dispatch-log.pdf',
}
WIRE_CYCLE = ['BW-W02', 'BW-W03', 'BW-W04']
IDENTITIES = {'director': 'person:demo:BW01', 'inspector': 'person:demo:BW09'}
BANKS = ['Aster Bank', 'Tern Bank', 'Meridian Test']
ACCOUNT_LABELS = ['BW-101', 'BW-202', 'BW-303']
BLUE = colors.HexColor('#183653')
LIGHT = colors.HexColor('#eaf1f7')
FIELD = '5550100418'
TREASURY = '5550100506'
DIRECTOR, SUPPLIER, CLEARING = '5550100182', '5550100264', '5550100316'
CALLS = [
    ('03/04/2026', '16:48:00', FIELD, TREASURY, 71),
    ('03/04/2026', '17:03:00', TREASURY, FIELD, 24),
    ('05/04/2026', '17:34:00', FIELD, SUPPLIER, 49),
    ('06/04/2026', '08:46:00', FIELD, TREASURY, 104),
    ('06/04/2026', '08:51:00', TREASURY, DIRECTOR, 43),
    ('06/04/2026', '09:05:00', DIRECTOR, SUPPLIER, 38),
    ('06/04/2026', '09:33:00', SUPPLIER, CLEARING, 62),
    ('06/04/2026', '10:10:00', CLEARING, DIRECTOR, 57),
    ('06/04/2026', '10:24:00', SUPPLIER, DIRECTOR, 28),
    ('06/04/2026', '12:14:00', DIRECTOR, SUPPLIER, 12),
    ('08/04/2026', '13:52:00', FIELD, TREASURY, 36),
    ('08/04/2026', '14:31:00', TREASURY, FIELD, 19),
]
PLACE_EVENTS = {
    ('Farah Mehta', 'Mysuru'): '2026-04-03T16:40:00+05:30',
    ('Delivery', 'Mandya'): '2026-04-05T17:25:00+05:30',
    ('Inspection', 'Mysuru'): '2026-04-06T08:42:00+05:30',
    ('Meeting', 'Bengaluru'): '2026-04-06T08:55:00+05:30',
    ('Hearing', 'Bengaluru'): '2026-04-10T11:15:00+05:30',
}


def pdf(title, subtitle, *, lines=None, tables=(), scan=False):
    buf = BytesIO()
    width, height = 1000, 690
    page = Canvas(buf, pagesize=(width, height))
    page.setTitle(title)
    page.setFillColor(BLUE)
    page.rect(0, 608, width, 82, fill=1, stroke=0)
    page.setFillColor(colors.white)
    page.setFont('Helvetica-Bold', 12)
    page.drawString(38, 664, 'PROJECT BREAKWATER: KARNATAKA | EDUCATIONAL SIMULATION')
    page.setFont('Helvetica-Bold', 22)
    page.drawString(38, 631, title)
    page.setFillColor(BLUE)
    page.setFont('Helvetica', 12)
    page.drawString(38, 587, subtitle)
    if lines:
        text = page.beginText(38, 548)
        text.setFont('Helvetica', 15)
        text.setLeading(28)
        for line in lines:
            assert page.stringWidth(line, 'Helvetica', 15) < 924, line
            text.textLine(line)
        page.drawText(text)
    for rows, widths, top in tables:
        table = Table(rows, colWidths=widths, rowHeights=26)
        table.setStyle([
            ('GRID', (0, 0), (-1, -1), .65, colors.HexColor('#60778d')),
            ('BACKGROUND', (0, 0), (-1, 0), LIGHT),
            ('TEXTCOLOR', (0, 0), (-1, -1), BLUE),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('FONTSIZE', (0, 0), (-1, -1), 10),
        ])
        _, table_height = table.wrapOn(page, width, height)
        table.drawOn(page, 38, top - table_height)
    page.setFillColor(BLUE)
    page.setFont('Helvetica', 11)
    page.drawString(38, 28, 'Fictional exhibit. Names, identifiers, numbers and amounts were created for this classroom case.')
    page.drawRightString(960, 28, '1 / 1')
    page.save()
    contents = buf.getvalue()
    return scan_pdf(contents, (width, height)) if scan else contents


def make_exhibits():
    PDFS.mkdir(parents=True, exist_ok=True)
    data = {}
    data['fir'] = pdf('FIRST INFORMATION REPORT', 'Exhibit 01 | Complaint and preservation request', scan=True, lines=[
        'FIR No: BW-041/2026 | Date: 2026-04-08',
        'Police Station: Fictional Karnataka Public Works Review Unit',
        'The project funds six motorised floodgate actuators for a Mysuru market before monsoon.',
        'Certificate BW-31 says all six passed. Site engineer Farah Mehta counted two.',
        'Inspection occurred in Mysuru, Karnataka on 2026-04-06 at 08:42 IST.',
        'Meeting occurred in Bengaluru, Karnataka on 2026-04-06 at 08:55 IST.',
        'The treasury then released Rs 12,00,000 to North Quay Fabrication for Milestone 2.',
        'The contractor says four serials were sent to a stores yard for bench testing.',
        'The gate register is needed to check whether the yard actually received those four units.',
        'The complaint requests preservation of the certificate, bank records and call metadata.',
    ])
    wire_rows = [
        ['2026-04-06T09:00:00+05:30', 'Civic Test', 'GRANT-01', BANKS[0], ACCOUNT_LABELS[0], '1200000.00', 'INR', 'BW-W01'],
        ['2026-04-06T09:12:00+05:30', BANKS[0], ACCOUNT_LABELS[0], BANKS[1], ACCOUNT_LABELS[1], '1100000.00', 'INR', 'BW-W02'],
        ['2026-04-06T09:39:00+05:30', BANKS[1], ACCOUNT_LABELS[1], BANKS[2], ACCOUNT_LABELS[2], '1030000.00', 'INR', 'BW-W03'],
        ['2026-04-06T10:18:00+05:30', BANKS[2], ACCOUNT_LABELS[2], BANKS[0], ACCOUNT_LABELS[0], '950000.00', 'INR', 'BW-W04'],
    ]
    for i, amount in enumerate([21000, 28500, 16000, 21750, 33250, 22000, 27750, 17500], 1):
        wire_rows.append([f'2026-04-0{7 + i // 5}T{9 + i % 5:02d}:00:00+05:30', 'Civic Test', 'OPS-02', 'Vendor Test',
                          f'VEN-{i:02d}', f'{amount}.00', 'INR', f'BW-R{i:02d}'])
    wire_rows.append(['2026-04-08T14:10:00+05:30', 'Civic Test', 'OPS-02', 'Vendor Test', 'PUMP-77',
                      '1250000.00', 'INR', 'BW-CONTROL'])
    wire_header = ['Timestamp', 'Sender Bank', 'Sender Account', 'Receiver Bank', 'Receiver Account', 'Amount', 'Currency', 'Reference']
    data['wires'] = pdf('Interbank wire register', 'Exhibit 02 | Timestamp offsets are printed with every transfer', tables=[
        ([wire_header, *wire_rows], [179, 110, 112, 116, 120, 96, 80, 94], 557),
    ])
    bank_rows = [
        ('06/04/2026', 'CR', '1200000.00', 'BW-W01', 'Civic Test'),
        ('06/04/2026', 'DR', '1100000.00', 'BW-W02', 'Tern Parts'),
        ('06/04/2026', 'CR', '950000.00', 'BW-W04', 'Meridian Supply'),
        ('07/04/2026', 'DR', '17500.00', 'BW-B04', 'Quay Testing'),
        ('07/04/2026', 'DR', '12000.00', 'BW-B05', 'Tern Parts'),
        ('08/04/2026', 'CR', '20000.00', 'BW-B06', 'Tern Parts'),
        ('08/04/2026', 'DR', '6500.00', 'BW-B07', 'Quay Testing'),
        ('09/04/2026', 'DR', '4000.00', 'BW-B08', 'Harbour Services'),
    ]
    opening = balance = Decimal('80000.00')
    total_debits = total_credits = Decimal(0)
    statement = [['Post Date', 'Details', 'Reference', 'Debit', 'Credit', 'Balance']]
    for i, (day, side, amount, ref, party) in enumerate(bank_rows, 1):
        debit, credit = (amount, '') if side == 'DR' else ('', amount)
        total_debits += Decimal(debit or 0)
        total_credits += Decimal(credit or 0)
        balance += Decimal(credit or 0) - Decimal(debit or 0)
        description = f'RTGS transfer - {party}' if i <= 3 else (
            f'UPI/{side}/{i:012d}/{party}/TEST/{party.lower().replace(" ", "")}/UPI')
        statement.append([day, description, ref, debit, credit, str(balance)])
    data['bank'] = pdf('Account statement | North Quay Fabrication', 'Exhibit 03 | Aster Bank | Account BW-101 | INR | 06-09 April 2026', tables=[
        (statement, [105, 400, 103, 106, 106, 105], 557),
        ([['Statement Summary', '', '', '', '', ''],
          ['Brought Forward (INR)', 'Dr Count', 'Cr Count', 'Total Debits (INR)', 'Total Credits (INR)', 'Closing Balance (INR)'],
          [f'{opening}CR', '5', '3', str(total_debits), str(total_credits), f'{balance}CR']],
         [205, 97, 97, 155, 155, 152], 278),
    ])
    data['calls'] = pdf('Call detail report', 'Exhibit 04 | Selected calls, 3 to 8 April 2026 | All times IST | No call content', scan=True, tables=[
        ([['Calling Number', 'Called Number', 'Call Date', 'Call Time', 'Duration (seconds)'],
          *[[caller, callee, day, clock, str(seconds)] for day, clock, caller, callee, seconds in CALLS]],
         [170, 170, 140, 140, 160], 544),
    ])
    data['court'] = pdf('IN THE HIGH COURT OF KARNATAKA', 'Exhibit 05 | Fictional interim proceedings and exhibit index', lines=[
        'Case No: BW-077/2026',
        'Decision Date: 2026-04-10',
        'Hearing occurred in Bengaluru, Karnataka on 2026-04-10 at 11:15 IST.',
        'Justice Asha Menon heard counsel for the petitioner and the respondent.',
        'Petitioner: Fictional Market Flood Protection Board.',
        'Respondent: North Quay Fabrication Limited.',
        'The witness Farah Mehta described the delivery log and two versions of the certificate.',
        'The hearing concerns preservation of banking records, communications metadata and the site log.',
        'Certified custody exhibit BW-31 bears the filing director identifier BW01.',
        'The separately listed inspection witness Devika Sen has identifier BW09.',
        'Payment BW-CONTROL covered three portable emergency pumps under a different work order.',
        'The court directed preservation of those records pending verification.',
        'The order makes no finding on beneficial ownership or guilt.',
    ])
    data['dispatch'] = pdf('Certified gate and dispatch extracts', 'Exhibit 07 | FIR annex | Selected records | All source times IST', lines=[
        'Farah Mehta was recorded in Mysuru, Karnataka on 2026-04-03 at 16:40 IST.',
        'Site gate log MYS-23 records two accepted actuator serials, A-01 and A-02.',
        'Delivery occurred in Mandya, Karnataka on 2026-04-05 at 17:25 IST.',
        'Stores receipt MDY-17 records one test rig and zero production actuators.',
        'Dispatch manifest DIS-09 lists four actuators, A-03 through A-06, for transfer to Mandya.',
        'DIS-09 has no signed goods receipt. The inward gate sheet records no matching serials.',
        'The stores extract covers the selected delivery window only.',
    ], tables=[
        ([['Printed contact', 'Function listed in the project directory', 'Demo line'],
          ['Farah Mehta', 'Site inspection desk', FIELD],
          ['Treasury duty desk', 'Milestone release liaison', TREASURY],
          ['Devika Sen (BW01)', 'Contractor filing director', DIRECTOR],
          ['Omar Rao (BW02)', 'Supplier representative', SUPPLIER],
          ['Lina Bose (BW03)', 'Clearing agent', CLEARING]],
         [234, 369, 180], 320),
    ])
    for key, name in EXHIBITS.items():
        (PDFS / name).write_bytes(data[key])

    def doc(identifier, date, text):
        return {'document_id': identifier, 'case_id': CASE, 'filed_date': date,
                'synthetic': True, 'text': text}
    register = [
        doc('BW-REGISTER-DIRECTOR', '2026-04-08', '\n'.join([
            'Person Devika Sen [ID:BW01] is named as filing director in this case.',
            'Person Devika Sen [ID:BW01] owns account [Bank:Aster Bank; Account:BW-101].',
            'Person Omar Rao [ID:BW02] is named as supplier representative in this case.',
            'Person Lina Bose [ID:BW03] is named as clearing agent in this case.',
            'Person Farah Mehta [ID:BW04] is named as site engineer and witness in this case.',
        ])),
        doc('BW-REGISTER-INSPECTOR', '2026-04-08',
            'Person Devika Sen [ID:BW09] is named as inspection witness in this case.'),
        doc('BW-CUSTODY-31', '2026-04-08',
            'Devika Sen signed custody exhibit BW-31 for North Quay Fabrication.'),
    ]
    data['register'] = json.dumps(register, indent=2).encode()
    (DEST / '06-certified-exhibit-register.json').write_bytes(data['register'])
    return data, str(total_debits), str(total_credits), str(balance)


def prepare(client, data, totals, *, review=False):
    def post(path, **kwargs):
        return api_json(client.post('/api' + path, **kwargs))
    def get(path, **kwargs):
        return api_json(client.get('/api' + path, **kwargs))
    assert not any(row['case_id'] == CASE for row in get('/cases')), 'Use a fresh ledger or open the existing demo.'
    post('/cases', json={'case_id': CASE})
    batches = {}
    for name, kind in [('fir','fir-document'),('court','judgment-document'),('register','narrative'),
                       ('dispatch','fir-document')]:
        batches[name] = post(f'/import/{kind}/{CASE}', content=data[name])
        assert batches[name]['accepted_new'] and not batches[name]['quarantined']
    for kind, count in [('wires',13),('calls',len(CALLS))]:
        path = f'/report-intake/{kind}/{CASE}'
        params = {'offset': '+05:30'} if kind == 'calls' else {}
        preview = post(path, params=params, content=data[kind])
        assert preview['accepted'] == count and preview['rejected'] == 0, (kind, preview['accepted'], preview['rejected'])
        batches[kind] = post(path, params={**params, 'review_digest':preview['review_digest']}, content=data[kind])
        assert batches[kind]['accepted_new'] == count
    path = f'/import/bank-statement/{CASE}'
    def bank(params):
        return post(path, params=params, files={'file':(EXHIBITS['bank'],data['bank'])},
                    data={'currency':'INR','date_order':'DMY','statement_name':'North Quay Fabrication - BW-101'})
    preview = bank({'preview':'true'})
    assert preview['accepted'] == 8, (preview['accepted'], preview['rejected'])
    assert preview['balance_checks']['matched'] == 7, preview['balance_checks']
    reconciliation = preview.get('reconciliation',{}).get('checks',{})
    assert reconciliation and all(row['matches'] for row in reconciliation.values()), reconciliation
    batches['bank'] = bank({'destination':'evidence'})
    money_path = f"/quality/{batches['bank']['import_id']}/money-flow"
    money = get(money_path)
    assert Decimal(money['totals']['debit']) == Decimal(totals[0])
    assert Decimal(money['totals']['credit']) == Decimal(totals[1])
    assert any(len(item['directions']) == 2 for item in money['counterparties'])

    for key, file in EXHIBITS.items():
        recovered = client.get('/api/source/' + batches[key]['source_id'])
        assert recovered.is_success and recovered.content == data[key], file
    calls = get(f"/quality/{batches['calls']['import_id']}/call-report")['calls']
    received = [(row['caller'], row['callee'], datetime.fromisoformat(row['time']).timestamp(), row['duration_seconds'])
                for row in calls]
    expected = [(caller, callee, datetime.strptime(f'{day} {clock} +0530', '%d/%m/%Y %H:%M:%S %z').timestamp(), seconds)
                for day, clock, caller, callee, seconds in CALLS]
    assert received == expected, (received, expected)
    assert all(row['locator']['text_method'] == 'tesseract-eng' for row in calls)
    assert client.get(f"/api/evidence/{calls[0]['id']}/source-page").content.startswith(b'\x89PNG')
    row = money['rows'][0]
    replay = post(f"/evidence/{row['evidence_id']}/statement-row", files={'password':(None,'')})
    assert replay.get('matches_ingested')

    choices = get('/candidates',params={'case':CASE})
    ids = set(IDENTITIES.values())
    assert all({c['left'],c['right']} != ids for c in choices)
    def mention_for(official):
        return next(c for c in choices if official in (c['left'],c['right'])
                    and any(x.startswith('mention:') for x in (c['left'],c['right'])))
    director = mention_for(IDENTITIES['director'])
    inspector = mention_for(IDENTITIES['inspector'])
    assert (set([director['left'],director['right']]) - ids) == (set([inspector['left'],inspector['right']]) - ids)
    judgment_mentions = batches['court']['legal_mentions']
    assert judgment_mentions
    places = get(f'/places/{CASE}')
    mapped = {}
    for (subject, city), local_time in PLACE_EVENTS.items():
        row = next(item for item in places if item['place']['subject'] == subject and city in item['place']['text'])
        assert row['time_basis'] == 'explicit_UTC', row
        assert datetime.fromisoformat(row['event_time']) == datetime.fromisoformat(local_time), row
        target = f"/places/{CASE}/{row['id']}"
        match = next(p for p in get(target+'/matches') if p['geometry']=='area' and p['name']==city + ', Karnataka')
        response = client.put('/api'+target,json={'status':'confirmed','match_id':match['id']})
        assert response.is_success, response.text
        assert client.get('/api/evidence/'+row['id']+'/source-page').content.startswith(b'\x89PNG')
        mapped[row['id']] = {'subject': subject, 'city': city, 'time_ist': local_time}
    place_events = [e for e in get('/timeline',params={'case':CASE}) if e.get('kind')=='document_place']
    assert {e['id'] for e in place_events} == mapped.keys()
    assert [datetime.fromisoformat(e['event_time']) for e in place_events] == [
        datetime.fromisoformat(event['time_ist']) for event in mapped.values()]

    if review:
        for c,state,reason in [(director,'accepted','Court exhibit BW-31 identifies filing director BW01.'),
                               (inspector,'rejected','Inspection witness BW09 has a different identifier and role.')]:
            decision=post('/candidates/'+c['id'],params={'case':CASE},json={'state':state,'reason':reason})
            assert decision['state']==state
        assert client.put('/api'+money_path+'/owner',json={'account':money['account'],'name':'Devika Sen',
                                                           'person_id':IDENTITIES['director']}).is_success
        judicial = judgment_mentions[0]['evidence_id']
        post('/evidence/'+judicial+'/judgment-review',json={'decision':'approved','previous_id':None,
                                                            'reason':'Reviewed the original fictional court exhibit.'})
        trained=post(f'/cases/{CASE}/train')
        assert trained['status']=='success' and trained['suspects']
        analysis=get('/analysis',params={'case':CASE})
        graph=get('/graph',params={'case':CASE})
        wires={edge['attrs']['transaction_id']:edge['attrs'].get('reference') for edge in graph['edges']
               if edge['type']=='TRANSACTED_WITH'}
        cycle=next(lead for lead in analysis['leads'] if 'fund_flow' in lead['techniques'] and
                   [wires[t] for t in lead['transaction_ids']]==WIRE_CYCLE)
        post('/leads/'+cycle['id']+'/review',params={'case':CASE},
             json={'state':'relevant','reason':'W02, W03 and W04 form an ordered route in the wire register.'})
        assert get('/leads/'+cycle['id']+'/history')['count'] == 1
        report = get('/report',params={'case':CASE})
        assert set(cycle['evidence_ids']).issubset({row['id'] for row in report['evidence']})
        tx={n['id']:n for n in graph['nodes'] if n['type']=='Transaction'}
        flagged=[tx[row['subject_ids'][0]]['attrs'].get('reference') for row in analysis['leads']
                 if 'isolation_forest' in row['techniques'] and row['subject_ids'][0] in tx]
        results={
            'case':CASE, 'counts':{name: batch['accepted_new'] for name, batch in batches.items()},
            'statement_debits':totals[0], 'statement_credits':totals[1], 'closing_balance':totals[2],
            'reconciliation':reconciliation, 'cycle_references':WIRE_CYCLE, 'flagged_references':flagged,
            'graph_nodes':len(graph['nodes']), 'graph_edges':len(graph['edges']),
            'dossiers':len(trained['suspects']), 'organizer_rank_returned':bool(trained.get('kingpin')),
            'judgment_mentions':len(judgment_mentions), 'replayed_statement_row':True,
            'reviewed_identity_candidate':True, 'verified_original_pdfs':len(EXHIBITS),
            'confirmed_places':list(mapped.values()), 'verified_call_rows':len(calls),
            'exhibit_sha256':{name:hashlib.sha256(data[key]).hexdigest() for key,name in EXHIBITS.items()},
        }
        (DEST/'verified-results.json').write_text(json.dumps(results,indent=2)+'\n')
        (DEST/'rehearsal-report.json').write_text(json.dumps(report,indent=2)+'\n')
        return results
    return {'case': CASE, 'counts': {name: batch['accepted_new'] for name,batch in batches.items()},
            'confirmed_places': list(mapped.values()), 'verified_call_rows': len(calls)}


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--load-live', action='store_true', help='Load a new local case and confirm its five fictional map events.')
    parser.add_argument('--url', default='http://127.0.0.1:8765', help='Local backend URL for --load-live.')
    args=parser.parse_args()
    if args.load_live:
        measured=json.loads((DEST/'verified-results.json').read_text())
        data={key:(PDFS / name).read_bytes() for key,name in EXHIBITS.items()}
        assert all(hashlib.sha256(data[key]).hexdigest()==measured['exhibit_sha256'][name] for key,name in EXHIBITS.items())
        data['register']=(DEST/'06-certified-exhibit-register.json').read_bytes()
        totals=[measured[key] for key in ('statement_debits','statement_credits','closing_balance')]
        token=json.loads((ROOT/'data/private/runtime/access.json').read_text())['investigator']
        with httpx.Client(base_url=args.url,headers={'Authorization':'Bearer '+token},
                          timeout=100,trust_env=False) as client:
            print(prepare(client,data,totals))
    else:
        data,*totals=make_exhibits()
        os.environ.pop('NEO4J_URI',None)
        os.environ.pop('MAHA_LOCAL_GEOCODER',None)
        with TemporaryDirectory(prefix='maha-breakwater-') as temp:
            store=Store(Path(temp)/'ledger')
            token=store.create_user('breakwater-rehearsal',['DEMO-EMPTY'])
            with TestClient(create_app(store),headers={'Authorization':'Bearer '+token}) as client:
                print(prepare(client,data,totals,review=True))
