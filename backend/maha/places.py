"""Source-backed place mentions and local geocoding."""

from datetime import date, datetime, timezone
from functools import lru_cache
from http.client import HTTPConnection, HTTPException
import json
from math import isfinite
import os
from pathlib import Path
import re
from urllib.parse import urlencode, urlsplit

from .india_reference import AREA_WORD, known_names, normalize, postal_matches
from .store import uid


PLACE_LABELS = {'GPE', 'LOC', 'LOCATION', 'FAC', 'PLACE'}
PLACE_LINES = [
    ('reported_presence', re.compile(
        r'^[ \t]*(?:Witness (?:statement|account):[ \t]*)?(?P<subject>[A-Z][A-Za-z .\'-]{2,78}?)'
        r'[ \t]+was (?:seen|reported|recorded) (?:at|in)[ \t]+(?P<place>[^\r\n;]{2,180})$', re.M | re.I)),
    ('event_location', re.compile(
        r'^[ \t]*(?P<subject>Incident|Meeting|Delivery|Handover|Search|Pickup|Seizure|Inspection|Hearing|Event)'
        r'[ \t]+(?:took place|occurred|was reported) (?:at|in)[ \t]+(?P<place>[^\r\n;]{2,180})$', re.M | re.I)),
    ('address', re.compile(
        r'^[ \t]*(?P<subject>Registered address|Office address|Address of premises|Police station address|Court address|'
        r'Place of occurrence|Location of offence|Scene of offence|Where the incident occurred|Incident site|Site of incident|'
        r'Recovery location|Search location|Residence of complainant|Reported address|Address)'
        r'[ \t]*(?::|[–—]|-(?=[ \t]))[ \t]*(?P<place>[^\r\n;]{2,180})\r?$', re.M | re.I)),
]
EVENT_FIELDS = {'place of occurrence', 'location of offence', 'scene of offence',
                'where the incident occurred', 'incident site', 'site of incident',
                'recovery location', 'search location'}
DATE_SUFFIX = re.compile(
    r'[ \t]+on[ \t]+(?P<date>\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})'
    r'(?:[ \t]+at[ \t]+(?P<clock>\d{2}:\d{2}(?::\d{2})?)(?:[ \t]+(?P<zone>IST|Z|[+-]\d{2}:\d{2}))?)?$',
    re.I,
)
PLACE_CUE = re.compile(r'\b(?i:at|in|near|from|towards|outside|to)[ \t]+(?=[A-Z])')
COMMA = re.compile(r'[ \t]*,[ \t]*')
ORG_SUFFIX = re.compile(r'\b(?:limited|ltd|llp|private limited|pvt\.?\s*ltd)\b', re.I)
ADDRESS_CONTEXT = re.compile(r'[ \t]*(?:locality|taluk|district|state|pin(?:[ \t]*code)?)[ \t]*:[ \t]*([^;\r\n]{2,75})', re.I)


def place_record(text, start, end, relation, subject=None, when=None, time_basis='not_supplied', *, context_end=None, context=()):
    first = text.rfind('\n', 0, start) + 1
    last = text.find('\n', end)
    last = len(text) if last < 0 else last
    if context_end is not None:
        last = context_end
    label = {'address': 'Printed address', 'reported_presence': 'Reported presence',
             'event_location': 'Reported event location', 'mention': 'Place mention'}[relation]
    return {
        'locator': {'char_start': first, 'char_end': last, 'place_start': start, 'place_end': end, 'text_label': label},
        'passage': text[first:last], 'method': 'document-place-mention', 'facts': [], 'confidence': None,
        'confidence_basis': 'Place or location association as reported by the source',
        'event_time': when, 'time_basis': time_basis,
        'document_place': {'text': text[start:end], 'relation': relation, 'subject': subject,
                           **({'address_context': list(context)} if context else {})},
    }


