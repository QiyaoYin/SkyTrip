# SkyTrip · 世界天气地图

SkyTrip 是一个基于 **uni-app、Vue 3 和微信原生地图**的天气小程序。在地图上拖动或缩放，就能查看当前视野内城市、区县和景区的天气。可以按天气条件找地点，也可以点开任意天气卡片查看详细预报。

**开发协助** OpenAI Codex
**代码许可证** [MIT](LICENSE)

## 扫码体验

用微信扫一扫，打开 SkyTrip 的世界天气地图。

<img src="./docs/assets/skytrip-wechat-code.jpg" alt="SkyTrip 世界天气地图微信小程序码" width="240">

## 功能

- **地图天气**：支持当前位置、地点搜索、天气标注和地图底部的日期时间轴。
- **按天气找地点**：按日期范围、天气现象、气温、降水概率、风速和空气质量筛选当前地图视野内的点位。
- **天气详情**：查看实况、体感温度、空气质量、逐日预报和逐小时天气。支持从微信右上角菜单转发给好友或分享到朋友圈。
- **双天气源**：Open-Meteo 与和风天气可自动切换。常规预报为 15 天，和风为默认源时为 10 天。若从 Open-Meteo 临时切到和风，第 11～15 天保留日期并提示暂无数据。
- **本地缓存**：地图和详情页共享同一地点的天气缓存，天气和空气质量的缓存有效期为 15 分钟。

## 本地运行

准备 **Node.js 20.18.1 或更高版本**、npm、微信开发者工具，以及自己小程序的 **AppID**。

1. 克隆仓库并安装锁定的依赖。

   ```sh
   git clone https://github.com/QiyaoYin/SkyTrip.git
   cd SkyTrip
   npm ci
   ```

2. 在 [src/manifest.json](src/manifest.json) 中，将 `mp-weixin.appid` 改成自己的小程序 AppID。这个构建配置只需要 AppID。
3. 在微信公众平台给自己的小程序配置以下 **`request` 合法域名**。基础版直连 Open-Meteo，无需 API Key、服务端或数据库。

   ```text
   https://api.open-meteo.com
   https://air-quality-api.open-meteo.com
   ```

4. 运行 `npm run dev:mp-weixin`，在微信开发者工具导入 **`dist/dev/mp-weixin`**。也可运行 `npm run build:mp-weixin` 生成发布用的 **`dist/build/mp-weixin`**。导入时选包含 `app.json` 的目录。

真机预览和发布时，使用本小程序的 AppID 和合法域名配置。项目使用 `getLocation` 与 `chooseLocation`，发布前按微信后台要求配置定位相关接口权限和用户隐私保护指引。

## 可选部署和风天气备用源

启用和风后，小程序启动时用固定测试坐标并行检测 Open-Meteo 的天气与空气质量。两项都在 2 秒内返回有效数据时选 Open-Meteo，否则选和风。使用中首选源失败会尝试另一组，两组都失败时可以在页面重试。切到备份源后，小程序在前台每分钟检查默认源，两项接口都恢复后切回。

### 准备和风凭证

