export const CURRENT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'

export function currentWeatherQuery(cities) {
  if (!cities.length || cities.length > 20) throw new Error('每批天气查询需包含 1–20 个城市')
  return {
    latitude: cities.map(city => city.latitude).join(','),
    longitude: cities.map(city => city.longitude).join(','),
    current: 'weather_code',
    forecast_days: 1,
    timezone: 'GMT',
  }
}

export function parseCurrentWeather(data, length) {
  const locations = Array.isArray(data) ? data : [data]
  if (locations.length !== length || locations.some(location => !location?.current ||
    !Object.prototype.hasOwnProperty.call(location.current, 'weather_code') || typeof location.current.time !== 'string' ||
    (location.current.weather_code !== null && !Number.isInteger(location.current.weather_code)))) {
    throw new Error('天气服务返回的数据不完整')
  }
  return locations.map(location => ({ weather_code: location.current.weather_code, time: location.current.time }))
}

