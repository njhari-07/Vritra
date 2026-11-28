"""Pretrained NER plus explicit identifier and relation templates; no name-only merge."""
import re
import unicodedata
from functools import lru_cache
from difflib import SequenceMatcher
from .store import uid
from .ingestion import node,edge,account


@lru_cache(maxsize=1)
def pipeline():
    import spacy
    # Fail visibly rather than silently replacing pretrained extraction with an empty model.
    return spacy.load("en_core_web_sm")


def extract(doc,base,nlp=None):
    text=doc['text']; did="document:"+uid(doc['document_id'],text); cid=doc['case_id']
    common=[node("Case",cid,cid),node("Document",did,doc['document_id'],filed_date=doc['filed_date']),edge("FILED_UNDER",did,cid)]
    yield dict(locator={**base,"char_start":0,"char_end":len(text)},passage=text,method="document-metadata",facts=common)
    # Only these explicit relation sentences assert ownership, location, or case participation.
    person_pattern=r"Person (?P<name>[^\n\[.]+) \[ID:(?P<pid>[A-Za-z0-9_-]+)\]"
    declared=[]
    for m in re.finditer(person_pattern,text):
        pid="person:demo:"+m['pid'];declared.append((m.start(),m.end(),pid))
        tail=text[m.end():].split('\n',1)[0]
        role = None
        role_match = re.search(r"\bis (?:named as|referenced in this case as|referenced as)\s+([^.\n]+?)(?:\s+in this case)?\.?$", tail, re.IGNORECASE)
        if role_match:
            role = role_match.group(1).strip()
        elif "is referenced in this case" in tail:
            role = "Referenced in case"

        person_attrs = dict(authoritative_id=m['pid'])
        if role:
            person_attrs['case_role'] = role
            person_attrs['role'] = role

        facts=[node("Person",pid,m['name'].strip(),**person_attrs),edge("MENTIONED_IN",pid,did, str(m.start()))]
        if role:
            facts.append(edge("INVOLVED_IN_CASE",pid,cid,str(m.start()),role=role,case_role=role,source_text=f"{m['name'].strip()} - {role}"))
        own=re.match(r" owns account \[Bank:([^;\]]+); Account:([^\]]+)\]",tail)
        if own:
            aid=account(own[1],own[2]);facts.extend([node("Account",aid,own[1]+" / "+own[2],bank=own[1],account=own[2]),edge("OWNS_ACCOUNT",pid,aid,str(m.start())),edge("INVOLVED_IN_CASE",aid,cid,str(m.start()))])
        location=re.match(r" was recorded at \[Location:([^\]]+)\]",tail)
        if location:
            lid="location:"+uid("demo",location[1]);facts.extend([node("Location",lid,location[1]),edge("LOCATED_AT",pid,lid,str(m.start()))])
        end=m.end()+len(tail)
        yield dict(locator={**base,"char_start":m.start(),"char_end":end,"line_start":text.count('\n',0,m.start())+1},passage=text[m.start():end],method="explicit-identifier-rule",facts=facts)
    model=nlp if nlp is not None else pipeline()
    for ent in model(text).ents:
        kind={"PERSON":"Person","ORG":"Organization","GPE":"Location","LOC":"Location"}.get(ent.label_)
        if not kind or any(a<=ent.start_char<b for a,b,_ in declared):continue
        entity="mention:"+uid(did,ent.start_char,ent.end_char)
        yield dict(locator={**base,"char_start":ent.start_char,"char_end":ent.end_char},passage=ent.text,
                   method="spacy-en_core_web_sm",confidence=0.7,
                   extraction_version='model:'+model.meta.get('version','unknown')+';adapter:0.1',
                   confidence_basis='uncalibrated review-priority heuristic; model does not expose span probabilities',
                   facts=[node(kind,entity,ent.text),edge("MENTIONED_IN",entity,did,str(ent.start_char))])


def raw_text_records(text):
    """Generic NER observations for pasted text, with no inferred relationships."""
    if not text.strip() or '\x00' in text:
        raise ValueError('Provide nonblank text without NUL characters')
    model = pipeline()
    version = model.meta.get('version', 'unknown')
    yield {
        'locator': {'char_start': 0, 'char_end': min(len(text), 360), 'text_label': 'Source excerpt'},
        'passage': text[:360], 'method': 'raw-text-source', 'facts': [],
    }
    for entity in model(text).ents:
        yield {
            'locator': {'char_start': entity.start_char, 'char_end': entity.end_char,
                        'text_label': entity.label_, 'offset_basis': 'decoded UTF-8 text'},
            'passage': entity.text, 'method': 'spacy-en_core_web_sm',
            'extraction_version': f'model:{version};raw-text:1',
            'confidence': None, 'confidence_basis': 'Unreviewed model output; no calibrated confidence',
            'facts': [],
        }


def name_tokens(label):
    return tuple(re.findall(r"[^\W_]+", unicodedata.normalize('NFKC', label).casefold()))


def name_match(left, right, threshold):
    score = SequenceMatcher(None, ' '.join(left), ' '.join(right), autojunk=False).ratio()
    if left == right:
        return ('normalized_name', score) if left else (None, score)
    if len(left) == len(right) and len(left) > 1:
        if sorted(left) == sorted(right):
            return 'reordered_name', score
        for ordered in (right, right[::-1]):
            pairs = list(zip(left, ordered, strict=True))
            if not any(a == b and len(a) > 1 for a, b in pairs):
                continue
            differences = [(a, b) for a, b in pairs if a != b]
            if differences and all(min(len(a), len(b)) == 1 and a[0] == b[0] for a, b in differences):
                return 'initials', score
            if len(differences) == 1:
                a, b = differences[0]
                if min(len(a), len(b)) >= 4 and SequenceMatcher(None, a, b, autojunk=False).ratio() >= .75:
                    return 'spelling_variant', score
    return ('similar_name' if score >= threshold else None), score


def candidates(nodes,threshold=0.9):
    from .limits import check
    people=[n for n in nodes if n['type']=='Person'];result=[]
    check(len(people)*(len(people)-1)//2,'CANDIDATE_PAIRS',20000)
    tokens = {person['id']: name_tokens(person['label']) for person in people}
    for i,a in enumerate(people):
        for b in people[i+1:]:
            aid=a['attrs'].get('authoritative_id');bid=b['attrs'].get('authoritative_id')
            if aid and bid and aid!=bid:continue
            basis, score = name_match(tokens[a['id']], tokens[b['id']], threshold)
            if basis:
                left,right=sorted([a['id'],b['id']])
                first, second = (a, b) if left == a['id'] else (b, a)
                result.append(dict(id=uid(left,right),left=left,right=right,left_name=first['label'],right_name=second['label'],
                                   similarity=score,match_basis=basis,state="pending",left_evidence_ids=first['evidence_ids'],
                                   right_evidence_ids=second['evidence_ids'],
                                   evidence_ids=sorted(set(a['evidence_ids']+b['evidence_ids']))))
    return sorted(result,key=lambda x:(-x['similarity'],x['id']))
