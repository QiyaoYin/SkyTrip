import json
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[1]
output = root / 'src/data/weather-places.json'
keep_overseas = sys.argv[1] == '--domestic-only'
features = [] if keep_overseas else json.loads(pathlib.Path(sys.argv[1]).read_text())['features']
cities = [row for row in json.loads(output.read_text()) if row[0].startswith('n')] if keep_overseas else []
domestic = json.loads((root / 'src/data/china-weather-cities.json').read_text())
zooms = [1.5, 2.3, 3.5, 5]
for id, name, lat, lon, rank, pop, *metadata in domestic:
    cities.append([id, name, lat, lon, zooms[rank], pop, *metadata])
for feature in features:
    p=feature['properties']
    if p['ADM0_A3'] in {'CHN','HKG','MAC','TWN'} or not (p['FEATURECLA'].startswith('Admin-') or (p['FEATURECLA'].lower() == 'populated place' and (p['WORLDCITY'] or p['POP_MAX'] >= 20000))): continue
    lon,lat=feature['geometry']['coordinates']
    name = p.get('NAME_ZH') or p['NAME']
    if p['NAME'] == 'Juina' and p['ADM0_A3'] == 'BRA':
        lat, lon = -11.378, -58.741  # IBGE municipal seat.
    if p['NAME'] == 'Lisburn' and p['ADM0_A3'] == 'GBR':
        name = '利斯伯恩'  # Distinguish Lisburn from Lisbon (里斯本).
    context = ' · '.join(dict.fromkeys(part for part in [p.get('ADM0NAME'), p.get('ADM1NAME'), p['NAME']] if part))
    cities.append([f'n{p["NE_ID"]}',name,round(lat,5),round(lon,5),max(1.5,min(7,p['MIN_ZOOM']-2)),p['POP_MAX'],context])
cities.sort(key=lambda row:(row[4],-row[5],row[0]))
converted = subprocess.check_output(['node', root / 'scripts/simplify-weather-names.mjs'],
                                    input=json.dumps(cities, ensure_ascii=False).encode())
output.write_bytes(converted)
