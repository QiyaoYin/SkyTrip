export function roundWeatherNumber(value) {
  if (!Number.isFinite(value) || Number.isInteger(value)) return value
  const [digits, exponent = '0'] = String(Math.abs(value)).split('e')
  const shifted = Number(digits + 'e' + (Number(exponent) + 2))
  const rounded = Math.round(shifted) / 100
  return rounded === 0 ? 0 : Math.sign(value) * rounded
}

export function roundWeatherData(data) {
  if (typeof data === 'number') return roundWeatherNumber(data)
  if (Array.isArray(data)) return data.map(roundWeatherData)
  if (data && typeof data === 'object') {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, roundWeatherData(value)]))
  }
  return data
}

export function formatTemperature(value, missing = '—') {
  if (!Number.isFinite(value)) return missing
  return Math.sign(value) * Math.round(Math.abs(value)) + '°'
}
