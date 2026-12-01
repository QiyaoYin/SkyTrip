import { WEATHER_CACHE_TTL } from '../utils/weather-cache.mjs'
import { weatherFallback, weatherFallbackConfigured, weatherCacheKey, weatherSessionReady, withWeatherFallback } from './weather-fallback.mjs'

const CACHE_KEY = 'skytrip:daily-air-quality:v1'
const CACHE_LIMIT = 100
const cache = new Map()
const pending = new Map()
const keyOf = row => weatherCacheKey(row.latitude + ',' + row.longitude)

function readCache() {
  try { return uni.getStorageSync(CACHE_KEY) || {} } catch { return {} }
}

function storeDays(keys, days) {
  const now = Date.now()
  const entries = new Map(Object.entries(readCache()).filter(([, item]) => item?.expiresAt > now))
  keys.forEach((key, index) => {
    if (!Object.keys(days[index]).length) return
    const entry = { days: days[index], expiresAt: now + WEATHER_CACHE_TTL }
    cache.set(key, entry)
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
    entries.delete(key)
    entries.set(key, entry)
  })
  try {
    uni.setStorageSync(CACHE_KEY, Object.fromEntries([...entries].slice(-CACHE_LIMIT)))
  } catch { /* Keep the in-memory cache if storage is unavailable. */ }
  return days
}

export async function dailyAirQuality(rows) {
  await weatherSessionReady()
  const stored = readCache()
  const cached = key => [cache.get(key), stored[key]].find(entry => entry?.expiresAt > Date.now())
  const missing = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (cached(key) || pending.has(key)) continue
    missing.set(key, row)
  }
  if (missing.size) {
    const points = [...missing.values()]
    const batch = withWeatherFallback(() => new Promise((resolve, reject) => {
      uni.request({
        url: 'https://air-quality-api.open-meteo.com/v1/air-quality',
        data: {
          latitude: points.map(row => row.latitude).join(','),
          longitude: points.map(row => row.longitude).join(','),
          current: 'us_aqi', hourly: 'us_aqi', timezone: 'auto', forecast_days: 7,
        },
        timeout: weatherFallbackConfigured ? 5000 : 15000,
        success({ statusCode, data }) {
          const results = Array.isArray(data) ? data : [data]
          if (statusCode !== 200 || results.length !== points.length ||
              results.some(result => !Array.isArray(result?.hourly?.time))) {
            reject(new Error('空气质量暂不可用'))
            return
          }
          const air = results.map(({ current, hourly }) => {
            const days = {}
            hourly.time.forEach((time, i) => {
              const value = hourly.us_aqi?.[i]
              if (!Number.isFinite(value) || value < 0) return
              const date = time.slice(0, 10)
              days[date] = Math.max(value, days[date] ?? 0)
            })
            if (Number.isFinite(current?.us_aqi) && current.us_aqi >= 0) days[''] = current.us_aqi
            return days
          })
          if (air.some(days => Object.keys(days).length)) resolve(air)
          else reject(new Error('空气质量暂不可用'))
        },
        fail() { reject(new Error('空气质量暂不可用')) },
      })
    }), async () => {
      const rows = await weatherFallback('daily-air', points)
      if (!rows.some(row => row && Object.values(row).some(value => Number.isFinite(value) && value >= 0))) {
        throw new Error('和风未返回空气质量数据')
      }
      return rows.map(row => row ?? {})
    })
    const keys = [...missing.keys()]
    const storedBatch = batch.then(days => storeDays(keys, days))
    keys.forEach((key, index) => {
      pending.set(key, storedBatch.then(days => days[index]).finally(() => pending.delete(key)))
    })
  }
  const results = await Promise.all(rows.map(row => {
    const key = keyOf(row)
    return pending.get(key) ?? cached(key)?.days ?? {}
  }))
  return Object.fromEntries(rows.map((row, index) => [row.id, results[index]]))
}
