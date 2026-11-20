# 国内天气点位

- 大陆行政名称与父子关系使用 [AreaCity 2025.251231.260403](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov/releases/tag/2025.251231.260403) 的区划表。以同版本的中心点与边界表为主，按行政代码和名称与 [阿里云 DataV 行政区划](https://geo.datav.aliyun.com/areas_v3/bound/infos.json) 核对。遇到区划代码重用而名称不一致时，采用新版名称与代码。共有 3,154 个大陆点位匹配到同代码同名称的 DataV 记录，其中 57 个中心相距超过 10 公里，生成时检查新版坐标落在对应区域内。中心落在新版边界外时，优先采用界内的 DataV 中心，否则选取一个区域内的代表点。
- 香港 18 区和澳门 8 个堂区及填海分区使用 DataV。按名称与原 GeoNames 点位核对了全部 26 个分区，其中 24 个中心相距 5 公里以内。香港南区和西贡区的中心差异较大，当前统一使用 DataV 中心。台湾的县市和乡镇市区名称采用国土测绘中心的开放边界，经图资目录转为 GeoJSON，天气点取区域内的代表坐标，并用单独发布的县市边界检查乡镇点位。图资依政府资料开放授权条款第 1 版释出。[县市边界](https://geo.maderaojen.me/datasets/tw-counties/releases/v1/2026-08-07.1/data.geojson) · [乡镇市区边界](https://geo.maderaojen.me/datasets/tw-townships/releases/v1/2026-07-04.1/data.geojson)
- 西沙区与南沙区使用永兴岛和永暑礁上的代表点。天气点位是地区代表坐标，可能与区政府门牌位置有距离。

国内点位字段依次为 ID、名称、WGS-84 纬度、经度、显示层级、人口排序字段、地区路径、父级 ID、原生地图坐标（纬度、经度）。GCJ-02 源坐标保留给地图标记，并换算为 WGS-84 用于天气查询。

重新生成国内数据时，解压 AreaCity 的两个 CSV 文件，并下载 DataV 索引和台湾县市、乡镇 GeoJSON。按以下顺序运行：

```sh
python3 scripts/import-china-weather-cities.py ok_data_level3.csv ok_geo.csv infos.json tw-counties.geojson tw-townships.geojson
python3 scripts/build-weather-places.py --domestic-only
```
