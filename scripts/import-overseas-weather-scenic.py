"""Extract overseas World Heritage representative points from UNESCO DataHub."""
import json
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
records = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
rows = {}
for record in records:
    country = record.get('iso_codes') or []
    if isinstance(country, str):
        country = country.replace(',', ' ').split()
    if any(code.lower() in {'cn', 'hk', 'mo', 'tw'} for code in country):
        continue
    point = record.get('geo_point_2d') or {}
    latitude, longitude = point.get('lat'), point.get('lon')
    name = record.get('name_zh') or record.get('name_en')
    id = record.get('id_no')
    if not id or not name or not isinstance(latitude, (int, float)) or not isinstance(longitude, (int, float)):
        continue
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        continue
    context = record.get('states_names') or ' / '.join(country)
    if isinstance(context, list):
        context = ' / '.join(context)
    rows[id] = ['scenic-unesco-' + str(id), name, round(latitude, 5), round(longitude, 5),
                7, 0, context, None, None, str(id)]

normalized = subprocess.check_output(['node', root / 'scripts/simplify-weather-names.mjs'],
                                     input=json.dumps(list(rows.values()), ensure_ascii=False).encode())
(root / 'src/data/overseas-weather-scenic.json').write_bytes(normalized)
print(f'Imported {len(rows):,} overseas UNESCO sites')
