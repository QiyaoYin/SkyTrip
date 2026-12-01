export const weatherTypes = [
  { label: '晴天', icon: 0, codes: [0, 1] },
  { label: '多云', icon: 2, codes: [2] },
  { label: '阴', icon: 3, codes: [3] },
  { label: '有雨', icon: 63, codes: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82] },
  { label: '有雪', icon: 73, codes: [71, 73, 75, 77, 85, 86] },
  { label: '雷暴', icon: 95, codes: [95, 96, 97, 99] },
  { label: '雾天', icon: 45, codes: [45, 48] },
]
export const probabilityTicks = [0, 25, 50, 75, 100]
export const windTicks = [0, 10, 30, 50, 100, Infinity]
export const airTicks = ['优', '良', '轻度污染', '中度污染', '重度污染', '严重污染']
export const temperatureTicks = [-Infinity, ...Array.from({ length: 71 }, (_, i) => i - 30), Infinity]
const full = values => [0, values.length - 1]
const changed = (range, values) => range[0] !== 0 || range[1] !== values.length - 1

export function defaultWeatherFilters(dayCount) {
  return { dates: [0, dayCount - 1], mode: 'every', types: [],
    temperature: full(temperatureTicks), probability: full(probabilityTicks), wind: full(windTicks), air: full(airTicks) }
}

export const airFilterEnabled = filter => changed(filter.air, airTicks)

export function weatherFilterCount(filter, dayCount) {
  return Number(filter.dates[0] !== 0 || filter.dates[1] !== dayCount - 1) +
    Number(filter.mode !== 'every') + Number(filter.types.length > 0) + Number(changed(filter.temperature, temperatureTicks)) +
    Number(changed(filter.probability, probabilityTicks)) + Number(changed(filter.wind, windTicks)) +
    Number(airFilterEnabled(filter))
}

function within(value, range, ticks) {
  if (!Number.isFinite(value)) return false
  const low = ticks[range[0]], high = ticks[range[1]]
  if (high === -Infinity) return value < ticks[1]
  if (low === Infinity) return value > ticks[ticks.length - 2]
  return value >= low && value <= high
}

export function weatherMatchesFilter(forecast, dates, filter, airByDate = {}, current) {
  const codes = filter.types.flatMap(index => weatherTypes[index].codes)
  const temperature = changed(filter.temperature, temperatureTicks)
  const probability = changed(filter.probability, probabilityTicks)
  const wind = changed(filter.wind, windTicks)
  const air = airFilterEnabled(filter)
  if (!codes.length && !temperature && !probability && !wind && !air) return true
  const byDate = new Map((forecast ?? []).map(day => [day.date, day]))
  const airLevels = [50, 100, 150, 200, 300, Infinity]
  const matches = date => {
    const day = date ? byDate.get(date) : current
    const low = date ? day?.temperature_2m_min : day?.temperature_2m
    const high = date ? day?.temperature_2m_max : day?.temperature_2m
    const aqi = airByDate[date]
    const level = Number.isFinite(aqi) ? airLevels.findIndex(limit => Math.round(aqi) <= limit) : -1
    return (air && level >= filter.air[0] && level <= filter.air[1]) ||
      Boolean(day && (codes.includes(day.weather_code) ||
        (temperature && (within(low, filter.temperature, temperatureTicks) ||
          within(high, filter.temperature, temperatureTicks))) ||
        (probability && within(day.precipitation_probability, filter.probability, probabilityTicks)) ||
        (wind && within(date ? day.wind_speed_10m_max : day.wind_speed_10m, filter.wind, windTicks))))
  }
  return dates.length > 0 && (filter.mode === 'any' ? dates.some(matches) : dates.every(matches))
}

export function resizeWeatherFilter(filter, oldLast, newLast) {
  const [start, end] = filter.dates
  return {
    ...filter,
    dates: [Math.min(start, newLast), start === 0 && end === oldLast ? newLast : Math.min(end, newLast)],
  }
}