def contextual_spans(text, observations, explicit):
    """Match local names immediately after a prose location cue."""
    candidates = []
    organizations = [(item['locator']['char_start'], item['locator']['char_end'])
                     for item in observations if item.get('locator', {}).get('text_label') == 'ORG']
    for cue in PLACE_CUE.finditer(text):
        start = cue.end()
        if any(left <= start < right for left, right in explicit):
            continue
        tail = re.split(r'[.;\r\n]', text[start:start + 120], maxsplit=1)[0]
        if ORG_SUFFIX.search(tail[:70]) or any(left <= start < right for left, right in organizations):
            continue
        parts = []
        offset = 0
        for separator in (*COMMA.finditer(tail), None):
            stop = separator.start() if separator else len(tail)
            ends = [offset + word.end() for word in AREA_WORD.finditer(tail[offset:stop])]
            parts.append([(normalize(tail[offset:end]), start + end) for end in ends[:6] if end - offset >= 4])
            if separator:
                offset = separator.end()
        candidates.append((start, parts))
    if not candidates:
        return
    catalog_names, regions = catalogue_names(catalogue_path())
    keys = {name for _, parts in candidates for part in parts for name, _ in part}
    known = catalog_names | known_names(keys)
    for start, parts in candidates:
        matched = next(((name, end) for name, end in reversed(parts[0]) if name in known), None)
        if not matched:
            continue
        _, end = matched
        for part in parts[1:]:
            if not COMMA.match(text, end):
                break
            extension = next((stop for name, stop in reversed(part) if name in known or name in regions), None)
            if extension is None:
                break
            end = extension
        yield start, end


def document_place_records(text, observations, *, extra_spans=()):
    explicit = []
    for relation, pattern in PLACE_LINES:
        for match in pattern.finditer(text):
            start, end = match.span('place')
            value = match['place'].rstrip(' .\r\t')
            when = None
            time_basis = 'not_supplied'
            if suffix := DATE_SUFFIX.search(value):
                try:
                    raw_date = suffix['date']
                    when = (datetime.strptime(raw_date, '%d/%m/%Y').date() if '/' in raw_date
                            else date.fromisoformat(raw_date)).isoformat()
                except ValueError:
                    continue
                time_basis = 'date_only'
                if suffix['zone']:
                    zone = suffix['zone'].upper().replace('IST', '+05:30')
                    try:
                        instant = datetime.fromisoformat(f"{when}T{suffix['clock']}{zone}")
                        when = instant.astimezone(timezone.utc).isoformat(timespec='seconds')
                        time_basis = 'explicit_UTC'
                    except ValueError:
                        pass  # The printed date is still usable if the clock is invalid.
                value = value[:suffix.start()].rstrip(' .,')
            if len(value) < 2:
                continue
            end = start + len(value)
            explicit.append((start, end))
            category = 'event_location' if match['subject'].casefold() in EVENT_FIELDS else relation
            context, context_end = [], match.end()
            if relation == 'address':
                for next_line in text[context_end:context_end + 340].splitlines()[1:5]:
                    context_match = ADDRESS_CONTEXT.fullmatch(next_line)
                    if not context_match:
                        break
                    context.append(context_match[1].strip())
                    context_end = text.index(next_line, context_end) + len(next_line)
            if context:
                explicit[-1] = start, context_end
            yield place_record(text, start, end, category, match['subject'], when, time_basis,
                               context_end=context_end if context else None, context=context)
    seen = list(explicit)
    for start, end in contextual_spans(text, observations, explicit):
        if not any(start < right and end > left for left, right in seen):
            seen.append((start, end))
            yield place_record(text, start, end, 'mention')
    for item in observations:
        locator = item.get('locator', {})
        label = locator.get('legal_label') or locator.get('text_label')
        if label not in PLACE_LABELS:
            continue
        start, end = locator['char_start'], locator['char_end']
        if any(start < right and end > left for left, right in seen):
            continue
        if label == 'FAC' and ORG_SUFFIX.search(text[start:end]):
            continue
        seen.append((start, end))
        yield place_record(text, start, end, 'mention')
    for start, end in extra_spans:
        if 0 <= start < end <= len(text) and not any(start < right and end > left for left, right in seen):
            seen.append((start, end))
            yield place_record(text, start, end, 'mention')


