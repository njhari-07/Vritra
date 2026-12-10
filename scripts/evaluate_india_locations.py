"""Evaluate source spans, local map candidates and an experimental spaCy location model."""

import argparse
from collections import Counter, defaultdict
from contextlib import closing
from difflib import SequenceMatcher
import hashlib
from importlib.util import spec_from_file_location, module_from_spec
from io import BytesIO
import json
import os
from pathlib import Path
import random
import re
from time import monotonic

from PIL import Image, ImageDraw
from reportlab.pdfgen.canvas import Canvas
import spacy
from spacy.training import Example

from maha import places
from maha.document_intake import document_pages
from maha.nlp import raw_text_records
from maha.india_reference import normalize

FIXTURES = Path('docs/evaluation/india-place-fixtures.json')
LABEL = 'INDIA_PLACE'
ADDRESS_FIELDS = ('building', 'street', 'landmark', 'area', 'city', 'state', 'pincode')


def annotated(value):
    text, spans, last = '', [], 0
    for marker in re.finditer(r'\[\[(.+?)\]\]', value):
        text += value[last:marker.start()]
        start = len(text)
        text += marker[1]
        spans.append((start, len(text)))
        last = marker.end()
    return text + value[last:], spans


def rendered(text, kind):
    buffer = BytesIO()
    if kind == 'pdf':
        canvas = Canvas(buffer, pagesize=(800, 195))
        for index, line in enumerate(text.splitlines()):
            canvas.drawString(35, 150 - index * 18, line)
        canvas.save()
    else:
        from PIL import ImageFont

        font = ImageFont.truetype('DejaVuSans.ttf', 32)
        with Image.new('RGB', (2000, 240), 'white') as image:
            ImageDraw.Draw(image).multiline_text((55, 80), text, font=font, fill='black')
            image.save(buffer, 'PNG')
    return buffer.getvalue()


def source_views(fixtures):
    for fixture in fixtures:
        text, spans = annotated(fixture['text'])
        for kind in ('paste', 'pdf', 'scan'):
            observed = text
            if kind != 'paste':
                _, pages = document_pages(rendered(text, kind), monotonic() + 20)
                with closing(pages):
                    _, observed, _ = next(pages)
            golden = {}
            for start, end in spans:
                passage = text[start:end]
                # The source passage must survive OCR verbatim to receive exact-span credit.
                index = start if text == observed else observed.find(passage)
                if index >= 0 and observed[index:index + len(passage)] == passage:
                    golden[index, index + len(passage)] = passage
            yield fixture, kind, text, observed, spans, golden


def supplemental(path, excluded):
    by_state = defaultdict(list)
    with path.open(encoding='utf-8') as source:
        for line in source:
            row = json.loads(line)
            values = row['truth']
            state = normalize(values.get('state') or '')
            city = normalize(values.get('city') or '')
            if not city or not state or city in excluded or any(
                normalize(values.get(field) or '') in excluded for field in ('area', 'landmark')
            ):
                continue
            text = next(message['content'] for message in row['prompt'] if message['role'] == 'user')
            spans = set()
            for field in ADDRESS_FIELDS:
                value = values.get(field)
                if not value:
                    continue
                matches = list(re.finditer(r'(?<!\w)' + re.escape(value) + r'(?!\w)', text, re.I))
                if len(matches) == 1:
                    spans.add(matches[0].span())
            accepted = []
            for start, end in sorted(spans, key=lambda pair: (pair[0], pair[0] - pair[1])):
                if not accepted or accepted[-1][1] <= start:
                    accepted.append((start, end))
            if accepted:
                by_state[state].append((text, accepted))
    randomizer = random.Random(42)
    for state in sorted(by_state):
        rows = by_state[state]
        yield from randomizer.sample(rows, min(24, len(rows)))


def train(fixtures, address_data):
    spacy.util.fix_random_seed(42)
    model = spacy.load('en_core_web_sm', enable=['tok2vec', 'ner'])
    model.get_pipe('ner').add_label(LABEL)
    optimizer = model.resume_training()
    def place_names(fixture):
        return [normalize(part.strip()) for group in re.findall(r'\[\[(.+?)\]\]', fixture['text'])
                for part in group.split(',') if part.strip()]
    excluded = {normalize(fixture['target']) for fixture in fixtures if fixture['target']}
    excluded.update(name for fixture in fixtures if fixture['split'] == 'test' for name in place_names(fixture))
    dev = [annotated(item['text']) for item in fixtures if item['split'] == 'dev']
    addresses = list(supplemental(address_data, excluded)) if address_data else []
    examples = []
    for text, spans in dev * 8 + addresses:
        doc = model.make_doc(text)
        aligned = [(a, b, LABEL) for a, b in spans if doc.char_span(a, b) is not None]
        if aligned or not spans:
            examples.append(Example.from_dict(doc, {'entities': aligned}))
    randomizer = random.Random(42)
    for _ in range(6):
        randomizer.shuffle(examples)
        for batch in spacy.util.minibatch(examples, size=24):
            model.update(batch, sgd=optimizer, drop=.2)
    return model, {'dev_documents': len(dev), 'supplemental_sampled': len(addresses), 'training_examples': len(examples)}


