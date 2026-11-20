# 天气查询点位

`weather-places.json` 只存放天气查询点。国内点位来自行政区划及边界数据，海外来自 [Natural Earth populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/)（公共领域）。详见 [国内点位说明](CHINA-WEATHER.md)。

仅更新国内点位时，运行 `python3 scripts/build-weather-places.py --domestic-only`。需要同时更新海外点位时，传入 Natural Earth GeoJSON 文件路径。
