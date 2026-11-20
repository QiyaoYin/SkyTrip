"""Import the Atlas of China CC BY 4.0 open-data CSVs as scenic weather points."""
import csv
import json
from pathlib import Path
import subprocess
import sys

from map_coordinates import wgs_to_gcj

root = Path(__file__).resolve().parents[1]
sites_path, featured_path = map(Path, sys.argv[1:])
local_regions = {'710000', '810000', '820000'}
sites = {}

for path in (sites_path, featured_path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            codes = set(row['designations'].split('; '))
            if path == sites_path and not (codes & {'5A', '4A'} or row['region_id'] in local_regions):
                continue
            name = row['name_zh'].strip()
            if not name or not row['lat'] or not row['lon']:
                continue
            latitude, longitude = float(row['lat']), float(row['lon'])
            if not (3 <= latitude <= 54 and 73 <= longitude <= 136):
                continue
            map_longitude, map_latitude = longitude, latitude
            if row['region_id'] != '710000':
                map_longitude, map_latitude = wgs_to_gcj(longitude, latitude)
            rank = 2 if '5A' in codes else 1 if '4A' in codes else 0
            sites[row['id']] = ['scenic-' + row['id'], name, latitude, longitude, 5,
                                rank, row['region'], None, [round(map_latitude, 6), round(map_longitude, 6)]]

rows = sorted(sites.values(), key=lambda row: (-row[5], row[0]))
normalized = subprocess.check_output(['node', root / 'scripts/simplify-weather-names.mjs'],
                                     input=json.dumps(rows, ensure_ascii=False).encode())
(root / 'src/data/china-weather-scenic.json').write_bytes(normalized)
print('{} scenic points ({} tagged 5A, {} tagged 4A)'.format(
    len(rows), sum(row[5] == 2 for row in rows), sum(row[5] == 1 for row in rows)))
