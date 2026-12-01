import assert from 'node:assert/strict'
import test from 'node:test'
import { requestCurrentWeather } from '../src/services/current-weather.mjs'
import { airQualityLevel, cachedAirQuality, cachedHourlyWeather, forecastTemperatureBounds, requestWeatherDetails, temperatureTrack } from '../src/forecast/weather-details.mjs'

test('air quality uses the six US AQI bands and handles unavailable data', () => {
  assert.equal(airQualityLevel(null), null)
  const labels = [0, 50, 51, 101, 151, 201, 301].map(value => airQualityLevel(value).label)
  assert.deepEqual(labels, ['优', '优', '良', '轻度污染', '中度污染', '重度污染', '严重污染'])
  assert.equal(new Set([0, 51, 101, 151, 201, 301].map(value => airQualityLevel(value).color)).size, 6)
})

test('daily temperatures share the bounds of the forecast', () => {
  const bounds = forecastTemperatureBounds([
    { temperature_2m_min: -10, temperature_2m_max: 0 },
    { temperature_2m_min: 0, temperature_2m_max: 10 },
    { temperature_2m_min: null, temperature_2m_max: 30 },
  ])
  assert.deepEqual(bounds, { min: -10, max: 10 })
  assert.deepEqual(temperatureTrack(-5, 5, bounds), { left: 25, right: 25 })
  assert.deepEqual(temperatureTrack(-10, 0, bounds), { left: 0, right: 50 })
  assert.deepEqual(temperatureTrack(0, 0, { min: 0, max: 0 }), { left: 50, right: 50 })
  assert.equal(temperatureTrack(null, 9, bounds), null)
})

test('AQI is refreshed after fifteen minutes', async () => {
  let time = 0
  let saved
  let calls = 0
  const storage = {
    getStorageSync: () => saved,
    setStorageSync: (_, value) => { saved = value },
  }
  const load = async () => ({ request: ++calls })
  const read = () => cachedAirQuality(40.82504, 140.71, load, storage, () => time)
  assert.deepEqual(await read(), { request: 1 })
  time = 899999
  assert.deepEqual(await read(), { request: 1 })
  time = 900000
  assert.deepEqual(await read(), { request: 2 })
})

test('map and details share weather fetches and expiry for a coordinate', async t => {
  const storage = new Map()
  let calls = 0
  t.mock.method(Date, 'now', () => time)
  let time = 0
  const originalUni = globalThis.uni
  t.after(() => { globalThis.uni = originalUni })
  globalThis.uni = {
    request({ success }) {
      calls++
      success({ statusCode: 200, data: {
        current: { weather_code: calls, time: '2026-11-23T12:00', relative_humidity_2m: 75 },
        daily: { time: ['2026-11-23'], precipitation_sum: [3] },
      } })
    },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
  }
  const city = { latitude: 40.82504, longitude: 140.71 }
  const map = () => requestCurrentWeather([city])
  const details = () => requestWeatherDetails(city.latitude, city.longitude)
  const [[row], detail] = await Promise.all([map(), details()])
  assert.equal(calls, 1)
  assert.equal(row.expiresAt, 900000)
  assert.equal(detail.current.relative_humidity_2m, 75)
  assert.equal(detail.days[0].precipitation_sum, 3)
  time = 899999
  assert.equal((await details()).current.weather_code, 1)
  time = 900000
  assert.equal((await details()).current.weather_code, 2)
  assert.equal((await map())[0].weather_code, 2)
  assert.equal(calls, 2)
})

test('hourly details use the selected local date and preserve zero and missing values', async t => {
  const storage = new Map()
  let calls = 0
  const originalUni = globalThis.uni
  t.after(() => { globalThis.uni = originalUni })
  globalThis.uni = {
    request({ data, success }) {
      calls++
      assert.equal(data.start_date, '2026-11-25')
      assert.equal(data.end_date, data.start_date)
      assert.equal(data.timezone, 'auto')
      success({ statusCode: 200, data: { hourly: {
        time: ['2026-11-24T23:00', '2026-11-25T00:00', '2026-11-25T01:00'],
        weather_code: [3, 61, 0], is_day: [0, 0, 0],
        temperature_2m: [3, 2, 0], precipitation_probability: [30, 100, 0],
        precipitation: [0.4, 1.5, 0], relative_humidity_2m: [90, 95, 85],
      } } })
    },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
  }
  const load = () => cachedHourlyWeather(40.82504, 140.71, '2026-11-25')
  const hours = await load()
  assert.equal(hours.length, 2)
  assert.equal(hours[0].weather_code, 61)
  assert.equal(hours[0].precipitation, 1.5)
  assert.equal(hours[1].temperature_2m, 0)
  assert.equal(hours[1].precipitation_probability, 0)
  assert.equal(hours[1].wind_speed_10m, null)
  assert.deepEqual(await load(), hours)
  assert.equal(calls, 1)
})

