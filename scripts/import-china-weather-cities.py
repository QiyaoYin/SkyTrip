"""Build weather points from AreaCity CSVs, DataV infos.json and Taiwan GeoJSON."""
import csv
import json
import math
from collections import Counter
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
admin_csv, geo_csv, datav_json, counties_json, townships_json = map(Path, sys.argv[1:])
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


def gcj_to_wgs(lon, lat):
    def shift(lng, phi):
        x, y = lng - 105, phi - 35
        def sin(n):
            return math.sin(n * math.pi)
        wave = (20 * sin(6*x) + 20 * sin(2*x)) * 2/3
        dy = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x)) + wave
        dy += (20*sin(y) + 40*sin(y/3) + 160*sin(y/12) + 320*sin(y/30))*2/3
        dx = 300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x)) + wave
        dx += (20*sin(x) + 40*sin(x/3) + 150*sin(x/12) + 300*sin(x/30))*2/3
        rad = math.radians(phi)
        e = .006693421622965943
        m = 1 - e * math.sin(rad)**2
        return (dx * 180 / (6378245 / math.sqrt(m) * math.cos(rad) * math.pi),
                dy * 180 / (6378245 * (1-e) / m**1.5 * math.pi))

    lng, phi = lon, lat
    for _ in range(4):
        dx, dy = shift(lng, phi)
        lng, phi = lon - dx, lat - dy
    return lng, phi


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


county_ids = {}
county_polygons = {}
for feature in read_json(counties_json)['features']:
    p = feature['properties']
    name = p['COUNTYNAME']
    id = p['COUNTYCODE'].lower()
    county_ids[name] = id
    polygons = feature_polygons(feature)
    county_polygons[name] = polygons
    add(id, name, interior_point(polygons), 0 if name == '臺北市' else 2, None, '台湾')


for feature in read_json(townships_json)['features']:
    p = feature['properties']
    county, name = p['COUNTYNAME'], p['TOWNNAME']
    point = interior_point(feature_polygons(feature))
    if not any(inside(point, polygon) for polygon in county_polygons[county]):
        audit['TW township point outside separate county boundary'] += 1
    add('tw' + p['TOWNCODE'], name, point, 3, county_ids[county], county)

ids = {row[0] for row in rows}
assert len(ids) == len(rows), 'Duplicate administrative identifier'
missing = {row[7] for row in rows if row[7] and row[7] not in ids}
assert not missing, f'Missing parents: {missing}'
rows.sort(key=lambda row: (row[4], row[0]))
(root / 'src/data/china-weather-cities.json').write_text(
    json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n')
print(f'{len(rows)} administrative weather points; {sum(row[4] == 3 for row in rows)} district points')
print(dict(audit))
