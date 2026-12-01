import { fetchOpenMeteoWeather, hasUsableWeather } from './current-weather.mjs'
import { startWeatherSession, weatherFallback } from './weather-fallback.mjs'

const probePoint = { latitude: 39.9, longitude: 116.4 }

function probeOpenMeteoAir(timeout) {
  return new Promise((resolve, reject) => {
    uni.request({
      url: 'https://air-quality-api.open-meteo.com/v1/air-quality',
      data: { ...probePoint, current: 'us_aqi' },
      timeout,
      success({ statusCode, data }) {
        const value = data?.current?.us_aqi
        if (statusCode === 200 && Number.isFinite(value) && value >= 0) resolve()
        else reject(new Error('Open-Meteo 未返回空气质量数据'))
      },
      fail: reject,
    })
  })
}

async function probeWeatherGroup(group, timeout = 5000) {
  if (group === 0) {
    await Promise.all([fetchOpenMeteoWeather([probePoint], timeout), probeOpenMeteoAir(timeout)])
    return
  }
  const [[weather], [air]] = await Promise.all([
    weatherFallback('weather', [probePoint]),
    weatherFallback('air', [probePoint]),
  ])
  if (!hasUsableWeather(weather) || !Number.isFinite(air?.aqi) || air.aqi < 0) {
    throw new Error('和风未返回完整的天气和空气质量数据')
  }
}

export function initializeWeatherSession() {
  return startWeatherSession(probeWeatherGroup)
}
