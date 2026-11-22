# SkyTrip

uni-app 微信小程序使用微信原生地图。天气卡片显示地点、当前天气图标和当前 2 米气温。降水天气的图标下方显示接口返回的降水概率。

## 运行

执行 `npm install`，在 `src/manifest.json` 中配置小程序 AppID。运行 `npm run dev:mp-weixin` 后，在微信开发者工具中导入 `dist/dev/mp-weixin`。生产构建使用 `npm run build:mp-weixin`。

将 `https://api.open-meteo.com` 加入微信小程序的 request 合法域名。小程序直接通过 HTTPS 请求天气。定位需要微信位置权限。

## 天气

拖动或缩放结束后，小程序从当前视野选取最多 20 个天气点，批量请求 Open-Meteo 的 `current=weather_code,is_day,temperature_2m,precipitation_probability` 和 `daily=sunrise,sunset,weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max`。气温单位为摄氏度，日出日落按各地点的当地时间读取。天气结果按地点保存在小程序本地 5 分钟。有效缓存直接复用，过期后删除。

底部时间栏提供「当前」和从今天开始的 15 个自然日。逐日卡片按接口日期对齐，显示当天天气、最高温、最低温。降水天气额外显示当天最大小时降水概率。

国内点位包含区县、景区及港澳台。海外使用 Natural Earth 和 GeoNames 的城市、行政中心与城镇，优先保留低缩放级别的主要城市。[天气点位来源](src/data/README.md)

## 16 天预报接口

`GET /api/weather/forecast?latitude=31.2304&longitude=121.4737` 接收 WGS-84 经纬度。返回 GMT 时间的 `current`（当前天气）、`hourly`（384 个小时）、`daily`（16 天）、对应的 `current_units` / `hourly_units` / `daily_units`，以及网格坐标、海拔、时区和来源。三组数据包括气温、降水、风、云量等变量，也包含可用的高空等压面、土壤、辐射与逐日统计。上游缺测值保留为 `null`。[字段与使用说明](server/README.md)
