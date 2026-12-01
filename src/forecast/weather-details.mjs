import { roundWeatherNumber } from '../utils/weather-precision.mjs'
import { forecastWithUnavailableDays } from '../services/open-meteo.mjs'
import { WEATHER_CACHE_TTL } from '../utils/weather-cache.mjs'

import { preservesOpenMeteoHorizon, weatherFallback, weatherFallbackConfigured, weatherCacheKey, weatherSessionReady, withWeatherFallback } from '../services/weather-fallback.mjs'
import { CURRENT_WEATHER_URL, requestCurrentWeather } from '../services/current-weather.mjs'

export const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality'

function request(url, data) {
  return new Promise((resolve, reject) => {
    uni.request({
      url, data, timeout: weatherFallbackConfigured ? 5000 : 15000,
      success({ statusCode, data: result }) {
        if (statusCode === 200 && result && !result.error) resolve(result)
        else reject(new Error('天气服务请求失败，请重试'))
      },
      fail(error) {
        reject(new Error(/domain|合法域名/i.test(error.errMsg || '')
          ? '请将 ' + url.split('/v1/')[0] + ' 加入 request 合法域名'
          : '连接失败，请检查网络后重试'))
      },
    })
  })
}

export async function requestWeatherDetails(latitude, longitude) {
  const [current] = await requestCurrentWeather([{ latitude, longitude }])
  if (!current.forecast.length) throw new Error('天气服务返回的数据不完整')
  return { current, days: forecastWithUnavailableDays(current, preservesOpenMeteoHorizon()) }
}

export async function requestAirQuality(latitude, longitude) {
  return withWeatherFallback(async () => {
    const { current } = await request(AIR_QUALITY_URL, { latitude, longitude, timezone: 'auto', current: 'us_aqi' })
    if (!Number.isFinite(current?.us_aqi)) throw new Error('该地点暂无空气质量数据')
    return current
  }, async () => {
    const [air] = await weatherFallback('air', [{ latitude, longitude }])
    if (!Number.isFinite(air?.aqi)) throw new Error('该地点暂无空气质量数据')
    return air
  })
}

const aqiBands = [
  [50, '优', '#08784f'],
  [100, '良', '#805f00'],
  [150, '轻度污染', '#a54a08'],
  [200, '中度污染', '#b42635'],
  [300, '重度污染', '#7c3182'],
  [Infinity, '严重污染', '#751b39'],
]

export function airQualityLevel(value) {
  if (!Number.isFinite(value) || value < 0) return null
  const score = roundWeatherNumber(value)
  const [, label, color] = aqiBands.find(([max]) => Math.round(score) <= max)
  return { score, label, color }
}

export function forecastTemperatureBounds(days) {
  const valid = days.filter(day => Number.isFinite(day.temperature_2m_min) &&
    Number.isFinite(day.temperature_2m_max) && day.temperature_2m_min <= day.temperature_2m_max)
  if (!valid.length) return null
  return {
    min: Math.min(...valid.map(day => day.temperature_2m_min)),
    max: Math.max(...valid.map(day => day.temperature_2m_max)),
  }
}

export function temperatureTrack(low, high, bounds) {
  if (!bounds || !Number.isFinite(low) || !Number.isFinite(high) || low > high) return null
  const span = bounds.max - bounds.min
  if (!span) return { left: 50, right: 50 }
  return {
    left: (low - bounds.min) / span * 100,
    right: (bounds.max - high) / span * 100,
  }
}

const DETAIL_CACHE_KEY = 'skytrip:weather-details:v1'

export async function cachedAirQuality(latitude, longitude, load = requestAirQuality, storage = uni, now = Date.now) {
  await weatherSessionReady()
  return cachedDetail(weatherCacheKey('air:' + latitude + ',' + longitude), () => load(latitude, longitude), storage, now)
}

const hourlyFields = [
  'weather_code', 'is_day', 'temperature_2m', 'relative_humidity_2m',
  'precipitation_probability', 'precipitation', 'wind_speed_10m',
]

export async function cachedHourlyWeather(latitude, longitude, date) {
  await weatherSessionReady()
  const key = weatherCacheKey('hourly:' + latitude + ',' + longitude + ':' + date)
  return cachedDetail(key, () => withWeatherFallback(async () => {
    const { hourly } = await request(CURRENT_WEATHER_URL, {
      latitude, longitude, timezone: 'auto', start_date: date, end_date: date,
      hourly: hourlyFields.join(','),
    })
    if (!Array.isArray(hourly?.time)) throw new Error('小时预报数据不完整')
    const hours = hourly.time.flatMap((time, index) => {
      if (typeof time !== 'string' || !time.startsWith(date + 'T')) return []
      return [{
        time,
        ...Object.fromEntries(hourlyFields.map(field => [
          field, Number.isFinite(hourly[field]?.[index]) ? hourly[field][index] : null,
        ])),
      }]
    })
    if (!hours.some(hour => Number.isFinite(hour.weather_code) || Number.isFinite(hour.temperature_2m))) {
      throw new Error('该日暂无小时预报')
    }
    return hours
  }, async () => {
    const [hours] = await weatherFallback('hourly', [{ latitude, longitude }], date)
    if (!hours?.length) throw new Error('该日暂无小时预报')
    return hours
  }), uni, Date.now)
}

async function cachedDetail(key, load, storage, now) {
  const read = () => {
    try { return storage.getStorageSync(DETAIL_CACHE_KEY) || {} } catch { return {} }
  }
  const cached = read()[key]
  if (cached?.data && cached.expiresAt > now()) return cached.data

  const data = await load()
  try {
    const time = now()
    const entries = Object.entries(read()).filter(([id, value]) =>
      id !== key && value?.expiresAt > time)
    entries.push([key, { data, expiresAt: time + WEATHER_CACHE_TTL }])
    storage.setStorageSync(DETAIL_CACHE_KEY, Object.fromEntries(entries.slice(-50)))
  } catch { /* Weather still works when local storage is unavailable. */ }
  return data
}

export function weatherBackground(code, isNight = false) {
  if ([0, 1].includes(code)) return isNight ? 'sky-night' : 'sky-clear'
  if (code === 2) return isNight ? 'sky-night-cloud' : 'sky-partly-cloudy'
  if (code === 3) return 'sky-overcast'
  if ([95, 96, 97, 99].includes(code)) return 'sky-storm'
  if ([71, 77, 85].includes(code)) return 'snow-glass sky-light-snow'
  if (code === 73) return 'snow-glass sky-snow'
  if ([75, 86].includes(code)) return 'snow-glass sky-heavy-snow'
  if ([56, 57, 66, 67].includes(code)) return 'rain-glass sky-freezing'
  if ([51, 53, 55].includes(code)) return 'rain-glass sky-drizzle'
  if ([61, 80].includes(code)) return 'rain-glass sky-light-rain'
  if ([63, 81].includes(code)) return 'rain-glass sky-rain'
  if (code === 65) return 'rain-glass sky-heavy-rain'
  if (code === 82) return 'rain-glass sky-violent-rain'
  if ([45, 48].includes(code)) return 'sky-fog'
  return ''
}
