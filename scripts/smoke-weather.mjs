// 可选在线验证：启动临时服务，通过真实 HTTP 接口请求一次 Open-Meteo。
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createWeatherServer } from '../server/app.mjs'

const server = createWeatherServer()
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/weather/forecast?latitude=31.2304&longitude=121.4737`, {
    signal: AbortSignal.timeout(50000),
  })
  const data = await response.json()
  assert.equal(response.status, 200, JSON.stringify(data))
  assert.equal(data.utc_offset_seconds, 0)
  assert.equal(data.forecast_days, 16)
  assert.equal(data.daily.time.length, 16)
  assert.equal(data.hourly.time.length, 384)
  console.log(JSON.stringify({
    status: response.status,
    timezone: data.timezone,
    days: data.daily.time.length,
    hours: data.hourly.time.length,
    current_fields: Object.keys(data.current),
    hourly_fields: Object.keys(data.hourly),
    daily_fields: Object.keys(data.daily),
  }, null, 2))
} catch (error) {
  console.error('Weather live check failed:', error.message)
  process.exitCode = 1
} finally {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
