import { fetch as httpFetch, EnvHttpProxyAgent } from 'undici'

// 遵循服务端 HTTP(S)_PROXY / NO_PROXY 环境配置，不修改应用的全局 fetch。
const transport = new EnvHttpProxyAgent()
export const upstreamFetch = (url, options) => httpFetch(url, { ...options, dispatcher: transport })

const windHeights = [10, 80, 120, 180]
const soilDepths = [0, 6, 18, 54]
const soilLayers = ['0_to_1', '1_to_3', '3_to_9', '9_to_27', '27_to_81']
const radiationFields = [
  'shortwave_radiation', 'direct_radiation', 'diffuse_radiation',
  'direct_normal_irradiance', 'global_tilted_irradiance', 'terrestrial_radiation',
]
const pressureLevels = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100, 70, 50, 30]
const pressureFields = [
  'temperature', 'relative_humidity', 'dew_point', 'cloud_cover',
  'wind_speed', 'wind_direction', 'geopotential_height',
]

export const HOURLY_FIELDS = Object.freeze([
  'weather_code', 'is_day', 'temperature_2m', 'relative_humidity_2m', 'dew_point_2m',
  'apparent_temperature', 'wet_bulb_temperature_2m', 'pressure_msl', 'surface_pressure',
  'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
  'precipitation_probability', 'precipitation', 'rain', 'showers', 'snowfall', 'snow_depth',
  'snowfall_height', 'freezing_level_height', 'visibility', 'boundary_layer_height',
  ...windHeights.flatMap(height => [`wind_speed_${height}m`, `wind_direction_${height}m`]),
  'wind_gusts_10m', 'cape', 'lifted_index', 'convective_inhibition', 'vapour_pressure_deficit',
  'evapotranspiration', 'et0_fao_evapotranspiration', 'sunshine_duration', 'uv_index', 'uv_index_clear_sky',
  ...radiationFields.flatMap(field => [field, field + '_instant']),
  ...soilDepths.map(depth => `soil_temperature_${depth}cm`),
  ...soilLayers.map(layer => `soil_moisture_${layer}cm`),
  ...pressureLevels.flatMap(level => pressureFields.map(field => `${field}_${level}hPa`)),
])

const dailyStats = [
  'temperature_2m', 'apparent_temperature', 'wet_bulb_temperature_2m',
  'dew_point_2m', 'relative_humidity_2m', 'precipitation_probability',
  'cloud_cover', 'cape', 'pressure_msl', 'surface_pressure', 'visibility',
  'snow_depth', 'wind_speed_10m', 'wind_gusts_10m',
]

export const DAILY_FIELDS = Object.freeze([
  'weather_code',
  ...dailyStats.flatMap(field => ['min', 'mean', 'max'].map(stat => `${field}_${stat}`)),
  'sunrise', 'sunset', 'moonrise', 'moonset', 'moon_phase',
  'daylight_duration', 'sunshine_duration', 'precipitation_sum', 'rain_sum', 'showers_sum',
  'snowfall_sum', 'snowfall_water_equivalent_sum', 'precipitation_hours', 'wind_direction_10m_dominant',
  'shortwave_radiation_sum', 'et0_fao_evapotranspiration', 'growing_degree_days_base_0_limit_50',
  'leaf_wetness_probability_mean', 'updraft_max', 'vapour_pressure_deficit_max',
  'uv_index_max', 'uv_index_clear_sky_max',
  ...['0_to_100', '0_to_10', '0_to_7', '7_to_28', '28_to_100', '100_to_255']
    .map(layer => `soil_moisture_${layer}cm_mean`),
  ...['0_to_100', '0_to_7', '7_to_28', '28_to_100', '100_to_255'].flatMap(layer =>
    [`soil_moisture_index_${layer}cm_mean`, `soil_temperature_${layer}cm_mean`]),
])

export const CURRENT_FIELDS = HOURLY_FIELDS

