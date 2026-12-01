# 天气预报接口


独立 Node.js HTTP 服务，使用 Open-Meteo [Weather Forecast API](https://open-meteo.com/en/docs)。需要 Node.js 20.18.1+（或更新的受支持版本）；执行 `npm install` 安装包含 Undici 在内的项目依赖。

## 启动

```sh
npm run dev:api
# 或
npm run start:api
```

默认监听 `127.0.0.1:3000`。通过环境变量调整地址、端口，例如 `HOST=0.0.0.0 PORT=3000 npm run start:api`。健康检查：`GET /health`。

天气请求通过 Undici 支持 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`（及其小写形式）。无需代理的服务器可不配置这些变量；当前本机若通过代理联网，服务会沿用环境配置。

## 请求

```http
GET /api/weather/forecast?latitude=31.2304&longitude=121.4737
```

```sh
curl 'http://127.0.0.1:3000/api/weather/forecast?latitude=31.2304&longitude=121.4737'
```

| 参数 | 说明 |
| --- | --- |
| `latitude` | 必填，WGS-84 十进制纬度，范围 -90～90 |
| `longitude` | 必填，WGS-84 十进制经度，范围 -180～180 |

仅接受一组经纬度；重复参数、空值、越界数值和其他查询参数返回 400。固定 `forecast_days=16`、`timezone=GMT`、`timeformat=iso8601`，不允许通过调用参数覆盖。

时间范围按 Open-Meteo 约定，为 **GMT+0 今天 00:00 起的 16 个自然日，包含今天**，不是从当前时刻开始连续 384 个未来小时。小时组含 384 个时间点，每日组含 16 个日期。所有时间，包括日出、日落，均按 GMT+0 解读。

## 成功响应

保留 Open-Meteo 字段名和列式数组：`hourly.time[i]` 对应每项小时指标的第 `i` 个值，`daily.time[i]` 同理。

顶层包含：

- `latitude` / `longitude` / `elevation`：上游选定天气网格点的经纬度和海拔，可能与输入坐标略有不同。
- `timezone: "GMT"`、`timezone_abbreviation: "GMT"`、`utc_offset_seconds: 0`、`forecast_days: 16`。
- `hourly` / `hourly_units`：小时数据及其单位。
- `daily` / `daily_units`：每日数据及其单位。
- `current` / `current_units`：当前天气及其单位，另保留上游 `time` 和 `interval`。
- `source`：`{"name":"Open-Meteo","url":"https://open-meteo.com/"}`。

### 小时与当前数据

- `hourly` 中每个变量是与 `hourly.time` 对齐的 384 项数组。`current` 中每个变量是对应 `current.time` 的单个值，并附有 `interval`（秒）。
- 两组涵盖地面天气与昼夜、2 米气温和湿度、露点、体感与湿球气温、气压、云量、降水概率和降水量、雪深、能见度、风速风向和阵风、大气稳定度、蒸散、辐射、土壤温度与湿度。
- 等压面变量以 `<指标>_<气压>hPa` 命名，例如 `temperature_500hPa`。覆盖温度、相对湿度、露点、云量、风速、风向和位势高度。

### 每日数据

- `daily` 中每个变量是与 `daily.time` 对齐的 16 项数组。
- 包括天气代码，温度、湿度、气压、降水概率、雪深、能见度、风速和阵风等统计，日出日落与月相，降水总量、降水时长、日照、辐射、紫外线和土壤统计。
- 具体字段由 [服务端字段清单](weather.mjs) 中的 `HOURLY_FIELDS`、`DAILY_FIELDS` 和 `CURRENT_FIELDS` 定义。上游模型和位置决定哪些字段有数据。[Open-Meteo 变量文档](https://open-meteo.com/en/docs)

单位以对应的 `*_units` 为准。上游缺测 `null` 原样保留，不填充为 0；极昼/极夜等情况下日出或日落时间可能为 `null`。天气代码保持数值，含义见 [Open-Meteo WMO code 表](https://open-meteo.com/en/docs#weathervariables)。ISO 字符串可能不带 `Z`，在前端解析时间时应显式按 UTC 解读，避免当作手机本地时间。

## 错误响应

```json
{
  "error": {
    "code": "INVALID_COORDINATES",
    "message": "latitude 必须在 -90 到 90 之间"
  }
}
```

| HTTP 状态 | 含义 |
| --- | --- |
| 400 | 参数缺失、无效、重复或不支持 |
| 404 | 路由不存在 |
| 405 | 非 GET 方法，响应含 `Allow: GET` |
| 502 | 上游网络错误、HTTP 错误、格式异常或预报长度不足 |
| 503 | 上游请求频率受限 |
| 504 | 上游超过 45 秒未完成响应 |

## 小程序调用

服务端部署后，用自己的 HTTPS 接口域名替换示例地址，并在微信后台配置 **request 合法域名**。手机上的 `127.0.0.1` 指向手机自身，不能用于访问电脑上的服务。

```js
uni.request({
  url: 'https://你的接口域名/api/weather/forecast',
  data: { latitude: 31.2304, longitude: 121.4737 },
  timeout: 50000,
  success({ statusCode, data }) {
    if (statusCode === 200) {
      console.log(data.current, data.daily, data.hourly)
    } else {
      console.error(data.error)
    }
  }
})
```

新版 Canvas 白板地图、城市点位和定位都使用 WGS-84，可直接传给天气接口，无需坐标转换。

## 验证

- `npm test`：参数、字段、时间范围、空值、上游异常、超时及真实本地 HTTP 路由测试；不会请求外部天气服务。
- `npm run test:weather:live`：可选在线检查，通过临时本地 HTTP 服务向 Open-Meteo 发起一次真实请求，需要联网和本地监听端口权限。

本实现使用公共 API 地址；上游使用范围、额度及数据署名要求以 [Open-Meteo 使用条款](https://open-meteo.com/en/terms)为准。

## 微信小程序的和风备用源

小程序启动时先请求 Open-Meteo。连接失败、超时或接口没有返回可用数据时，小程序调用同一套 Node 服务的 `GET /api/weather/fallback`。接口接受 `kind=weather|hourly|air|daily-air` 及经纬度，逐小时请求另传当地日期 `date=YYYY-MM-DD`。启动时用固定测试坐标并行检测 Open-Meteo 天气与空气质量。两项均在 2 秒内返回有效数据时，本次会话默认使用 Open-Meteo，否则默认使用已配置的和风。任一业务接口失败且另一组成功时，后续请求切到另一组。小程序处于前台且使用备份组时，每隔 1 分钟检查默认组的两项接口，两项恢复后切回。

1. 将 `server/qweather.example.env` 复制为 `server/qweather.local`，填入 `QWEATHER_API_HOST`（和风控制台分配的纯域名）。在和风控制台「项目管理」为当前项目添加 JWT 凭据并上传 Ed25519 PEM 公钥。填写 `QWEATHER_CREDENTIAL_ID`、`QWEATHER_DEVELOPER_ID` 和 `QWEATHER_PROJECT_ID`。Node 服务启动时会读取此文件，也支持通过部署环境注入配置。私钥默认从 `server/qweather-private.pem.local` 读取，也可用 `QWEATHER_PRIVATE_KEY_PATH` 指定部署环境中的绝对路径。私钥与本地配置不提交 Git。
2. 将该服务通过 HTTPS 对外提供，并把它的域名加入微信公众平台的 request 合法域名。上线时应在网关限制备用接口流量，避免消耗和风请求额度。
3. 在项目根目录的 `.env.local` 设置 `VITE_WEATHER_FALLBACK_BASE_URL=https://你的服务域名`，再运行 `npm run build:mp-weixin`。该地址只指定 HTTPS 服务地址，无需在手机端连接本地启动的服务。

### 微信云开发部署（可替代上述 HTTPS 服务）

可以使用已关联 SkyTrip AppID 的 PostgreSQL 云开发环境。云函数沿用手机端的 15 分钟本地缓存，无需配置 PostgreSQL 连接或创建表。

1. 运行 `npm run build:cloud-weather` 生成 `dist/cloudfunctions/weatherFallback`。
2. 在云开发控制台创建事件触发型 Node.js 云函数，名称 `weatherFallback`、入口 `index.main`，建议 Node.js 20、超时 40 秒。上传上述目录的内容。如果使用 ZIP 上传，将 `index.js` 放在 ZIP 根目录。函数只使用 Node 内置模块。
3. 在函数配置中设置 `QWEATHER_API_HOST`、`QWEATHER_CREDENTIAL_ID`、`QWEATHER_DEVELOPER_ID`、`QWEATHER_PROJECT_ID` 和 `QWEATHER_PRIVATE_KEY_B64`。前四项可沿用本地 `server/qweather.local`。第五项在本机把和风私钥 PEM 以 Base64 转成一行，直接粘贴到云函数环境变量中。macOS 可用 `base64 < server/qweather-private.pem.local | tr -d '\n' | pbcopy` 复制到剪贴板。Base64 私钥同样需要保密。
4. 在小程序的 `.env.local` 设置 `VITE_WEATHER_CLOUD_ENV` 为云开发环境 ID，再运行 `npm run build:mp-weixin`。开启云端调用权限并确认微信小程序已关联到该云环境。小程序直接访问的两个 Open-Meteo 域名仍需加入 request 合法域名。和风请求由云函数发出。

### 通过现有 CloudBase PG 环境的 HTTPS 网关调用

保留 `weatherFallback` 事件函数与已有的 JWT 环境变量。上传新版函数包更新代码，然后在 CloudBase 的 **HTTP 网关 → 路由管理 → 新建**，将 `/api/weather/fallback` 绑定到 `weatherFallback`，版本选择 `$LATEST` 以测试最新代码。此接口使用 GET。当前小程序调用该路由时无 CloudBase 登录令牌，请按需要仅放行这条路由的匿名 GET，并在公开上线前配置限流或用量控制。

在项目根目录的 `.env.local` 将 `VITE_WEATHER_GATEWAY_URL` 设为网关显示的完整 HTTPS 路由地址。设置后优先走 HTTPS；小程序调用网关时不走 `wx.cloud.callFunction`。将网关域名（不含路径）加入微信小程序的 request 合法域名，再重新编译。可以用 `?kind=weather&latitude=39.9&longitude=116.4` 测试，成功响应为包含 `data` 数组的 JSON 对象。

和风经纬度接口提供最多 10 天逐日、240 小时逐小时及 3 天逐日 AQI。地图和筛选共用一个时间轴，视野内使用和风预报时以 10 天为上限；详情页按当前地点的数据源展示。缺失的字段保留为空。逐日降水概率和风速使用白天、夜间可用值中的最大值，雪深及分开的降雪量无法等价填充。空气质量使用可取得的美国或中国六档 AQI，其他量纲不直接套用现有阈值。Open-Meteo 成功时继续使用原有数据和缓存。

详情页的天气服务来源文案已移除。使用和风默认许可对外发布时须按其[归因要求](https://dev.qweather.com/docs/terms/attribution/)展示来源。若产品要求隐藏来源，发布前请确认和风授予适用的许可例外。
