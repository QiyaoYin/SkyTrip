const cache = new Map()
const pending = new Map()
const keyOf = row => row.latitude + ',' + row.longitude

export async function dailyAirQuality(rows) {
  const missing = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (cache.get(key)?.expiresAt > Date.now() || pending.has(key)) continue
    missing.set(key, row)
  }
  if (missing.size) {
    const points = [...missing.values()]
    const batch = new Promise((resolve, reject) => {
      uni.request({
        url: 'https://air-quality-api.open-meteo.com/v1/air-quality',
        data: {
          latitude: points.map(row => row.latitude).join(','),
          longitude: points.map(row => row.longitude).join(','),
          current: 'us_aqi', hourly: 'us_aqi', timezone: 'auto', forecast_days: 7,
        },
        timeout: 15000,
        success({ statusCode, data }) {
          const results = Array.isArray(data) ? data : [data]
          if (statusCode !== 200 || results.length !== points.length ||
              results.some(result => !Array.isArray(result?.hourly?.time))) {
            reject(new Error('空气质量暂不可用'))
            return
          }
          resolve(results.map(({ current, hourly }) => {
            const days = {}
            hourly.time.forEach((time, i) => {
              const value = hourly.us_aqi?.[i]
              if (!Number.isFinite(value) || value < 0) return
              const date = time.slice(0, 10)
              days[date] = Math.max(value, days[date] ?? 0)
            })
            if (Number.isFinite(current?.us_aqi) && current.us_aqi >= 0) days[''] = current.us_aqi
            return days
          }))
        },
        fail() { reject(new Error('空气质量暂不可用')) },
      })
    })
    const keys = [...missing.keys()]
    keys.forEach((key, index) => {
      pending.set(key, batch.then(days => {
        cache.set(key, { days: days[index], expiresAt: Date.now() + 300000 })
        if (cache.size > 100) cache.delete(cache.keys().next().value)
        return days[index]
      }).finally(() => pending.delete(key)))
    })
  }
  const results = await Promise.all(rows.map(row => {
    const key = keyOf(row)
    return pending.get(key) ?? cache.get(key)?.days ?? {}
  }))
  return Object.fromEntries(rows.map((row, index) => [row.id, results[index]]))
}
