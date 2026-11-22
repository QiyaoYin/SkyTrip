"""Build the bundled overseas weather points from a GeoNames cities500.zip snapshot."""
from collections import defaultdict
import base64
import csv
import io
import json
import math
from pathlib import Path
import sys
from zipfile import ZipFile
import zlib

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'src/data'
EXCLUDED = {'CN', 'HK', 'MO', 'TW'}
# Leave room for the existing map page and its assets in the WeChat main package.
DATA_BUDGET = 300_000


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


base = json.loads((DATA / 'weather-places.json').read_text(encoding='utf-8'))
existing = defaultdict(list)
for point_id, _, lat, lon, *_ in base:
    if point_id.startswith('n'):
        existing[math.floor(lat * 50)].append((lat, lon))


def near_existing(lat, lon):
    band = math.floor(lat * 50)
    longitude_scale = math.cos(math.radians(lat))
    return any(
        (lat - other_lat) ** 2 + ((lon - other_lon) * longitude_scale) ** 2 < .012 ** 2
        for nearby in range(band - 1, band + 2)
        for other_lat, other_lon in existing[nearby]
    )


def minimum_zoom(code, pop):
    if code in {'PPLC', 'PPLG'}:
        return 3
    if code == 'PPLA' or pop >= 150_000:
        return 5
    if code == 'PPLA2' or pop >= 40_000:
        return 6
    if code == 'PPLA3' or pop >= 12_000:
        return 7
    return 8


regions = defaultdict(list)
known_countries = set()
with ZipFile(sys.argv[1]) as archive, archive.open('cities500.txt') as source:
    for row in csv.reader(io.TextIOWrapper(source, encoding='utf-8'), delimiter='\t'):
        point_id, name = row[:2]
        lat, lon = map(float, row[4:6])
        code, country, admin = row[7], row[8], row[10]
        pop = int(row[14])
        if country in EXCLUDED or not country or code in {'PPLH', 'PPLQ', 'PPLW'}:
            continue
        known_countries.add(country)
        if near_existing(lat, lon):
            continue
        zoom = minimum_zoom(code, pop)
        regions[country, admin].append((zoom, pop, [int(point_id), name, round(lat, 4), round(lon, 4), zoom]))

candidates = []
for (country, _), group in regions.items():
    for region_rank, (zoom, pop, point) in enumerate(sorted(group, key=lambda item: (item[0], -item[1], item[2][0]))):
        candidates.append((region_rank, zoom, -pop, country, point))

# Ensure each country with new points gets a representative before using the
# remaining space for administrative seats and larger localities.
first_by_country = {}
for candidate in sorted(candidates, key=lambda item: (item[1], item[2], item[4][0])):
    first_by_country.setdefault(candidate[3], candidate)
first_ids = {item[4][0] for item in first_by_country.values()}
ordered = sorted(candidates, key=lambda item: (
    item[4][0] not in first_ids, item[0], item[1], item[2], item[4][0],
))

def pack(count):
    selected = defaultdict(list)
    for _, _, _, country, point in ordered[:count]:
        selected[country].append(point)
    raw = encode(dict(sorted(selected.items()))).encode('utf-8')
    payload = base64.b64encode(zlib.compress(raw, level=9)).decode('ascii')
    return payload, len(selected)


# Pack the largest prioritized prefix that fits the main package budget.
low, high = 0, len(ordered) + 1
while high - low > 1:
    count = (low + high) // 2
    payload, _ = pack(count)
    if len(payload) <= DATA_BUDGET:
        low = count
    else:
        high = count
payload, countries = pack(low)
output = DATA / 'overseas-weather-places.json'
output.write_bytes((encode(payload) + '\n').encode('ascii'))
print(f'Added {low:,} weather points across {countries} countries/territories')
print(f'GeoNames source contained {len(known_countries)} overseas countries/territories; output {output.stat().st_size:,} bytes')
