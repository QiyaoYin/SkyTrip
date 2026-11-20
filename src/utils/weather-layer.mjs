// 一次只执行一个批次；拖动时取消旧视野展示，队列只保留最新视野。
export function createWeatherLayer({ request, onChange, now = Date.now, ttl = 300000 }) {
  const cache = new Map()
  let revision = 0
  let lastKey = null
  let refreshAt = 0
  let queued
  let running
  let disposed = false

  const cached = city => {
    const value = cache.get(city.id)
    return value && now() < value.expiresAt ? value.data : undefined
  }

  function emit(job, loading, error) {
    if (disposed || job.version !== revision) return
    const rows = job.cities.map(city => ({ ...city, ...(cached(city) || { weather_code: null, pending: loading }) }))
    onChange({ rows, loading, error, count: rows.length })
  }

  async function drain() {
    while (queued && !disposed) {
      const job = queued
      queued = undefined
      if (job.version !== revision) continue
      const missing = job.cities.filter(city => !cached(city))
      emit(job, missing.length > 0)
      if (!missing.length) {
        refreshAt = Math.min(now() + ttl, ...job.cities.map(city => cache.get(city.id).expiresAt))
        continue
      }
      try {
        const data = await request(missing)
        if (disposed) return
        if (!Array.isArray(data) || data.length !== missing.length || data.some(row => !row || !Object.prototype.hasOwnProperty.call(row, 'weather_code'))) {
          throw new Error('天气服务返回的数据不完整')
        }
        missing.forEach((city, index) => cache.set(city.id, { data: data[index], expiresAt: now() + ttl }))
        if (job.version === revision) refreshAt = Math.min(...job.cities.map(city => cache.get(city.id)?.expiresAt || now()))
        emit(job, false)
      } catch (error) {
        if (job.version === revision) refreshAt = now() + 30000
        emit(job, false, error)
      }
    }
  }

  function start() {
    if (!running) running = Promise.resolve().then(drain).finally(() => {
      running = undefined
      if (queued && !disposed) start()
    })
    return running
  }

  function update(cities, { force = false } = {}) {
    if (disposed) return Promise.resolve()
    const key = cities.map(city => city.id).join(',')
    if (!force && key === lastKey && now() < refreshAt) return running || Promise.resolve()
    lastKey = key
    refreshAt = now() + ttl
    queued = { cities, version: ++revision }
    return start()
  }

  return {
    update,
    invalidate() { revision++; queued = undefined; lastKey = null },
    destroy() { disposed = true; revision++; queued = undefined; cache.clear() },
  }
}
