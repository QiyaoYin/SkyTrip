import { WEATHER_CACHE_TTL } from '../utils/weather-cache.mjs'

import { weatherFallback, weatherFallbackConfigured, weatherCacheKey, weatherSessionReady, withWeatherFallback } from './weather-fallback.mjs'
import { CURRENT_WEATHER_URL, currentWeatherQuery, parseCurrentWeather } from './open-meteo.mjs'
export { CURRENT_WEATHER_URL, currentWeatherQuery, parseCurrentWeather }

export function hasUsableWeather(row) {
  return Number.isFinite(row?.weather_code) || Number.isFinite(row?.temperature_2m) ||
    Boolean(row?.forecast?.some(day => Number.isFinite(day.weather_code) || Number.isFinite(day.temperature_2m_max)))
}

export function fetchOpenMeteoWeather(cities, timeout = weatherFallbackConfigured ? 5000 : 18000) {
  return new Promise((resolve, reject) => {
    uni.request({
      url: CURRENT_WEATHER_URL,
      data: currentWeatherQuery(cities),
      timeout,
      success({ statusCode, data }) {
        if (statusCode !== 200) {
          reject(new Error(statusCode === 429 ? '天气查询频率受限，请稍后重试' : `Open-Meteo 请求失败（${statusCode}）`))
          return
        }
        try {
          const rows = parseCurrentWeather(data, cities.length)
          if (!rows.some(hasUsableWeather)) {
            throw new Error('该区域暂无天气数据')
          }
          resolve(rows)
        } catch (error) { reject(error) }
      },
      fail(error) {
        reject(new Error(/domain|合法域名/i.test(error.errMsg || '')
          ? '请将 https://api.open-meteo.com 加入 request 合法域名'
          : '无法连接 Open-Meteo，请检查网络后重试'))
      },
    })
  })
}

function fetchCurrentWeather(cities) {
  return withWeatherFallback(() => fetchOpenMeteoWeather(cities), async () => {
    const rows = await weatherFallback('weather', cities)
    if (!rows.some(hasUsableWeather)) throw new Error('备用天气服务未返回可用天气数据')
    return rows.map(row => hasUsableWeather(row) ? { ...row, provider: 'qweather' } :
      { weather_code: null, forecast: [], expiresAt: Date.now() + 30000 })
  })
}

const WEATHER_CACHE_KEY = 'skytrip:weather:v3'
const pending = new Map()

function readWeatherCache() {
  try { return uni.getStorageSync(WEATHER_CACHE_KEY) || {} } catch { return {} }
}

export async function requestCurrentWeather(cities, { refresh = false } = {}) {
  await weatherSessionReady()
  const cache = refresh ? {} : readWeatherCache()
  const missing = new Map()
  const keys = cities.map(({ latitude, longitude }) => weatherCacheKey(latitude + ',' + longitude))
  const now = Date.now()
  for (const [index, key] of keys.entries()) {
    if (cache[key]?.expiresAt > now || pending.has(key)) continue
    missing.set(key, cities[index])
  }

  if (missing.size) {
    const batchKeys = [...missing.keys()]
    const batch = fetchCurrentWeather([...missing.values()]).then(data => {
      const time = Date.now()
      const expiresAt = time + WEATHER_CACHE_TTL
      const records = data.map(row => ({ ...row, expiresAt: row.expiresAt ?? expiresAt }))
      try {
        const entries = Object.entries(readWeatherCache())
          .filter(([key, value]) => !missing.has(key) && value?.expiresAt > time)
        records.forEach((record, index) => entries.push([batchKeys[index], record]))
        uni.setStorageSync(WEATHER_CACHE_KEY, Object.fromEntries(entries.slice(-100)))
      } catch { /* The current request can still display the response. */ }
      return records
    }).finally(() => batchKeys.forEach(key => pending.delete(key)))
    batchKeys.forEach((key, index) => pending.set(key, batch.then(records => records[index])))
  }

  return Promise.all(keys.map(key => cache[key]?.expiresAt > now ? cache[key] : pending.get(key)))
}
