import { CURRENT_WEATHER_URL, currentWeatherQuery, parseCurrentWeather } from './open-meteo.mjs'
export { CURRENT_WEATHER_URL, currentWeatherQuery, parseCurrentWeather }

export function requestCurrentWeather(cities) {
  return new Promise((resolve, reject) => {
    uni.request({
      url: CURRENT_WEATHER_URL,
      data: currentWeatherQuery(cities),
      timeout: 18000,
      success({ statusCode, data }) {
        if (statusCode !== 200) {
          reject(new Error(statusCode === 429 ? '天气查询频率受限，请稍后重试' : `Open-Meteo 请求失败（${statusCode}）`))
          return
        }
        try { resolve(parseCurrentWeather(data, cities.length)) } catch (error) { reject(error) }
      },
      fail(error) {
        reject(new Error(/domain|合法域名/i.test(error.errMsg || '')
          ? '请将 https://api.open-meteo.com 加入 request 合法域名'
          : '无法连接 Open-Meteo，请检查网络后重试'))
      },
    })
  })
}
