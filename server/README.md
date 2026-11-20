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

### 小时数据

| 字段 | 内容 | 单位 |
| --- | --- | --- |
| `temperature_2m` | 2 米气温 | °C |
| `precipitation_probability` | 降水概率 | % |
| `wind_speed_10m` | 10 米风速 | km/h |
| `rain` | 雨量 | mm |
| `snowfall` | 降雪量 | cm |
| `weather_code` | 天气代码 | WMO code |

### 每日数据

| 字段 | 内容 | 单位 |
| --- | --- | --- |
| `weather_code` | 每日天气代码 | WMO code |
| `temperature_2m_max` | 2 米最高气温 | °C |
| `temperature_2m_min` | 2 米最低气温 | °C |
| `wind_speed_10m_max` | 10 米最大风速 | km/h |
| `sunrise` | 日出时间 | ISO 8601，GMT+0 |
| `sunset` | 日落时间 | ISO 8601，GMT+0 |

### 当前天气

| 字段 | 内容 | 单位 |
| --- | --- | --- |
| `is_day` | 白天或夜晚 | 1 = 白天，0 = 夜晚 |
| `temperature_2m` | 2 米气温 | °C |
| `wind_speed_10m` | 10 米风速 | km/h |
| `precipitation` | 总降水量 | mm |
| `rain` | 雨量 | mm |
| `snowfall` | 降雪量 | cm |
| `weather_code` | 天气代码 | WMO code |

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
| 504 | 上游超过 15 秒未完成响应 |

## 小程序调用

服务端部署后，用自己的 HTTPS 接口域名替换示例地址，并在微信后台配置 **request 合法域名**。手机上的 `127.0.0.1` 指向手机自身，不能用于访问电脑上的服务。

```js
uni.request({
  url: 'https://你的接口域名/api/weather/forecast',
  data: { latitude: 31.2304, longitude: 121.4737 },
  timeout: 20000,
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