export class WeatherError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function parseCoordinates(params) {
  for (const key of params.keys()) {
    if (!['latitude', 'longitude'].includes(key)) {
      throw new WeatherError(400, 'INVALID_PARAMETER', `不支持参数 ${key}，仅接受 latitude 和 longitude`)
    }
  }
  const result = {}
  for (const [key, min, max] of [['latitude', -90, 90], ['longitude', -180, 180]]) {
    const values = params.getAll(key)
    const raw = values[0]?.trim()
    // 拒绝空值、多坐标、重复参数、Infinity 和隐式十六进制转换。
    if (values.length !== 1 || !raw || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
      throw new WeatherError(400, 'INVALID_COORDINATES', `${key} 必须是单个有效数字`)
    }
    const value = Number(raw)
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new WeatherError(400, 'INVALID_COORDINATES', `${key} 必须在 ${min} 到 ${max} 之间`)
    }
    result[key] = value
  }
  return result
}

export function buildForecastUrl({ latitude, longitude }) {
  // 服务函数也可直接调用，使用相同的经纬度校验。
  const coordinates = parseCoordinates(new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) }))
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(coordinates.latitude),
    longitude: String(coordinates.longitude),
    hourly: HOURLY_FIELDS.join(','),
    daily: DAILY_FIELDS.join(','),
    current: CURRENT_FIELDS.join(','),
    forecast_days: '16',
    timezone: 'GMT',
    timeformat: 'iso8601',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    precipitation_unit: 'mm',
  }).toString()
  return url
}

function validateForecast(data) {
  const invalid = () => { throw new WeatherError(502, 'INVALID_UPSTREAM_RESPONSE', '天气服务返回的数据不完整或格式异常') }
  if (!data || data.error || data.utc_offset_seconds !== 0) invalid()
  for (const [group, fields, length] of [['hourly', HOURLY_FIELDS, 384], ['daily', DAILY_FIELDS, 16]]) {
    if (!Array.isArray(data[group]?.time) || data[group].time.length !== length) invalid()
    for (const field of fields) {
      if (!Array.isArray(data[group][field]) || data[group][field].length !== length || !Object.hasOwn(data[`${group}_units`] || {}, field)) invalid()
    }
  }
  if (typeof data.current?.time !== 'string') invalid()
  for (const field of CURRENT_FIELDS) {
    if (!Object.hasOwn(data.current, field) || !Object.hasOwn(data.current_units || {}, field)) invalid()
  }
}

export async function fetchForecast(coordinates, { fetchImpl = upstreamFetch, timeoutMs = 45000 } = {}) {
  const url = buildForecastUrl(coordinates)
  const body = new URLSearchParams(url.searchParams)
  url.search = ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      body,
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) {
      try { await response.body?.cancel() } catch { /* 仍按上游 HTTP 状态处理 */ }
      // 不把上游请求的错误页、内部信息原样暴露为本接口响应。
      if (response.status === 429) throw new WeatherError(503, 'WEATHER_RATE_LIMITED', '天气服务请求频率受限，请稍后重试')
      throw new WeatherError(502, 'WEATHER_UPSTREAM_ERROR', '天气服务暂时不可用，请稍后重试')
    }
    let data
    try { data = await response.json() } catch (error) {
      if (controller.signal.aborted) throw error
      throw new WeatherError(502, 'INVALID_UPSTREAM_RESPONSE', '天气服务返回的不是有效 JSON')
    }
    validateForecast(data)
    return {
      latitude: data.latitude,
      longitude: data.longitude,
      elevation: data.elevation,
      timezone: 'GMT',
      timezone_abbreviation: 'GMT',
      utc_offset_seconds: 0,
      forecast_days: 16,
      current_units: data.current_units,
      current: data.current,
      hourly_units: data.hourly_units,
      hourly: data.hourly,
      daily_units: data.daily_units,
      daily: data.daily,
      source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
    }
  } catch (error) {
    if (controller.signal.aborted) throw new WeatherError(504, 'WEATHER_TIMEOUT', '天气服务响应超时，请稍后重试')
    if (error instanceof WeatherError) throw error
    throw new WeatherError(502, 'WEATHER_NETWORK_ERROR', '无法连接天气服务，请稍后重试')
  } finally {
    clearTimeout(timer)
  }
}
