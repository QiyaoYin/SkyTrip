import { fetchQWeather } from './server/qweather.mjs'
import { WeatherError } from './server/weather-validation.mjs'
import { roundWeatherData } from './src/utils/weather-precision.mjs'

function httpResponse(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(payload),
  }
}

export async function main(event = {}, queryWeather = fetchQWeather) {
  const isHttp = typeof event?.httpMethod === 'string'
  if (isHttp && event.httpMethod !== 'GET') {
    return httpResponse(405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请使用 GET 请求' } })
  }

  const input = isHttp ? event.queryStringParameters : event
  const params = new URLSearchParams()
  for (const key of ['kind', 'latitude', 'longitude', 'date']) {
    if (typeof input?.[key] === 'string') params.set(key, input[key])
  }
  try {
    const result = { data: roundWeatherData(await queryWeather(params)) }
    return isHttp ? httpResponse(200, result) : result
  } catch (error) {
    const known = error instanceof WeatherError
    const result = { error: known ? { code: error.code, message: error.message } :
      { code: 'FALLBACK_UNAVAILABLE', message: '备用天气数据暂不可用' } }
    return isHttp ? httpResponse(known ? error.status : 502, result) : result
  }
}
