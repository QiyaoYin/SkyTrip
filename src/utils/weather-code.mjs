import { roundWeatherNumber } from './weather-precision.mjs'
// Open-Meteo WMO weather interpretation codes: https://open-meteo.com/en/docs
const descriptions = {
  0: '晴', 1: '晴间多云', 2: '多云', 3: '阴',
  45: '雾', 48: '雾凇',
  51: '微雨', 53: '微雨', 55: '微雨',
  56: '微雨', 57: '微雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '轻冻雨', 67: '强冻雨',
  71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '阵雨', 81: '阵雨', 82: '阵雨', 85: '阵雪', 86: '阵雪',
  95: '雷暴', 96: '雷暴伴小冰雹', 97: '强雷暴', 99: '雷暴伴大冰雹',
}

export function weatherCodeText(code) {
  if (code === null || code === undefined) return '暂无天气'
  if (!Number.isInteger(code)) return '未知天气'
  return descriptions[code] || '未知天气'
}

export function weatherIconPath(code, pending = false, isNight = false) {
  let icon = 'unknown'
  if (pending) icon = 'loading'
  else if (Number.isInteger(code)) {
    if (code === 0) icon = isNight ? 'clear-night' : 'sunny'
    else if ([1, 2].includes(code)) icon = isNight ? 'partly-cloudy-night' : 'partly-cloudy'
    else if (code === 3) icon = 'cloudy'
    else if ([45, 48].includes(code)) icon = 'fog'
    else if ([51, 53, 55].includes(code)) icon = 'drizzle'
    else if ([56, 57, 66, 67].includes(code)) icon = 'sleet'
    else if ([61, 80].includes(code)) icon = 'light-rain'
    else if ([63, 65, 81, 82].includes(code)) icon = 'rain'
    else if ([71, 73, 75, 77, 85, 86].includes(code)) icon = 'snow'
    else if ([95, 97].includes(code)) icon = 'thunderstorm'
    else if ([96, 99].includes(code)) icon = 'hail'
  }
  return `/static/weather/${icon}.png`
}

const precipitationCodes = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 97, 99])

export function formatPrecipitationProbability(code, probability) {
  return precipitationCodes.has(code) ? formatProbability(probability) : ''
}

function formatProbability(probability) {
  return Number.isFinite(probability) && probability >= 0 && probability <= 100
    ? roundWeatherNumber(probability) + '%'
    : ''
}
