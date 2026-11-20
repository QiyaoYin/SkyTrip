import test from 'node:test'
import assert from 'node:assert/strict'
import { weatherCodeText, weatherIconPath } from '../src/utils/weather-code.mjs'
import { createWeatherLayer as createChinaWeatherLayer } from '../src/utils/weather-layer.mjs'
import { selectNativeWeatherCities, selectWorldWeatherCities } from '../src/utils/weather-places.mjs'
import { currentWeatherQuery, parseCurrentWeather } from '../src/services/current-weather.mjs'

const region = (west, south, east, north) => ({
  southwest: { longitude: west, latitude: south },
  northeast: { longitude: east, latitude: north },
})
const point = id => ({ id, name: `城市${id}`, latitude: 31, longitude: 121, mapLatitude: 31.002, mapLongitude: 121.004 })

test('WMO code zero remains clear weather, and missing values are never clear weather', () => {
  assert.equal(weatherCodeText(0), '晴')
  assert.equal(weatherCodeText(2), '多云')
  assert.equal(weatherCodeText(61), '小雨')
  assert.equal(weatherCodeText(95), '雷暴')
  assert.equal(weatherCodeText(97), '强雷暴')
  assert.equal(weatherCodeText(null), '暂无天气')
  assert.equal(weatherCodeText(999), '未知天气')
})

test('selects cities worldwide with unmodified WGS-84 weather coordinates', () => {
  for (const [latitude,longitude,name] of [[31.2,121.5,'上海'],[35.7,139.7,'东京'],[40.7,-74,'纽约'],[51.5,-0.1,'伦敦']]) {
    const cities=selectWorldWeatherCities({latitude,longitude,zoom:6},390,700)
    assert.ok(cities.length>0&&cities.length<=20)
    assert.ok(cities.some(city=>city.name.includes(name)),name)
    assert.ok(cities.every(city=>city.latitude===city.mapLatitude&&city.longitude===city.mapLongitude))
  }
})

test('native viewport shows Chinese district weather in place of its selected parent', () => {
  const beijing = region(116, 39.6, 117, 40.35)
  for (const scale of [6, 7, 8, 8.9]) {
    const overview = selectNativeWeatherCities(beijing, scale, 800, 800)
    assert.ok(overview.some(city => city.id === 'cn11'))
    assert.ok(overview.every(city => city.id !== 'cn110108'))
  }

  const detailed = selectNativeWeatherCities(beijing, 9, 800, 800)
  const haidian = detailed.find(city => city.id === 'cn110108')
  assert.equal(haidian?.name, '海淀区')
  assert.ok(haidian.latitude > 39.9 && haidian.latitude < 40)
  assert.notEqual(haidian.longitude, haidian.mapLongitude)
  assert.ok(detailed.every(city => city.id !== 'cn11'))
  assert.ok(detailed.some(city => city.name === '大厂回族自治县'))
})

test('the direct batch request sends WGS-84 coordinates and only current weather code', () => {
  const query = currentWeatherQuery([point(1), point(2)])
  assert.equal(query.latitude, '31,31')
  assert.equal(query.longitude, '121,121')
  assert.equal(query.current, 'weather_code')
  assert.equal(query.timezone, 'GMT')
  assert.equal(query.hourly, undefined)
  assert.throws(() => currentWeatherQuery([]))
  assert.throws(() => currentWeatherQuery(Array(21).fill(point(1))))
  assert.deepEqual(parseCurrentWeather({ current: { time: '2026-11-16T00:00', weather_code: 0 } }, 1), [{ time: '2026-11-16T00:00', weather_code: 0 }])
  assert.throws(() => parseCurrentWeather({ error: true }, 1))
  assert.throws(() => parseCurrentWeather([], 1))
})

test('weather code classes map to distinct icons and missing data never uses sunny', () => {
  for (const [code, icon] of [[0,'sunny'],[3,'cloudy'],[48,'fog'],[53,'drizzle'],[63,'rain'],[67,'sleet'],[73,'snow'],[95,'thunderstorm'],[99,'hail'],[null,'unknown'],[999,'unknown']]) {
    assert.equal(weatherIconPath(code), `/static/weather/${icon}.png`)
  }
  assert.equal(weatherIconPath(0, true), '/static/weather/loading.png')
})

test('caches per-city weather, reuses overlap, and refreshes after the TTL', async () => {
  let time = 0
  const batches = []
  const changes = []
  const layer = createChinaWeatherLayer({ now: () => time, ttl: 1000,
    request: async cities => { batches.push(cities.map(city => city.id)); return cities.map(() => ({ weather_code: 0 })) },
    onChange: data => changes.push(data),
  })
  await layer.update([point(1), point(2)])
  await layer.update([point(1), point(2)])
  layer.invalidate()
  await layer.update([point(2), point(3)])
  assert.deepEqual(batches, [[1, 2], [3]])
  assert.equal(changes.at(-1).rows[0].weather_code, 0)
  time += 1001
  await layer.update([point(2), point(3)])
  assert.deepEqual(batches.at(-1), [2, 3])
})

test('dragging cancels stale display and keeps only the latest queued view', async () => {
  const changes = []
  const batches = []
  let release
  const layer = createChinaWeatherLayer({
    request: cities => {
      batches.push(cities.map(city => city.id))
      if (batches.length === 1) return new Promise(resolve => { release = resolve })
      return Promise.resolve(cities.map(() => ({ weather_code: 2 })))
    },
    onChange: data => changes.push(data),
  })
  const pending = layer.update([point(1)])
  await Promise.resolve()
  layer.invalidate()
  layer.update([point(2)])
  layer.invalidate()
  layer.update([point(3)])
  release([{ weather_code: 0 }])
  await pending
  assert.deepEqual(batches, [[1], [3]])
  assert.deepEqual(changes.at(-1).rows.map(city => city.id), [3])
  assert.equal(changes.at(-1).rows[0].weather_code, 2)
})

test('an empty view clears the display without making another network request', async () => {
  let calls = 0
  let last
  const layer = createChinaWeatherLayer({
    request: async cities => { calls++; return cities.map(() => ({ weather_code: 0 })) },
    onChange: data => { last = data },
  })
  await layer.update([point(1)])
  layer.invalidate()
  await layer.update([])
  assert.equal(calls, 1)
  assert.equal(last.count, 0)
  assert.deepEqual(last.rows, [])
})

test('network errors can be retried and are not converted into fake weather', async () => {
  let fail = true
  let last
  const layer = createChinaWeatherLayer({
    request: async cities => { if (fail) throw new Error('网络错误'); return cities.map(() => ({ weather_code: 3 })) },
    onChange: data => { last = data },
  })
  await layer.update([point(1)])
  assert.ok(last.error)
  assert.equal(last.rows[0].weather_code, null)
  assert.equal(last.rows[0].pending, false)
  fail = false
  await layer.update([point(1)], { force: true })
  assert.equal(last.error, undefined)
  assert.equal(last.rows[0].weather_code, 3)
})
