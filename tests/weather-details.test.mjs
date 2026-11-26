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

test('AQI is refreshed after five minutes', async () => {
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
  time = 299999
  assert.deepEqual(await read(), { request: 1 })
  time = 300000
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
  assert.equal(row.expiresAt, 300000)
  assert.equal(detail.current.relative_humidity_2m, 75)
  assert.equal(detail.days[0].precipitation_sum, 3)
  time = 299999
  assert.equal((await details()).current.weather_code, 1)
  time = 300000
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