test('map AQI survives reloading the module and expires after fifteen minutes', async t => {
  const storage = new Map()
  let time = 0
  let requests = 0
  t.mock.method(Date, 'now', () => time)
  const previous = globalThis.uni
  t.after(() => { globalThis.uni = previous })
  globalThis.uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    request({ success }) {
      requests++
      success({ statusCode: 200, data: {
        current: { us_aqi: 30 },
        hourly: { time: ['2026-11-27T12:00'], us_aqi: [40] },
      } })
    },
  }
  const point = [{ id: 'city', latitude: 39.9, longitude: 116.4 }]
  const first = await import('../src/services/daily-air-quality.mjs')
  const expected = { city: { '': 30, '2026-11-27': 40 } }
  assert.deepEqual(await first.dailyAirQuality(point), expected)
  time = 899999
  const reopened = await import('../src/services/daily-air-quality.mjs?reopened')
  assert.deepEqual(await reopened.dailyAirQuality(point), expected)
  assert.equal(requests, 1)
  time = 900000
  assert.deepEqual(await reopened.dailyAirQuality(point), expected)
  assert.equal(requests, 2)
})

test('weather numbers keep up to two decimals without padding or changing non-numeric fields', async () => {
  const { roundWeatherData } = await import('../src/utils/weather-precision.mjs')
  const input = { current: [9.176, -1.005, 0.0001, 9, 9.1, 9.12], daily: { code: 71, time: '09:00', rain: null } }
  assert.deepEqual(roundWeatherData(input), {
    current: [9.18, -1.01, 0, 9, 9.1, 9.12],
    daily: { code: 71, time: '09:00', rain: null },
  })
})

test('startup selects the backup group when the two-endpoint check misses its deadline', async () => {
  const { createWeatherRouting } = await import('../src/services/weather-fallback.mjs')
  const weather = createWeatherRouting(true)
  await weather.startWeatherSession(() => new Promise(() => {}), 5)
  assert.equal(await weather.withWeatherFallback(async () => 'open', async () => 'qweather'), 'qweather')
})

test('a failed request changes the group and recovery requires a successful default-group check', async t => {
  const { createWeatherRouting } = await import('../src/services/weather-fallback.mjs')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const weather = createWeatherRouting(true)
  let checks = 0
  let recovered = 0
  await weather.startWeatherSession(async group => {
    assert.equal(group, 0)
    checks++
    if (checks === 2) throw new Error('空气质量尚未恢复')
  })
  weather.setWeatherForeground(true)
  weather.onWeatherRecovery(() => recovered++)
  const open = async () => 'open'
  const qweather = async () => 'qweather'
  assert.equal(await weather.withWeatherFallback(async () => { throw new Error('429') }, qweather), 'qweather')
  assert.equal(await weather.withWeatherFallback(open, qweather), 'qweather')
  t.mock.timers.tick(59999)
  assert.equal(checks, 1)
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(recovered, 0)
  t.mock.timers.tick(60000)
  await Promise.resolve()
  assert.equal(recovered, 1)
  assert.equal(await weather.withWeatherFallback(open, qweather), 'open')
  await assert.rejects(weather.withWeatherFallback(
    async () => { throw new Error('open 请求失败') },
    async () => { throw new Error('和风请求失败') },
  ), /open 请求失败；和风请求失败/)
  weather.setWeatherForeground(false)
})

test('manual test mode uses only the chosen provider and isolates its cache', async () => {
  const { createWeatherRouting } = await import('../src/services/weather-fallback.mjs')
  const route = createWeatherRouting(true, true)
  const open = async () => 'open'
  const cloud = async () => { throw new Error('cloud unavailable') }
  assert.equal(route.setWeatherMode('qweather'), 'qweather')
  assert.equal(route.weatherCacheKey('39.9,116.4'), 'qweather:39.9,116.4')
  await assert.rejects(route.withWeatherFallback(open, cloud), /cloud unavailable/)
  assert.equal(route.setWeatherMode('open-meteo'), 'open-meteo')
  assert.equal(await route.withWeatherFallback(open, cloud), 'open')
  assert.equal(route.setWeatherMode('auto'), 'auto')
  assert.equal(route.weatherCacheKey('39.9,116.4'), '39.9,116.4')
  assert.equal(await route.withWeatherFallback(open, cloud), 'open')
  assert.equal(createWeatherRouting(true).setWeatherMode('qweather'), 'auto')
})

test('a temporary QWeather fallback preserves the 15-day timeline with five unavailable dates', async () => {
  const { createWeatherRouting } = await import('../src/services/weather-fallback.mjs')
  const { forecastTimeline, forecastWithUnavailableDays } = await import('../src/services/open-meteo.mjs')
  const routing = createWeatherRouting(true)
  await routing.startWeatherSession(async () => {})
  const forecast = forecastTimeline('2026-11-28', 10).slice(1).map(({ date }) => ({ date }))
  const weather = { provider: 'qweather', forecast }
  assert.equal(forecastWithUnavailableDays(weather, routing.preservesOpenMeteoHorizon()).length, 10)
  await routing.withWeatherFallback(async () => { throw new Error('500') }, async () => weather)
  const days = forecastWithUnavailableDays(weather, routing.preservesOpenMeteoHorizon())
  assert.equal(days.length, 15)
  assert.deepEqual(days.slice(10), ['08', '09', '10', '11', '12'].map(day =>
    ({ date: '2026-12-' + day, unavailable: true })))
})
