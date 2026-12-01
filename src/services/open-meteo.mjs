export const MAP_FORECAST_DAYS = 16
export const DEFAULT_DISPLAY_DAYS = MAP_FORECAST_DAYS - 1
const QWEATHER_DISPLAY_DAYS = 10

export function displayForecastDays(weather, preserveExtended = false) {
  if (preserveExtended) return DEFAULT_DISPLAY_DAYS
  // Existing cached backup responses predate the provider marker.
  return weather.provider === 'qweather' || (!weather.provider && weather.forecast?.length === QWEATHER_DISPLAY_DAYS)
    ? QWEATHER_DISPLAY_DAYS : DEFAULT_DISPLAY_DAYS
}
export const CURRENT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'

const dailyDetailFields = [
  'precipitation_sum', 'rain_sum', 'snowfall_sum', 'wind_speed_10m_max', 'wind_gusts_10m_max', 'uv_index_max',
]

export function currentWeatherQuery(cities) {
  if (!cities.length || cities.length > 20) throw new Error('每批天气查询需包含 1–20 个城市')
  return {
    latitude: cities.map(city => city.latitude).join(','),
    longitude: cities.map(city => city.longitude).join(','),
    current: 'weather_code,is_day,temperature_2m,precipitation_probability,relative_humidity_2m,wind_speed_10m,apparent_temperature',
    daily: ['sunrise,sunset,weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      ...dailyDetailFields].join(','),
    forecast_days: MAP_FORECAST_DAYS,
    timezone: 'auto',
  }
}

export function parseCurrentWeather(data, length) {
  const locations = Array.isArray(data) ? data : [data]
  if (locations.length !== length || locations.some(location => !location?.current ||
    !Object.prototype.hasOwnProperty.call(location.current, 'weather_code') || typeof location.current.time !== 'string' ||
    (location.current.weather_code !== null && !Number.isInteger(location.current.weather_code)))) {
    throw new Error('天气服务返回的数据不完整')
  }
  return locations.map(({ current, daily }) => {
    const date = current.time.slice(0, 10)
    const days = Array.isArray(daily?.time) ? daily.time.slice(0, MAP_FORECAST_DAYS) : []
    const todayIndex = days.indexOf(date)
    const sunrise = daily?.sunrise?.[todayIndex < 0 ? 0 : todayIndex] ?? null
    const sunset = daily?.sunset?.[todayIndex < 0 ? 0 : todayIndex] ?? null
    // All three ISO timestamps use the location's local time.
    const hasSolarTimes = typeof sunrise === 'string' && typeof sunset === 'string' &&
      sunrise.startsWith(date + 'T') && sunset.startsWith(date + 'T') && sunrise < sunset
    return {
      provider: 'open-meteo',
      weather_code: current.weather_code,
      precipitation_probability: current.precipitation_probability ?? null,
      time: current.time,
      temperature_2m: Number.isFinite(current.temperature_2m) ? current.temperature_2m : null,
      sunrise,
      sunset,
      relative_humidity_2m: current.relative_humidity_2m ?? null,
      wind_speed_10m: current.wind_speed_10m ?? null,
      apparent_temperature: current.apparent_temperature ?? null,
      forecast: days.map((day, index) => ({
        date: day,
        weather_code: daily.weather_code?.[index] ?? null,
        temperature_2m_max: daily.temperature_2m_max?.[index] ?? null,
        temperature_2m_min: daily.temperature_2m_min?.[index] ?? null,
        precipitation_probability: daily.precipitation_probability_max?.[index] ?? null,
        sunrise: daily.sunrise?.[index] ?? null,
        sunset: daily.sunset?.[index] ?? null,
        ...Object.fromEntries(dailyDetailFields.map(field => [field, daily[field]?.[index] ?? null])),
      })),
      isNight: hasSolarTimes ? current.time < sunrise || current.time >= sunset : current.is_day === 0,
    }
  })
}

const weekdays = ['日', '一', '二', '三', '四', '五', '六']

export function forecastTimeline(startDate, days = DEFAULT_DISPLAY_DAYS) {
  const firstDay = Date.parse(startDate + 'T00:00:00Z')
  return [{ label: '当前', date: '' }, ...Array.from({ length: days }, (_, index) => {
    const day = new Date(firstDay + index * 86400000)
    return { label: index === 0 ? '今天' : weekdays[day.getUTCDay()], date: day.toISOString().slice(0, 10) }
  })]
}


export function forecastWithUnavailableDays(weather, preserveExtended) {
  const days = weather.forecast.slice(0, displayForecastDays(weather))
  if (!preserveExtended || displayForecastDays(weather) !== QWEATHER_DISPLAY_DAYS || !days.length) return days
  return [...days, ...forecastTimeline(days[0].date).slice(QWEATHER_DISPLAY_DAYS + 1)
    .map(({ date }) => ({ date, unavailable: true }))]
}
