# SkyTrip

uni-app 微信小程序使用微信原生地图，默认显示浅色标准底图，可切换卫星图。天气卡片显示地点名称、天气图标和当日最低及最高温。

## 运行

执行 `npm install`，在 `src/manifest.json` 中配置小程序 AppID。运行 `npm run dev:mp-weixin` 后，在微信开发者工具中导入 `dist/dev/mp-weixin`。生产构建使用 `npm run build:mp-weixin`。

将 `https://api.open-meteo.com` 加入微信小程序的 request 合法域名。小程序直接通过 HTTPS 请求天气。定位需要微信位置权限。

## 天气

拖动或缩放结束后，小程序从当前视野选取最多 20 个天气点，批量请求 Open-Meteo 的 `current=weather_code,is_day` 和 `daily=temperature_2m_min,temperature_2m_max,sunrise,sunset`。日温度和日出日落按各地点的当地时间读取，晴天与晴间多云的太阳在夜间切换为月亮。天气结果在页面内存复用 5 分钟。

国内点位包含区县及港澳台，显示下级天气时会隐藏同一行政区的父级天气。海外使用主要城市和行政中心。独立的 16 天预报接口不参与地图天气请求。[天气点位来源](src/data/README.md) · [预报接口文档](server/README.md)