def baseline_module(path):
    spec = spec_from_file_location('maha._location_baseline', path)
    module = module_from_spec(spec)
    module.__file__ = str(Path(places.__file__))
    spec.loader.exec_module(module)
    return module


def summarize(counts):
    tp, fp, fn = (counts[field] for field in ('tp', 'fp', 'fn'))
    divide = lambda a, b: round(a / b, 4) if b else None
    return {
        'documents': counts['documents'], 'gold_spans': tp + fn,
        'precision': divide(tp, tp + fp), 'recall': divide(tp, tp + fn), 'f1': divide(2 * tp, 2 * tp + fp + fn),
        'false_positives': fp, 'misses': fn,
        'map_examples': counts['map_examples'],
        'map_top_1': divide(counts['top1'], counts['map_examples']),
        'map_top_3': divide(counts['top3'], counts['map_examples']),
        'end_to_end_top_1': divide(counts['end_top1'], counts['end_examples']),
        'end_to_end_top_3': divide(counts['end_top3'], counts['end_examples']),
        'transcription_similarity': divide(counts['transcription_similarity'], counts['documents']),
    }


def map_result(fixture, text, candidates):
    target = normalize(fixture['target'])
    region = normalize(fixture['region'])
    matches = []
    for index, choice in enumerate(candidates(text)):
        name = normalize(choice['name'])
        precise = fixture['kind'] != 'site' or choice['geometry'] == 'point'
        if f' {target} ' in f' {name} ' and f' {region} ' in f' {name} ' and precise:
            matches.append(index)
    return 0 in matches, any(index < 3 for index in matches)


def evaluate(views, variants):
    counts = {name: defaultdict(Counter) for name in variants}
    for fixture, kind, plain, text, spans, gold in views:
        observations = list(raw_text_records(text))
        for name, (extract, lookup) in variants.items():
            result = set()
            for row in extract(text, observations):
                start, end = row['locator']['place_start'], row['locator']['place_end']
                assert 0 <= start < end <= len(text) and text[start:end] == row['document_place']['text']
                result.add((start, end))
            tp = len(result & gold.keys())
            increments = Counter(documents=1, tp=tp, fp=len(result) - tp, fn=len(spans) - tp,
                                 transcription_similarity=SequenceMatcher(None, plain.split(), text.split(), autojunk=False).ratio())
            if fixture['target']:
                start, end = spans[0]
                if kind == 'paste':
                    # Count the oracle-span lookup once per document, independently of extraction.
                    first, third = map_result(fixture, plain[start:end], lookup)
                    increments.update(map_examples=1, top1=first, top3=third)
                first, third = (False, False)
                if result & gold.keys():
                    first, third = map_result(fixture, next(gold[span] for span in sorted(result & gold.keys())), lookup)
                increments.update(end_examples=1, end_top1=first, end_top3=third)
            for group in ('overall', 'format:' + kind, 'region:' + fixture['region'], 'place:' + fixture['kind']):
                counts[name][group].update(increments)
    return {name: {group: summarize(value) for group, value in groups.items()} for name, groups in counts.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--addresses', type=Path)
    parser.add_argument('--baseline-reader', type=Path)
    parser.add_argument('--baseline-catalogue', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    fixtures = json.loads(FIXTURES.read_text())
    holdout = [item for item in fixtures if item['split'] == 'test']
    # Load the same view once so OCR variation never changes the comparison.
    views = list(source_views(holdout))
    report = {
        'holdout_documents': len(holdout),
        'fixtures_sha256': hashlib.sha256(FIXTURES.read_bytes()).hexdigest(),
        'models': {'spacy': spacy.__version__, 'baseline': 'en_core_web_sm'},
    }
    if args.addresses:
        with args.addresses.open('rb') as source:
            report['address_training_sha256'] = hashlib.file_digest(source, 'sha256').hexdigest()
    if args.baseline_reader:
        baseline = baseline_module(args.baseline_reader)
        original = os.environ.get('MAHA_PLACE_CATALOG')
        if args.baseline_catalogue:
            os.environ['MAHA_PLACE_CATALOG'] = str(args.baseline_catalogue)
        report['results'] = evaluate(views, {'baseline': (baseline.document_place_records, baseline.lookup_place)})
        if original is None:
            os.environ.pop('MAHA_PLACE_CATALOG', None)
        else:
            os.environ['MAHA_PLACE_CATALOG'] = original
    else:
        report['results'] = {}
    model, report['training'] = train(fixtures, args.addresses)
    def supplemented(text, observations):
        spans = [(entity.start_char, entity.end_char) for entity in model(text).ents if entity.label_ == LABEL]
        return places.document_place_records(text, observations, extra_spans=spans)
    variants = {
        'rules_lookup': (places.document_place_records, places.lookup_place),
        'rules_lookup_spacy': (supplemented, places.lookup_place),
    }
    report['results'].update(evaluate(views, variants))
    args.output.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
