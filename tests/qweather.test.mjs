import test, { after } from 'node:test'
import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { fetchQWeather } from '../server/qweather.mjs'
import { createQWeatherJWT } from '../server/qweather-jwt.mjs'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const directory = mkdtempSync(join(tmpdir(), 'skytrip-jwt-'))
const privatePath = join(directory, 'private.pem')
writeFileSync(privatePath, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 })
after(() => rmSync(directory, { recursive: true }))
const env = {
  QWEATHER_API_HOST: 'example.invalid',
  QWEATHER_CREDENTIAL_ID: 'TESTKID',
  QWEATHER_DEVELOPER_ID: 'QTESTISS',
  QWEATHER_PROJECT_ID: 'TESTSUB',
  QWEATHER_PRIVATE_KEY_PATH: privatePath,
}

function verifyJWT(token) {
  const [header, claims, signature] = token.split('.')
  const decode = part => JSON.parse(Buffer.from(part, 'base64url'))
  assert.deepEqual(decode(header), { alg: 'EdDSA', kid: 'TESTKID' })
  assert.ok(verify(null, Buffer.from(header + '.' + claims), publicKey, Buffer.from(signature, 'base64url')))
  return decode(claims)
}

test('JWT carries the credential, developer and project IDs and expires after 15 minutes', () => {
  const claims = verifyJWT(createQWeatherJWT(env, () => 100000))
  assert.deepEqual(claims, { iss: 'QTESTISS', sub: 'TESTSUB', iat: 70, exp: 970 })
})
const period = {
  condition: { code: '400' },
  precipitation: { amount: { value: 1 }, probability: 0.75, type: 'snow' },
  wind: { speed: { value: 5, unit: 'm/s' } },
}
const time = '2026-11-27T00:00+08:00'
const day = { forecastStartTime: time, daytime: period, nighttime: period, temperatureMin: { value: -3 } }
const air = { indexes: [{ code: 'qaqi', aqi: 1 }, { code: 'cn-mee', aqi: 80 }] }
const responses = {
  '/weather/v1/current': { ...period, validTime: time, temperature: { value: 0 }, humidity: 0.9 },
  '/weather/v1/daily': { days: [day] },
  '/weather/v1/hourly': { hours: [{ ...period, forecastTime: time }] },
  '/airquality/v1/current': air,
  '/airquality/v1/daily': { days: [{ ...air, forecastStartTime: '2026-11-26T16:00Z' }] },
}

const request = async (url, { headers }) => {
  const path = new URL(url).pathname
  assert.match(headers.Authorization, /^Bearer /)
  verifyJWT(headers.Authorization.slice(7))
  assert.equal(headers['X-QW-Api-Key'], undefined)
  assert.ok(path.endsWith('/39.90/116.40'))
  return { ok: true, json: async () => responses[path.replace('/39.90/116.40', '')] }
}
const load = kind => fetchQWeather(new URLSearchParams({
  kind, latitude: '39.9', longitude: '116.4', date: '2026-11-27',
}), { env, request })

test('backup weather normalizes codes, units, local dates and missing values', async () => {
  const [weather] = await load('weather')
  assert.equal(weather.weather_code, 71)
  assert.equal(weather.temperature_2m, 0)
  assert.equal(weather.relative_humidity_2m, 90)
  assert.equal(weather.wind_speed_10m, 18)
  assert.equal(weather.forecast[0].date, '2026-11-27')
  assert.equal(weather.forecast[0].precipitation_sum, 2)
  assert.equal(weather.forecast[0].snowfall_sum, null)
  const [[hour]] = await load('hourly')
  assert.equal(hour.time, '2026-11-27T00:00')
  assert.equal(hour.precipitation_probability, 75)
})

test('backup AQI keeps the regional standard and matches forecast dates in local time', async () => {
  assert.deepEqual(await load('air'), [{ aqi: 80, aqi_standard: 'cn-mee' }])
  assert.deepEqual(await load('daily-air'), [{ '': 80, '2026-11-27': 80 }])
})

test('invalid JWT credentials are reported clearly without retrying the remaining coordinates', async () => {
  let requests = 0
  const params = new URLSearchParams({
    kind: 'air', latitude: Array(6).fill('39.9').join(','), longitude: Array(6).fill('116.4').join(','),
  })
  await assert.rejects(fetchQWeather(params, {
    env,
    request: async () => {
      requests++
      return { ok: false, status: 401 }
    },
  }), { code: 'FALLBACK_AUTH', status: 502 })
  assert.equal(requests, 5)
})
