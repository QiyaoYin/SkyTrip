import { roundWeatherNumber } from '../utils/weather-precision.mjs'
const wmoGroups = {
  0: [100, 150], 2: [101, 102, 103, 151, 152, 153], 3: [104],
  45: [500, 501, 509, 510, 514, 515], 51: [309],
  61: [305, 350], 63: [306, 314, 399], 65: [307, 308, 310, 311, 312, 315, 316, 317, 318],
  66: [313, 404, 405, 406, 456], 71: [400], 73: [401, 408, 499],
  75: [402, 403, 409, 410], 80: [300], 82: [301, 351], 85: [407, 457],
  95: [302, 303], 96: [304],
}
const codeMap = new Map(Object.entries(wmoGroups).flatMap(([wmo, codes]) =>
  codes.map(code => [String(code), Number(wmo)])))
const number = value => Number.isFinite(value) ? value : null
const weatherCode = row => codeMap.get(String(row?.condition?.code)) ?? null
const localTime = value => typeof value === 'string' ? value.slice(0, 16) : null
const windSpeed = quantity => number(quantity?.value) === null ? null :
  quantity.value * (quantity.unit === 'm/s' ? 3.6 : 1)
const percentage = value => number(value) === null ? null : roundWeatherNumber(value * 100)
const max = values => values.some(Number.isFinite) ? Math.max(...values.filter(Number.isFinite)) : null
const sum = values => values.every(Number.isFinite) ? values.reduce((a, b) => a + b, 0) : null

function dayForecast(day) {
  const periods = [day.daytime, day.nighttime]
  const amounts = periods.map(period => number(period?.precipitation?.amount?.value))
  const rain = periods.map((period, i) => {
    const type = period?.precipitation?.type
    if (type === 'rain') return amounts[i]
    return ['snow', 'none'].includes(type) ? 0 : null
  })
  const codes = periods.map(weatherCode)
  return {
    date: localTime(day.forecastStartTime)?.slice(0, 10),
    weather_code: max(codes),
    temperature_2m_min: number(day.temperatureMin?.value),
    temperature_2m_max: number(day.temperatureMax?.value),
    precipitation_probability: max(periods.map(period => percentage(period?.precipitation?.probability))),
    precipitation_sum: sum(amounts),
    rain_sum: sum(rain),
    snowfall_sum: null,
    wind_speed_10m_max: max(periods.map(period => windSpeed(period?.wind?.speed))),
    wind_gusts_10m_max: max(periods.map(period => windSpeed(period?.windGustMax))),
    sunrise: localTime(day.astro?.sunrise),
    sunset: localTime(day.astro?.sunset),
    uv_index_max: number(day.uvIndexMax),
  }
}

function nightAt(time, day, code) {
  if (day?.sunrise && day?.sunset && day.sunrise < day.sunset) return time < day.sunrise || time >= day.sunset
  return [150, 151, 152, 153, 350, 351, 456, 457].includes(Number(code))
}

function samples(row, time, day) {
  return {
    time,
    weather_code: weatherCode(row),
    temperature_2m: number(row.temperature?.value),
    apparent_temperature: number(row.feelsLike?.value),
    relative_humidity_2m: percentage(row.humidity),
    wind_speed_10m: windSpeed(row.wind?.speed),
    precipitation: number(row.precipitation?.amount?.value),
    precipitation_probability: percentage(row.precipitation?.probability),
    is_day: nightAt(time, day, row.condition?.code) ? 0 : 1,
  }
}

function airIndex(row) {
  // These two indices use the same six numeric band boundaries.
  for (const code of ['us-epa', 'cn-mee']) {
    const value = row?.indexes?.find(index => index.code === code)?.aqi
    if (Number.isFinite(value) && value >= 0) return { aqi: value, aqi_standard: code }
  }
  return null
}

export async function loadQWeather(kind, { latitude, longitude }, date, get) {
  const coordinates = latitude.toFixed(2) + '/' + longitude.toFixed(2)
  const daily = () => get('/weather/v1/daily', coordinates, '?days=10&localTime=true')
  if (kind === 'air') {
    const current = await get('/airquality/v1/current', coordinates)
    return airIndex(current)
  }
  if (kind === 'daily-air') {
    const [current, forecast, weather] = await Promise.allSettled([
      get('/airquality/v1/current', coordinates),
      get('/airquality/v1/daily', coordinates),
      daily(),
    ])
    const result = {}
    const aqi = airIndex(current.value)
    if (aqi) result[''] = aqi.aqi
    const dates = new Map((weather.value?.days ?? []).map(day =>
      [Date.parse(day.forecastStartTime), localTime(day.forecastStartTime)?.slice(0, 10)]))
    for (const day of forecast.value?.days ?? []) {
      const dateKey = dates.get(Date.parse(day.forecastStartTime))
      const index = airIndex(day)
      if (dateKey && index) result[dateKey] = index.aqi
    }
    if (Object.keys(result).length) return result
    const failure = [current, forecast, weather].find(entry => entry.status === 'rejected')
    if (failure) throw failure.reason
    return null
  }
  if (kind === 'hourly') {
    const [hourly, weather] = await Promise.all([
      get('/weather/v1/hourly', coordinates, '?hours=240&localTime=true'),
      daily().catch(() => null),
    ])
    const day = weather?.days?.map(dayForecast).find(day => day.date === date)
    return (hourly.hours ?? []).filter(hour => localTime(hour.forecastTime)?.startsWith(date + 'T'))
      .map(hour => samples(hour, localTime(hour.forecastTime), day))
  }
  const [current, dailyResult] = await Promise.all([
    get('/weather/v1/current', coordinates, '?localTime=true'), daily(),
  ])
  const time = localTime(current.validTime)
  const forecast = (dailyResult.days ?? []).map(dayForecast).filter(day => day.date)
  if (!time || !forecast.length || !Number.isFinite(current.temperature?.value)) return null
  const day = forecast.find(day => day.date === time.slice(0, 10))
  const weather = samples(current, time, day)
  return { ...weather, sunrise: day?.sunrise ?? null, sunset: day?.sunset ?? null,
    isNight: weather.is_day === 0, forecast }
}
