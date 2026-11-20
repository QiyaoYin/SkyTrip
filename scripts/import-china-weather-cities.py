"""Build weather points from AreaCity CSVs, DataV infos.json and Taiwan GeoJSON."""
import csv
import json
import math
from collections import Counter
from pathlib import Path
import subprocess
import sys
import zipfile

from map_coordinates import gcj_to_wgs

root = Path(__file__).resolve().parents[1]
admin_csv, geo_csv, datav_json, counties_json, townships_json, taiwan_geonames = map(Path, sys.argv[1:])
csv.field_size_limit(200_000_000)


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return {row['id']: row for row in csv.DictReader(stream)}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def crossings(ring, y):
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y):
            yield x1 + (y - y1) * (x2 - x1) / (y2 - y1)


def inside(point, polygon):
    x, y = point
    return sum(edge > x for ring in polygon for edge in crossings(ring, y)) % 2 == 1


def interior_point(polygons):
    # Prefer a wide interior section on the main landmass, avoiding coastal centroids at sea.
    best = None
    for polygon in polygons:
        low = min(y for _, y in polygon[0])
        high = max(y for _, y in polygon[0])
        for fraction in (.15, .3, .5, .7, .85):
            y = low + (high - low) * fraction
            edges = sorted(edge for ring in polygon for edge in crossings(ring, y))
            for left, right in zip(edges[::2], edges[1::2]):
                score = (right - left) * (high - low)
                if best is None or score > best[0]:
                    best = score, ((left + right) / 2, y)
    if best is None:
        raise ValueError('No interior point found')
    return best[1]


admin, geo, datav = read_csv(admin_csv), read_csv(geo_csv), read_json(datav_json)
rows, audit = [], Counter()
municipalities = {'11', '12', '31', '50'}
capitals = set('1301 1401 1501 2101 2201 2301 3201 3301 3401 3501 3601 3701 4101 4201 4301 4401 4501 4601 5101 5201 5301 5401 6101 6201 6301 6401 6501'.split())
metros = municipalities | {'4401', '4403'}
offshore_codes = {'460302': (112.346961, 16.834372), '460303': (112.896229, 9.548531)}


def add(id, name, point, rank, parent, context, gcj=False):
    lon, lat = point
    weather_lon, weather_lat = gcj_to_wgs(lon, lat) if gcj else point
    rows.append([id, name, round(weather_lat, 6), round(weather_lon, 6), rank, 0,
                 context, parent, [round(lat, 6), round(lon, 6)]])


for id, row in admin.items():
    if id.startswith(('71', '81', '82')) or id not in geo:
        continue
    depth = int(row['deep'])
    name, parent = row['ext_name'], row['pid']
    if depth == 0 and id not in municipalities:
        continue
    if parent in admin and admin[parent]['ext_name'] == name:
        # Source repeats municipalities and cities with no county subdivision as filler rows.
        continue
    if parent[:2] in municipalities:
        parent = parent[:2]
    elif len(parent) <= 2:
        parent = None

    source = geo[id]
    if source['geo'] in ('', 'EMPTY') or source['name'] != name:
        audit['unmatched AreaCity records'] += 1
        continue
    point = tuple(map(float, source['geo'].split()))
    code = id.ljust(6, '0')
    reference = datav.get(code, {})
    alternate = reference.get('center') if reference.get('name') == name else None
    if alternate:
        distance = 111 * math.hypot(point[1] - alternate[1],
                                    (point[0] - alternate[0]) * math.cos(math.radians(point[1])))
        audit['DataV name/code matches'] += 1
        audit['centers within 10 km' if distance <= 10 else 'centers more than 10 km apart'] += 1
    polygons = ([[[tuple(map(float, pair.split())) for pair in line.split(',')]]
                 for line in source['polygon'].split(';')] if source['polygon'] not in ('', 'EMPTY') else [])
    if id in offshore_codes:
        # Keep the mapped island seats. Administrative maritime polygons are unsuitable weather samples.
        point = offshore_codes[id]
    elif polygons and not any(inside(point, polygon) for polygon in polygons):
        if alternate and any(inside(alternate, polygon) for polygon in polygons):
            point = alternate
            audit['outside center replaced by DataV'] += 1
        else:
            point = interior_point(polygons)
            audit['outside center replaced by interior point'] += 1
    elif not polygons:
        audit['no boundary available'] += 1
    rank = 3 if depth == 2 else 0 if id in metros else 1 if id in capitals else 2
    add('cn' + id, name, point, rank, 'cn' + parent if parent else None, source['ext_path'], gcj=True)


