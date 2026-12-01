import { roundWeatherData } from '../src/utils/weather-precision.mjs'
import { createServer } from 'node:http'
import { fetchQWeather } from './qweather.mjs'
import { fetchForecast, parseCoordinates, WeatherError } from './weather.mjs'

function json(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  response.end(JSON.stringify(body))
}

export function createWeatherServer({ forecast = fetchForecast, fallback = fetchQWeather } = {}) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost')
      if (!['/api/weather/forecast', '/api/weather/fallback', '/health'].includes(url.pathname)) {
        json(response, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } })
        return
      }
      if (request.method !== 'GET') {
        json(response, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请使用 GET 请求' } }, { Allow: 'GET' })
        return
      }
      if (url.pathname === '/health') {
        json(response, 200, { status: 'ok' })
        return
      }
      if (url.pathname === '/api/weather/fallback') {
        json(response, 200, roundWeatherData(await fallback(url.searchParams)))
        return
      }
      const coordinates = parseCoordinates(url.searchParams)
      const data = await forecast(coordinates)
      json(response, 200, roundWeatherData(data))
    } catch (error) {
      if (error instanceof WeatherError) {
        json(response, error.status, { error: { code: error.code, message: error.message } })
      } else {
        console.error('[SkyTrip weather]', error)
        json(response, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } })
      }
    }
  })
}