@lru_cache(maxsize=2)
def catalogue(path):
    with Path(path).open(encoding='utf-8') as source:
        return json.load(source)


def catalogue_path():
    return os.getenv('MAHA_PLACE_CATALOG', str(Path(__file__).with_name('india_places.json')))


@lru_cache(maxsize=2)
def catalogue_names(path):
    items = catalogue(path)
    names = {normalize(value) for item in items for value in (item['name'], *item.get('aliases', []))}
    return names, {normalize(item['region']) for item in items}


def ranked_catalogue_matches(place):
    path = catalogue_path()
    query = normalize(place)
    matches = []
    for item in catalogue(path):
        names = [normalize(value) for value in (item['name'], *item.get('aliases', []))]
        region = normalize(item['region'])
        if query in names or any(query == name + ' ' + region for name in names):
            score = 100
        elif any(name and len(name) >= 4 and f' {name} ' in f' {query} ' for name in names):
            score = 38 + (8 if f' {region} ' in f' {query} ' else 0)
        else:
            continue
        level = item.get('level', 'city')
        matches.append((score, {
            'id': 'catalogue:' + item['id'], 'name': item['name'] + ', ' + item['region'],
            'lat': item['lat'], 'lon': item['lon'], 'level': level,
            'geometry': 'point' if level == 'site' else 'area', 'bounds': item.get('bounds'),
            'provider': 'Local reference catalogue',
        }))
    return matches


def local_nominatim(place):
    address = os.getenv('MAHA_LOCAL_GEOCODER', '')
    if not address:
        return []
    url = urlsplit(address)
    if (url.scheme != 'http' or url.hostname not in ('127.0.0.1', '::1')
            or url.username or url.password or url.query or url.fragment):
        return []
    params = urlencode({'q': place, 'format': 'jsonv2', 'countrycodes': 'in', 'limit': 6})
    connection = None
    try:
        connection = HTTPConnection(url.hostname, url.port, timeout=2.5)
        connection.request('GET', url.path.rstrip('/') + '/search?' + params, headers={'User-Agent': 'MAHA-local-place-review'})
        result = connection.getresponse()
        if result.status != 200:
            return []
        raw = result.read(262_145)
        if len(raw) > 262_144:
            return []
        records = json.loads(raw)
        matches = []
        for item in records:
            lat, lon = float(item['lat']), float(item['lon'])
            if not (isfinite(lat) and -90 <= lat <= 90 and isfinite(lon) and -180 <= lon <= 180):
                continue
            level = item.get('addresstype', item.get('type', 'place'))
            is_site = level in {'house', 'building', 'amenity', 'office', 'shop', 'tourism'}
            if is_site:
                site = normalize(item['display_name'].split(',', 1)[0])
                if not site or f' {site} ' not in f' {normalize(place)} ':
                    continue
            extent = item.get('boundingbox', [])
            bounds = [float(value) for value in extent] if len(extent) == 4 else None
            if bounds and not all(isfinite(value) for value in bounds):
                bounds = None
            matches.append({'id': 'osm:' + uid(item.get('osm_type'), item.get('osm_id'), lat, lon),
                            'name': item['display_name'][:400], 'lat': lat, 'lon': lon, 'level': level,
                            'geometry': 'point' if is_site else 'area', 'bounds': bounds,
                            'provider': 'Local Nominatim'})
        return matches
    except (TypeError, ValueError, KeyError, HTTPException, OSError):
        return []
    finally:
        if connection is not None:
            connection.close()


def lookup_place(text):
    local = [(85 if item['geometry'] == 'point' else 55, item) for item in local_nominatim(text)]
    candidates = local + ranked_catalogue_matches(text) + postal_matches(normalize(text))
    return [item for _, item in sorted(candidates, key=lambda result: (-result[0], result[1]['name']))[:12]]
