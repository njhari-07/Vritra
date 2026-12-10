# Indian location extraction

MAHA uses the same place reader for pasted text, text PDFs, and scanned case documents. Explicit address and event fields retain their source wording. Context such as a district, state, or PIN on an adjacent labelled line stays with the evidence and helps rank candidates. Narrative location cues can recover names found in the local catalogue or directory index. Reviewers choose which result to map. An explicit reported date can appear in Timeline after confirmation.

## Results on fictional documents

The [fixture corpus](india-place-fixtures.json) contains 14 development and 16 held-out fictional documents, with separate case templates and held-out location names. Each holdout ran as pasted text, a digitally generated PDF, and a clean PNG read by Tesseract. Exact-span scoring requires the recorded offsets to point to the original place wording. Independent map scores use the 14 transcribed gold mentions once each. End-to-end scores require both exact extraction and a matching map candidate. The [full report](india-location-evaluation.json) includes counts, a regional and place-type breakdown, and input hashes.

| Configuration | Span precision | Span recall | Span F1 | Map top 1 | Map top 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous MAHA reader | 31.6% | 42.9% | 36.4% | 64.3% | 64.3% |
| Updated rules and lookup | 88.4% | 90.5% | 89.4% | 85.7% | 92.9% |
| Rules and lookup plus fine-tuned spaCy | 77.6% | 90.5% | 83.5% | 85.7% | 92.9% |

The updated span F1 was 92.9% on pasted text and digital PDFs and 82.8% on clean scans. End-to-end top-3 accuracy was 85.7% on text and digital PDFs and 78.6% on clean scans. These results describe this small fictional holdout. An authorized, de-identified real FIR holdout is needed to estimate field accuracy.

The experiment fine-tuned a separate `en_core_web_sm` copy using the development documents and up to 24 eligible Hugging Face address examples per normalized state. It sampled 653 address examples and used 759 aligned training examples including repeated development documents. Extra model spans added false positives with no recall gain, so the runtime uses the rules and lookup. On the same 4,501 InLegalNER test records, the judgment model reproduced 74.0% exact span-and-label F1 overall and 56.9% for GPE.

## Offline index and reproduction

The local run indexed 156,932 unique postal references and 617,035 distinct village name and administrative-area combinations. Village records without coordinates help recognize names. India Post office coordinates are displayed as area references when confirmed. The bundled catalogue and any configured loopback Nominatim provide additional matches.

| Input snapshot | Provenance |
| --- | --- |
| India Post CSV | [Public snapshot mirror](https://github.com/dropdevrahul/pincodes-india) of the Department of Posts [All India PIN Code Directory](https://data.gov.in/resource/all-india-pincode-directory-till-last-month). [Government Open Data License – India](https://data.gov.in/Godl) |
| LGD village roster | [Versioned Parquet mirror](https://github.com/vanga/india-local-government-directory) of the Ministry of Panchayati Raj [Local Government Directory](https://lgdirectory.gov.in/downloadDirectory.do). The mirror publishes source metadata with the snapshot. |
| Synthetic addresses | [Hugging Face training split](https://huggingface.co/datasets/abr-6024/indian-address-parsing-synthetic), labelled Apache 2.0 with India Post attribution. Only unambiguous verbatim address spans are used. |

Place the local inputs in `data/raw/india-location/` with the filenames below. The builder uses PyArrow for the optional LGD Parquet input. The benchmark uses Tesseract and DejaVu Sans to reproduce the clean scan fixtures.

```bash
.venv/bin/python scripts/build_india_location_index.py \
  --post data/raw/india-location/india-post.csv \
  --villages data/raw/india-location/lgd-villages.parquet

baseline_dir=$(mktemp -d)
git show 177acd1:maha/places.py > "$baseline_dir/places.py"
git show 177acd1:maha/india_places.json > "$baseline_dir/india_places.json"
env -u MAHA_LOCAL_GEOCODER OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 \
  .venv/bin/python scripts/evaluate_india_locations.py \
  --addresses data/raw/india-location/hf-train.jsonl \
  --baseline-reader "$baseline_dir/places.py" \
  --baseline-catalogue "$baseline_dir/india_places.json" \
  --output /tmp/maha-india-location-evaluation.json
```

The builder writes `data/private/india-location/reference.sqlite3`. Set `MAHA_INDIA_REFERENCE` for an alternate local index. The downloaded sources and generated index are excluded from Git.
