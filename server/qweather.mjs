import { createQWeatherJWT } from './qweather-jwt.mjs'
import { WeatherError, parseCoordinates } from './weather-validation.mjs'

import { loadQWeather } from '../src/services/qweather-data.mjs'

export async function fetchQWeather(params, { env = process.env, request = fetch } = {}) {
  const kind = params.get('kind')
  const date = params.get('date')
  const latitudes = params.get('latitude')?.split(',') ?? []
  const longitudes = params.get('longitude')?.split(',') ?? []
  if (!['weather', 'hourly', 'air', 'daily-air'].includes(kind) ||
      !latitudes.length || latitudes.length > 20 || latitudes.length !== longitudes.length ||
      (kind === 'hourly' && !/^\d{4}-\d{2}-\d{2}$/.test(date ?? ''))) {
    throw new WeatherError(400, 'INVALID_QUERY', '无效的天气查询参数')
  }
  const points = latitudes.map((latitude, i) => parseCoordinates(new URLSearchParams({ latitude, longitude: longitudes[i] })))
  const host = env.QWEATHER_API_HOST?.trim()
  if (!host || !/^[a-z0-9.-]+$/i.test(host)) {
    throw new WeatherError(503, 'FALLBACK_UNCONFIGURED', '备用天气服务缺少服务端配置')
  }

  let token
  try {
    token = createQWeatherJWT(env)
  } catch {
    throw new WeatherError(503, 'FALLBACK_UNCONFIGURED', '备用天气服务缺少 JWT 配置或有效私钥')
  }

  async function get(path, coordinates, query = '') {
    const url = 'https://' + host + path + '/' + coordinates + query
    const response = await request(url, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(6500),
    })
    if ([401, 403].includes(response.status)) {
      throw new WeatherError(502, 'FALLBACK_AUTH', '备用天气服务认证失败，请核对 API Host、JWT 凭据与公钥')
    }
    if (response.status === 429) {
      throw new WeatherError(503, 'FALLBACK_RATE_LIMIT', '备用天气请求受限，请稍后重试')
    }
    if (!response.ok) throw new Error('备用天气上游请求失败')
    return response.json()
  }


  const results = []
  for (let start = 0; start < points.length; start += 5) {
    const batch = await Promise.allSettled(points.slice(start, start + 5).map(point => loadQWeather(kind, point, date, get)))
    results.push(...batch)
    if (batch.every(entry => entry.reason?.code === 'FALLBACK_AUTH') &&
        results.every(entry => entry.status === 'rejected')) throw batch[0].reason
  }
  const data = results.map(entry => entry.value ?? null)
  if (data.every(value => value === null)) {
    const failure = results.find(entry => entry.reason instanceof WeatherError)
    if (failure) throw failure.reason
    throw new WeatherError(502, 'FALLBACK_UNAVAILABLE', '备用天气数据暂不可用')
  }
  return data
}