for code, id, name in [('810000', 'hk', '香港'), ('820000', 'mo', '澳门')]:
    region = datav[code]
    # DataV lists the local districts that AreaCity collapses into the region itself.
    add(id, name, tuple(region['center']), 0, None, name, gcj=True)
    for district in region['children']:
        district_name = district['name'].replace('路凼填海区', '路氹填海区')
        add(id + str(district['adcode']), district_name, tuple(district['center']), 3, id, name, gcj=True)


def feature_polygons(feature):
    geometry = feature['geometry']
    return [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']


def place_aliases(name):
    normalized = name.replace('臺', '台')
    if not normalized:
        return set()
    if len(normalized) > 1 and normalized[-1] in '鄉鎮市區縣':
        return {normalized, normalized[:-1]}
    return {normalized}


town_places, county_seats = {}, {}
with zipfile.ZipFile(taiwan_geonames) as archive:
    for line in archive.open('TW.txt'):
        row = line.decode('utf-8').split('\t')
        kind = row[7]
        if kind not in {'PPLC', 'PPLA', 'PPLA2', 'PPLA3', 'PPL', 'PPLX', 'ADM3'}:
            continue
        point = float(row[5]), float(row[4])
        aliases = set().union(*(place_aliases(name) for name in [row[1], *row[3].split(',')]))
        priority = {'PPLC': 0, 'PPLA2': 1, 'PPLA': 2, 'PPLA3': 3, 'PPL': 4, 'PPLX': 5, 'ADM3': 6}[kind]
        candidate = priority, -int(row[14]), point
        for alias in aliases:
            town_places.setdefault((row[11], alias), []).append(candidate)
        if priority <= 2:
            county_seats.setdefault(row[11], []).append((candidate, aliases))


def within(point, polygons):
    return any(inside(point, polygon) for polygon in polygons)


county_ids = {}
county_polygons = {}
county_geonames_codes = {}
for feature in read_json(counties_json)['features']:
    p = feature['properties']
    name = p['COUNTYNAME']
    id = p['COUNTYCODE'].lower()
    county_ids[name] = id
    # The two catalogues use different codes for New Taipei and swap the Hsinchu codes.
    code = {'NWT': 'TPQ', 'HSQ': 'HSZ', 'HSZ': 'HSQ'}.get(id[3:].upper(), id[3:].upper())
    county_geonames_codes[name] = code
    polygons = feature_polygons(feature)
    county_polygons[name] = polygons
    aliases = place_aliases(name)
    seats = sorted((not bool(aliases & names), *candidate)
                   for candidate, names in county_seats.get(code, []) if within(candidate[-1], polygons))
    point = seats[0][-1] if seats else interior_point(polygons)
    audit['TW county GeoNames seats' if seats else 'TW county boundary fallback'] += 1
    add(id, name, point, 0 if name == '臺北市' else 2, None, '台湾')


for feature in read_json(townships_json)['features']:
    p = feature['properties']
    county, name = p['COUNTYNAME'], p['TOWNNAME']
    polygons = feature_polygons(feature)
    aliases = place_aliases(name)
    candidates = sorted({candidate for alias in aliases for candidate in town_places.get((county_geonames_codes[county], alias), [])})
    match = next((candidate for candidate in candidates
                  if within(candidate[-1], polygons) and within(candidate[-1], county_polygons[county])), None)
    point = match[-1] if match else interior_point(polygons)
    if not within(point, county_polygons[county]):
        audit['TW township point outside separate county boundary'] += 1
    source = 'boundary fallback' if match is None else 'GeoNames administrative point' if match[0] == 6 else 'GeoNames settlement'
    audit['TW township ' + source] += 1
    add('tw' + p['TOWNCODE'], name, point, 3, county_ids[county], county)

ids = {row[0] for row in rows}
assert len(ids) == len(rows), 'Duplicate administrative identifier'
missing = {row[7] for row in rows if row[7] and row[7] not in ids}
assert not missing, f'Missing parents: {missing}'
rows.sort(key=lambda row: (row[4], row[0]))
converted = subprocess.check_output(['node', root / 'scripts/simplify-weather-names.mjs'],
                                    input=json.dumps(rows, ensure_ascii=False).encode())
(root / 'src/data/china-weather-cities.json').write_bytes(converted)
print(f'{len(rows)} administrative weather points; {sum(row[4] == 3 for row in rows)} district points')
print(dict(audit))