在和风天气开发者控制台创建项目和 **JWT 凭据**，生成 Ed25519 密钥对并上传公钥。私钥用来在服务端签发短效 JWT。 [和风 JWT 文档](https://dev.qweather.com/docs/configuration/authentication/)

```sh
openssl genpkey -algorithm ED25519 -out server/qweather-private.pem.local
chmod 600 server/qweather-private.pem.local
openssl pkey -in server/qweather-private.pem.local -pubout -out server/qweather-public.pem
```

将 [server/qweather.example.env](server/qweather.example.env) 复制为 `server/qweather.local`，填入自己的配置。云函数部署时，在云平台的环境变量中配置对应值。

| 变量 | 用途 |
| --- | --- |
| `QWEATHER_API_HOST` | 和风控制台分配的 API Host，只填域名 |
| `QWEATHER_CREDENTIAL_ID` | JWT 凭据 ID（`kid`） |
| `QWEATHER_DEVELOPER_ID` | 开发者 ID（`iss`） |
| `QWEATHER_PROJECT_ID` | 项目 ID（`sub`） |
| `QWEATHER_PRIVATE_KEY_PATH` | 可选的服务端 PEM 私钥路径，本地默认使用 `server/qweather-private.pem.local` |
| `QWEATHER_PRIVATE_KEY_B64` | 云端可用的一行 Base64 私钥，包含完整 PEM 内容，优先于私钥路径 |

### 方式一：CloudBase 云函数与 HTTPS 网关

1. 运行 `npm run build:cloud-weather`，将 `dist/cloudfunctions/weatherFallback` 的内容上传为事件函数 `weatherFallback`。使用 Node.js 20，入口是 `index.main`；若上传 ZIP，`index.js` 和 `package.json` 都应位于 ZIP 根目录。
2. 在云函数环境变量中配置和风 JWT 凭证。用 HTTP 网关将 `GET /api/weather/fallback` 路由关联到该函数。已有的 CloudBase PG 环境可以复用，天气功能无需 PostgreSQL 连接或建表。
3. 在项目根目录的 `.env.local` 填入自己网关的完整 URL，并把该 URL 的域名部分加入微信的 `request` 合法域名。

   ```dotenv
   VITE_WEATHER_GATEWAY_URL=https://weather.example.com/api/weather/fallback
   ```

4. 访问该 URL 并附加 `?kind=weather&latitude=39.9&longitude=116.4`，确认返回含 `data` 的 JSON 后，重新构建小程序。

当前小程序发出的网关请求不带 CloudBase 登录令牌。若开放匿名访问，请只放行该天气路由，并配置限流或用量告警，避免第三方消耗和风额度。也可在已开通并授权微信云开发的环境中使用 `VITE_WEATHER_CLOUD_ENV` 直接调用云函数。 [网关配置文档](https://docs.cloudbase.net/service/access-cloud-function)

### 方式二：自建 Node.js HTTPS 服务

1. 配置 `server/qweather.local` 或部署环境变量，运行 `npm run start:api`。服务默认监听 `127.0.0.1:3000`，可通过 `HOST` 和 `PORT` 调整。
2. 通过自己的 HTTPS 域名提供 `/api/weather/fallback`，将域名加入微信 `request` 合法域名，并在 `.env.local` 填写 `VITE_WEATHER_FALLBACK_BASE_URL=https://weather.example.com`。
3. 重新运行 `npm run build:mp-weixin`。如果同时设置多个备用入口，优先级为 HTTPS 网关、微信云函数、自建 HTTPS 服务。

服务端也提供独立的 16 天 Open-Meteo 预报接口 `GET /api/weather/forecast`，按 WGS-84 经纬度返回 GMT 时间的实况、逐小时和逐日数据。运行 `npm test` 可执行自动测试。 [服务端接口与部署细节](server/README.md)

## 数据来源与发布注意事项

- **Open-Meteo** 提供公开的天气预报和空气质量 API。当前使用的免费接口无需 Key，仅限非商业用途，并须按其要求归因。 [天气预报 API](https://open-meteo.com/en/docs) · [空气质量 API](https://open-meteo.com/en/docs/air-quality-api) · [使用条款](https://open-meteo.com/en/terms)
- **和风天气（QWeather）** 提供备用天气和空气质量 API，通过服务端 JWT 鉴权。默认许可要求标注来源，若要隐藏归因，需事先确认已获得适用的授权例外。当前详情页未展示天气服务归因。 [和风天气开发文档](https://dev.qweather.com/docs/) · [和风归因要求](https://dev.qweather.com/docs/terms/attribution/)
- **地图底图**来自微信原生地图。查询点位来自 Natural Earth、GeoNames、Atlas of China、UNESCO 等数据集，各自适用其来源条款。 [点位来源与更新方式](src/data/README.md)
- **凭证**留在服务端或云函数环境变量。`.env.local`、`server/qweather.local` 与默认私钥文件已被 Git 忽略。所有 `VITE_` 变量都应用于客户端构建，只填写公开的地址或环境 ID。发布时保持 `VITE_WEATHER_INTERFACE_TEST` 为 `0` 或留空，隐藏调试切换入口。

## 许可证

SkyTrip 自有代码以 MIT 许可证发布。地图底图、天气 API 及第三方点位数据适用各自的授权和归因条款。 [MIT 许可证全文](LICENSE)
