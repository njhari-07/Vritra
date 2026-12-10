# Location timeline

Timeline shows confirmed document places on the map and groups recorded events by date. Set **From** and **Through** under **Recorded events** to filter in India Standard Time. A date-only event matches any window that overlaps its reported date, and ranges stay visible when they overlap the window. Source actions open the evidence drawer.

Previously saved coordinate observations still appear as events. Their source rows and reported accuracy remain in the ledger. For fixture generation and proximity tests, the existing authenticated location endpoints and CSV templates are still available. Coordinate observations are evidence-only and carry the source’s reported labels.

## Locations named in documents

English FIRs, court documents, and pasted text retain source-linked place names. Explicit address labels, reported sightings, and reported event locations carry separate relationship labels. The Timeline tab lists those records for review. Once a candidate is confirmed, MapLibre shows either a site marker or an area-level reference. Dated records appear in the event list, and the original wording is preserved on the evidence record. An investigator can link a reported sighting to a person already in the active case.

The map uses MapLibre and locally hosted [Protomaps vector tiles](https://docs.protomaps.com/basemaps/maplibre) derived from [OpenStreetMap](https://www.openstreetmap.org/copyright). The installed archives cover India at overview zoom and Bengaluru, Mysuru, and surrounding areas at street zoom. Clicking a site pin or area marker opens controls to zoom to the place and view its source evidence. The Natural Earth outline provides context beyond tile coverage and serves as the fallback when the archives are missing.

MAHA looks up Indian names in the bundled catalogue and the optional offline India Post and LGD index. Postal results are area references. An optional Nominatim service uses a loopback endpoint configured with `MAHA_LOCAL_GEOCODER`. The map and place search keep case viewports, documents, and queries local. [Index setup and evaluation](../evaluation/india-location-extraction.md)

Source data are from [Natural Earth land](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson), [populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/), and [airport references](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_10m_airports.geojson).

### Install map assets

Use the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli) and a current [Protomaps daily build](https://maps.protomaps.com/builds). Run from the project root. The build URL below identifies the snapshot used for the local installation. Use a current build when that snapshot expires.

```bash
map_build=https://build.protomaps.com/20261123.pmtiles
map_assets=data/private/map-assets
mkdir -p "$map_assets"
pmtiles extract "$map_build" "$map_assets/india.pmtiles.tmp" --bbox=67.5,6.5,98,36.5 --maxzoom=9 --overfetch=.35
pmtiles extract "$map_build" "$map_assets/south-karnataka.pmtiles.tmp" --bbox=75.85,11.85,78.3,13.75 --maxzoom=15 --overfetch=.35
for region in india south-karnataka; do
  pmtiles verify "$map_assets/$region.pmtiles.tmp" && mv "$map_assets/$region.pmtiles.tmp" "$map_assets/$region.pmtiles"
done
for range in 0-255 256-511 768-1023 8192-8447 8448-8703; do
  curl -fL "https://protomaps.github.io/basemaps-assets/fonts/Noto%20Sans%20Regular/$range.pbf" \
    -o "$map_assets/noto-sans-$range.pbf"
done
for sprite in light.json light.png light@2x.json light@2x.png dark.json dark.png dark@2x.json dark@2x.png; do
  curl -fL "https://protomaps.github.io/basemaps-assets/sprites/v4/$sprite" -o "$map_assets/$sprite"
done
```

The archives take about 145 MiB together and are excluded from Git. The backend serves only the expected map filenames under `/api/map-assets/` and supports HTTP range reads.

## Reproduce the fictional investigation

Run from the project root. This command creates a temporary ledger and writes the invented input files, expected answers, output checks, and Markdown report to an empty destination.

```bash
.venv/bin/python scripts/evaluate_synthetic_investigation.py --case DEMO-RIVER-VERIFY --out /tmp/maha-river-verify
```

Adding `--live` creates the fictional case on the existing local service using the locally configured investigator token. Choose a fresh demo case identifier and keep generated run artifacts in the private data directory.
