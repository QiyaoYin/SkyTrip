export const CURRENT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'

export function currentWeatherQuery(cities) {
  if (!cities.length || cities.length > 20) throw new Error('每批天气查询需包含 1–20 个城市')
  return {
    latitude: cities.map(city => city.latitude).join(','),
    longitude: cities.map(city => city.longitude).join(','),
    current: 'weather_code,is_day',
    daily: 'temperature_2m_min,temperature_2m_max,sunrise,sunset',
    forecast_days: 1,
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
    const sunrise = daily?.sunrise?.[0] ?? null
    const sunset = daily?.sunset?.[0] ?? null
    const date = current.time.slice(0, 10)
    // All three ISO timestamps use the location's local time.
    const hasSolarTimes = typeof sunrise === 'string' && typeof sunset === 'string' &&
      sunrise.startsWith(date + 'T') && sunset.startsWith(date + 'T') && sunrise < sunset
    return {
      weather_code: current.weather_code,
      time: current.time,
      temperature_2m_min: Number.isFinite(daily?.temperature_2m_min?.[0]) ? daily.temperature_2m_min[0] : null,
      temperature_2m_max: Number.isFinite(daily?.temperature_2m_max?.[0]) ? daily.temperature_2m_max[0] : null,
      sunrise,
      sunset,
      isNight: hasSolarTimes ? current.time < sunrise || current.time >= sunset : current.is_day === 0,
    }
  })
}
