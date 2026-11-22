// 在线检查直连批量查询；不启动 HTTP 服务、不访问 localhost。
import assert from 'node:assert/strict'
import { fetch, EnvHttpProxyAgent } from 'undici'
import { selectWorldWeatherCities } from '../src/utils/weather-places.mjs'
import { weatherIconPath, weatherCodeText } from '../src/utils/weather-code.mjs'
import { CURRENT_WEATHER_URL, currentWeatherQuery, parseCurrentWeather } from '../src/services/current-weather.mjs'

const agent = new EnvHttpProxyAgent()
try {
  const cities = selectWorldWeatherCities({latitude:31.2,longitude:121.5,zoom:6},390,700).slice(0,2)
  assert.ok(cities.length > 0)
  const url = new URL(CURRENT_WEATHER_URL)
  url.search = new URLSearchParams(currentWeatherQuery(cities)).toString()
  const response = await fetch(url, { dispatcher: agent, signal: AbortSignal.timeout(25000) })
  assert.equal(response.status, 200)
  const rows = parseCurrentWeather(await response.json(), cities.length)
  assert.ok(rows.every(row => row.forecast.length === 16))
  assert.ok(rows.every(row => row.forecast[0].date === row.time.slice(0, 10)))
  console.log(JSON.stringify({ status: response.status, labels: cities.map((city,index) => ({city:city.name,latitude:city.latitude,longitude:city.longitude,icon:weatherIconPath(rows[index].weather_code, false, rows[index].isNight),description:weatherCodeText(rows[index].weather_code)})), data: rows }, null, 2))
} catch (error) {
  console.error('Map weather direct check failed:', error.message, error.cause?.code || '', error.cause?.message || '')
  process.exitCode = 1
} finally {
  await agent.close()
}
