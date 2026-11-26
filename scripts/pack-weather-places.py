"""Compress the base map catalogue and scenic weather catalogues for the main package."""
import base64
import json
from pathlib import Path
import zlib

data = Path(__file__).resolve().parents[1] / 'src/data'
rows = [json.loads((data / f'{name}.json').read_text(encoding='utf-8'))
        for name in ('weather-places', 'china-weather-scenic', 'overseas-weather-scenic')]
raw = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
packed = base64.b64encode(zlib.compress(raw, level=9)).decode('ascii')
(data / 'packed-weather-places.json').write_text(json.dumps(packed) + '\n', encoding='ascii')
