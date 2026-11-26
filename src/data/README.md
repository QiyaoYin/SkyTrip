# 天气查询点位

`weather-places.json` 只存放天气查询点。国内点位来自行政区划及边界数据，海外来自 [Natural Earth populated places](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/)（公共领域）。详见 [国内点位说明](CHINA-WEATHER.md)。

仅更新国内点位时，运行 `python3 scripts/build-weather-places.py --domestic-only`。需要同时更新海外点位时，传入 Natural Earth GeoJSON 文件路径。

生成目录时使用 OpenCC 将国内和海外天气标记的中文名称及地区路径统一转换为简体。

## 景区天气点位

`china-weather-scenic.json` 取自 [Atlas of China 开放数据](https://www.atlasofchina.com/data/)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。当前快照收录 6,309 个点位，其中 368 条标为 5A、4,808 条标为 4A，其余为部分精选景点及港澳台景点。这些是景区代表点，覆盖以来源可下载的名录为限。

景区从原生地图 9 级开始参与天气卡片选点，沿用区县级的视野和标注避让。点卡片可看 WGS-84 经纬度。原生标记所需的 GCJ-02 坐标单独保存。

更新时下载 Atlas of China 的 `sites.csv` 和 `places.csv`，再运行 `python3 scripts/import-china-weather-scenic.py sites.csv places.csv`。

## 海外天气补充点位

`overseas-weather-places.json` 使用 [GeoNames cities500](https://download.geonames.org/export/dump/)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）的 WGS-84 坐标。文件使用 Base64 封装的 zlib 数据，解压后按国家和行政地区分组。为控制小程序包体，按国家和行政区优先取样，并过滤已有城市点附近的重复点。源数据更新后运行 `python3 scripts/build-overseas-weather-places.py cities500.zip admin1CodesASCII.txt`。

GeoNames 补充点包含城镇及各级行政驻地。生成时可传入 `admin1CodesASCII.txt`，按所属行政区显示地点。新增城市有中文别名时优先使用简体中文，其余保留来源地名。

`overseas-weather-scenic.json` 提取自 [UNESCO DataHub 世界遗产名录](https://data.unesco.org/explore/dataset/whc001/)，使用名称、所属国家及代表坐标，记录在地图 9 级起参与选点。导入使用 `python3 scripts/import-overseas-weather-scenic.py heritage.json`，可在数据导出时选择 `id_no,name_zh,name_en,states_names,iso_codes,geo_point_2d` 字段以减少下载量。

更新 `weather-places.json`、国内景区或海外景区目录后，运行 `python3 scripts/pack-weather-places.py`，同步小程序读取的压缩目录。
