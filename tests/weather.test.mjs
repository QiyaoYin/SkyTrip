import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createWeatherServer } from '../server/app.mjs'
import {
  parseCoordinates, buildForecastUrl, fetchForecast, WeatherError,
  HOURLY_FIELDS, DAILY_FIELDS, CURRENT_FIELDS,
} from '../server/weather.mjs'

function fixture() {
  const hourlyTime = Array.from({ length: 384 }, (_, i) => new Date(Date.UTC(2026, 0, 1, i)).toISOString().slice(0, 16))
  const dailyTime = Array.from({ length: 16 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
  const units = fields => Object.fromEntries(fields.map(field => [field, field === 'is_day' ? '' : 'test unit']))
  return {
    latitude: 31.25, longitude: 121.5, elevation: 10, utc_offset_seconds: 0, timezone: 'GMT',
    current_units: { time: 'iso8601', interval: 'seconds', ...units(CURRENT_FIELDS) },
    current: { time: '2026-01-01T00:00', interval: 900, ...Object.fromEntries(CURRENT_FIELDS.map(field => [field, 0])) },
    hourly_units: { time: 'iso8601', ...units(HOURLY_FIELDS) },
    hourly: { time: hourlyTime, ...Object.fromEntries(HOURLY_FIELDS.map(field => [field, Array(384).fill(null)])) },
    daily_units: { time: 'iso8601', ...units(DAILY_FIELDS) },
    daily: { time: dailyTime, ...Object.fromEntries(DAILY_FIELDS.map(field => [field, Array(16).fill(null)])) },
  }
}

test('validates a single pair of decimal coordinates including zeros and range boundaries', () => {
  assert.deepEqual(parseCoordinates(new URLSearchParams('latitude=0&longitude=0')), { latitude: 0, longitude: 0 })
  assert.deepEqual(parseCoordinates(new URLSearchParams('latitude=-90&longitude=180')), { latitude: -90, longitude: 180 })
  for (const query of [
    '', 'latitude=&longitude=1', 'latitude=91&longitude=1', 'latitude=1&longitude=-181',
    'latitude=NaN&longitude=1', 'latitude=Infinity&longitude=1', 'latitude=0x10&longitude=1',
    'latitude=1,2&longitude=1', 'latitude=1&latitude=2&longitude=1',
    'latitude=1&longitude=1&forecast_days=7', 'latitude=1&longitude=1&timezone=auto',
  ]) assert.throws(() => parseCoordinates(new URLSearchParams(query)), error => error.status === 400, query)
})

test('requests exactly the specified fields, sixteen days, GMT and explicit units', () => {
  const url = buildForecastUrl({ latitude: 31.23, longitude: 121.47 })
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast')
  assert.equal(url.searchParams.get('forecast_days'), '16')
  assert.equal(url.searchParams.get('timezone'), 'GMT')
  assert.deepEqual(url.searchParams.get('hourly').split(','), HOURLY_FIELDS)
  assert.deepEqual(url.searchParams.get('daily').split(','), DAILY_FIELDS)
  assert.deepEqual(url.searchParams.get('current').split(','), CURRENT_FIELDS)
  assert.ok(HOURLY_FIELDS.includes('temperature_500hPa'))
  assert.ok(DAILY_FIELDS.includes('temperature_2m_mean'))
  assert.ok(CURRENT_FIELDS.includes('precipitation_probability'))
  assert.equal(url.searchParams.get('wind_speed_unit'), 'kmh')
})

test('preserves upstream units, null forecast values, and nighttime zero values', async () => {
  const data = fixture()
  const result = await fetchForecast({ latitude: 0, longitude: 0 }, {
    fetchImpl: async (url, options) => {
      assert.equal(url.search, '')
      assert.equal(options.method, 'POST')
      assert.deepEqual(options.body.get('current').split(','), CURRENT_FIELDS)
      return { ok: true, json: async () => data }
    },
  })
  assert.equal(result.forecast_days, 16)
  assert.equal(result.utc_offset_seconds, 0)
  assert.equal(result.timezone, 'GMT')
  assert.equal(result.current.is_day, 0)
  assert.equal(result.current_units.is_day, '')
  assert.equal(result.hourly.time.length, 384)
  assert.equal(result.daily.time.length, 16)
  assert.equal(result.hourly.temperature_2m[0], null)
  assert.equal(result.daily.sunrise[0], null)
})

test('handles provider HTTP errors, rate limits, network failures and invalid JSON', async () => {
  const cases = [
    [async () => ({ ok: false, status: 500 }), 502, 'WEATHER_UPSTREAM_ERROR'],
    [async () => ({ ok: false, status: 429 }), 503, 'WEATHER_RATE_LIMITED'],
    [async () => { throw new TypeError('network failed') }, 502, 'WEATHER_NETWORK_ERROR'],
    [async () => ({ ok: true, json: async () => { throw new SyntaxError('bad JSON') } }), 502, 'INVALID_UPSTREAM_RESPONSE'],
  ]
  for (const [fetchImpl, status, code] of cases) {
    await assert.rejects(fetchForecast({ latitude: 0, longitude: 0 }, { fetchImpl }), error => error.status === status && error.code === code)
  }
})

test('rejects incomplete horizons, missing variables and non-GMT offsets', async () => {
  for (const corrupt of [
    data => { data.daily.time.pop() },
    data => { delete data.hourly.rain },
    data => { data.current = {} },
    data => { data.utc_offset_seconds = 28800 },
  ]) {
    const data = fixture()
    corrupt(data)
    await assert.rejects(fetchForecast({ latitude: 0, longitude: 0 }, {
      fetchImpl: async () => ({ ok: true, json: async () => data }),
    }), error => error.code === 'INVALID_UPSTREAM_RESPONSE')
  }
})

test('aborts a slow upstream request and returns a timeout error', async () => {
  await assert.rejects(fetchForecast({ latitude: 0, longitude: 0 }, {
    timeoutMs: 10,
    fetchImpl: (_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }),
  }), error => error.status === 504 && error.code === 'WEATHER_TIMEOUT')
})

test('HTTP endpoint validates input, returns forecasts and maps service errors', async t => {
  let calls = 0
  const server = createWeatherServer({ forecast: async coordinates => {
    calls++
    if (coordinates.latitude === 1) throw new WeatherError(504, 'WEATHER_TIMEOUT', '天气服务响应超时，请稍后重试')
    return { ...fixture(), forecast_days: 16 }
  } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve) }))
  const base = `http://127.0.0.1:${server.address().port}`
  const valid = await fetch(`${base}/api/weather/forecast?latitude=0&longitude=0`)
  assert.equal(valid.status, 200)
  assert.match(valid.headers.get('content-type'), /application\/json/)
  assert.equal((await valid.json()).hourly.time.length, 384)
  const invalid = await fetch(`${base}/api/weather/forecast?latitude=100&longitude=0`)
  assert.equal(invalid.status, 400)
  assert.equal(calls, 1)
  const timeout = await fetch(`${base}/api/weather/forecast?latitude=1&longitude=0`)
  assert.equal(timeout.status, 504)
  assert.equal((await timeout.json()).error.code, 'WEATHER_TIMEOUT')
  const post = await fetch(`${base}/api/weather/forecast`, { method: 'POST' })
  assert.equal(post.status, 405)
  assert.equal(post.headers.get('allow'), 'GET')
  assert.equal((await fetch(`${base}/missing`)).status, 404)
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: 'ok' })
})
