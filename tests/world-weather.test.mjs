import test from 'node:test'
import assert from 'node:assert/strict'
import places from '../src/data/weather-places.json' with { type: 'json' }
import { formatPrecipitationProbability, weatherCodeText, weatherIconPath } from '../src/utils/weather-code.mjs'
import { createWeatherLayer as createChinaWeatherLayer } from '../src/utils/weather-layer.mjs'
import { nearbyWeatherCandidates, selectNativeWeatherCities, selectWorldWeatherCities, spaceWeatherMatches } from '../src/utils/weather-places.mjs'
import { displayForecastDays, forecastTimeline } from '../src/services/open-meteo.mjs'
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
  const dongcheng = detailed.find(city => city.id === 'cn110101')
  assert.equal(dongcheng?.name, '东城区')
  assert.ok(dongcheng.latitude > 39.9 && dongcheng.latitude < 40)
  assert.notEqual(dongcheng.longitude, dongcheng.mapLongitude)
  assert.ok(detailed.every(city => city.id !== 'cn11'))
  assert.ok(detailed.some(city => city.name === '大厂回族自治县'))
})

test('weather filtering can promote a district below its usual zoom without overlapping cards', () => {
  const viewport = region(116, 39.6, 117, 40.35)
  const bounds = [viewport, 800, 800]
  const regular = selectNativeWeatherCities(viewport, 6, 800, 800)
  const excluded = regular.map(place => place.id)
  const extras = nearbyWeatherCandidates(...bounds, excluded, 40)
  const district = extras.find(place => place.id === 'cn110108')
  assert.ok(district)
  assert.ok(extras.every(place => !excluded.includes(place.id)))
  assert.ok(extras.length <= 40)
  const samePosition = { ...district, id: 'another-match' }
  assert.deepEqual(spaceWeatherMatches([district, samePosition], ...bounds), [district])
})

test('native city view includes distant districts and county-level cities', () => {
  const beijing = selectNativeWeatherCities(region(116, 39.6, 117.3, 40.65), 8, 800, 1000)
  assert.ok(beijing.some(city => city.name === '北京市'))
  assert.ok(beijing.some(city => city.name === '密云区'))
  assert.ok(!beijing.some(city => city.name === '海淀区'))

  const suzhou = selectNativeWeatherCities(region(120.57, 31.29, 121, 31.4), 8, 800, 800)
  assert.ok(suzhou.some(city => city.name === '苏州市'))
  assert.ok(suzhou.some(city => city.name === '昆山市'))
})

test('Taiwan weather names are simplified and Taipei and New Taipei use different city seats', () => {
  const byId = new Map(places.map(row => [row[0], row]))
  const taipei = byId.get('tw-tpe')
  const newTaipei = byId.get('tw-nwt')
  const banqiao = byId.get('tw65000010')
  assert.equal(taipei[1], '台北市')
  assert.equal(newTaipei[1], '新北市')
  assert.equal(banqiao[1], '板桥区')
  assert.equal(banqiao[7], newTaipei[0])
  assert.notDeepEqual(taipei.slice(2, 4), newTaipei.slice(2, 4))
  assert.ok(Math.abs(newTaipei[3] - 121.47) < 0.02)
})

test('Taiwan native weather draws major cities before counties and townships', () => {
  const island = region(119.9, 21.8, 122.1, 25.4)
  const taiwanAt = scale => selectNativeWeatherCities(island, scale, 390, 750)
    .filter(city => city.id.startsWith('tw'))
  assert.deepEqual(taiwanAt(5).map(city => city.id), ['tw-tpe'])
  assert.ok(taiwanAt(7).some(city => city.id === 'tw-khh'))
  assert.ok(taiwanAt(8).some(city => city.id === 'tw-khh'))
  assert.ok(taiwanAt(8).some(city => city.id === 'tw-hua'))
  assert.ok(taiwanAt(8.9).every(city => city.id.startsWith('tw-')))
  assert.ok(taiwanAt(9).some(city => city.id.startsWith('tw100')))
})

test('native overview below scale 5 only selects major cities, including where distant districts qualify later', () => {
  const viewport = region(116, 39.6, 117.3, 40.65)
  const overview = selectNativeWeatherCities(viewport, 4.9, 800, 1000)
  assert.deepEqual(overview.map(city => city.name), ['北京市'])
  const cityView = selectNativeWeatherCities(viewport, 5, 800, 1000)
  assert.ok(cityView.some(city => city.name === '密云区'))
})

test('scenic weather appears at the native county scale and queries WGS-84', () => {
  const mountain = region(118.13, 30.08, 118.23, 30.18)
  assert.ok(!selectNativeWeatherCities(mountain, 8.9, 390, 750)
    .some(city => city.id.startsWith('scenic-')))
  const huangshan = selectNativeWeatherCities(mountain, 9, 390, 750)
    .find(city => city.id === 'scenic-huangshan')
  assert.equal(huangshan?.name, '黄山')
  assert.equal(huangshan.longitude, 118.1667)
  assert.notEqual(huangshan.mapLongitude, huangshan.longitude)
})

test('overseas heritage points appear at district scale with location context', () => {
  const viewport = region(-110.89, 44.4, -110.77, 44.52)
  assert.ok(!selectNativeWeatherCities(viewport, 8, 390, 750).some(row => row.heritageId === '28'))
  const site = selectNativeWeatherCities(viewport, 9, 390, 750).find(row => row.heritageId === '28')
  assert.equal(site?.name, '黄石国家公园')
  assert.equal(site.context, 'United States of America')
  assert.equal(site.longitude, site.mapLongitude)
})

test('the direct batch request returns current weather code and 2 m temperature', () => {
  const query = currentWeatherQuery([point(1), point(2)])
  assert.equal(query.latitude, '31,31')
  assert.equal(query.longitude, '121,121')
  assert.equal(query.current, 'weather_code,is_day,temperature_2m,precipitation_probability,relative_humidity_2m,wind_speed_10m,apparent_temperature')
  assert.equal(query.timezone, 'auto')
  assert.equal(query.daily, 'sunrise,sunset,weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,rain_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max')
  assert.equal(query.forecast_days, 16)
  assert.equal(query.hourly, undefined)
  assert.throws(() => currentWeatherQuery([]))
  assert.throws(() => currentWeatherQuery(Array(21).fill(point(1))))
  assert.deepEqual(parseCurrentWeather({
    current: { time: '2026-11-16T00:00', weather_code: 0, temperature_2m: 0 },
  }, 1), [{ provider: 'open-meteo', time: '2026-11-16T00:00', weather_code: 0, temperature_2m: 0, precipitation_probability: null, sunrise: null, sunset: null, relative_humidity_2m: null, wind_speed_10m: null, apparent_temperature: null, forecast: [], isNight: false }])
  assert.equal(parseCurrentWeather({ current: { time: '2026-11-16T00:00', weather_code: 3 } }, 1)[0].temperature_2m, null)
  assert.throws(() => parseCurrentWeather({ error: true }, 1))
  assert.throws(() => parseCurrentWeather([], 1))
})

test('sunrise and sunset switch weather icons using local time and fall back to is_day', () => {
  const daily = { sunrise: ['2026-11-16T06:30'], sunset: ['2026-11-16T17:15'] }
  const read = (time, is_day, solarTimes) => parseCurrentWeather({
    current: { time: '2026-11-16T' + time, weather_code: 0, is_day },
    daily: solarTimes,
  }, 1)[0]
  assert.equal(read('06:29', 1, daily).isNight, true)
  assert.equal(read('06:30', 0, daily).isNight, false)
  assert.equal(read('17:15', 1, daily).isNight, true)
  assert.equal(read('12:00', 0, { sunrise: [null], sunset: [null] }).isNight, true)
  assert.equal(weatherIconPath(0, false, true), '/static/weather/clear-night.png')
  assert.equal(weatherIconPath(2, false, true), '/static/weather/partly-cloudy-night.png')
  assert.equal(weatherIconPath(3, false, true), '/static/weather/cloudy.png')
})

test('weather code classes map to distinct icons and missing data never uses sunny', () => {
  for (const [code, icon] of [[0,'sunny'],[3,'cloudy'],[48,'fog'],[53,'drizzle'],[61,'light-rain'],[80,'light-rain'],[63,'rain'],[67,'sleet'],[73,'snow'],[95,'thunderstorm'],[99,'hail'],[null,'unknown'],[999,'unknown']]) {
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

test('Wulingyuan appears before its sub-sites at overview scale', () => {
  const viewport = region(110.4, 29.28, 110.65, 29.4)
  const overview = selectNativeWeatherCities(viewport, 9, 1000, 750)
  assert.equal(overview[0]?.id, 'scenic-wulingyuan')
  assert.ok(!overview.some(city => city.id === 'scenic-wulingyuan-baofeng-lake'))
  assert.ok(selectNativeWeatherCities(viewport, 12, 1000, 750)
    .some(city => city.id === 'scenic-wulingyuan-baofeng-lake'))
})

test('a search destination has first priority and keeps non-overlapping nearby weather', () => {
  const viewport = region(110.4, 29.28, 110.65, 29.4)
  const destination = {
    id: 'destination-test', name: 'Search result', latitude: 29.33, longitude: 110.49,
    mapLatitude: 29.333, mapLongitude: 110.505,
  }
  const selected = selectNativeWeatherCities(viewport, 11, 1000, 750, destination)
  assert.equal(selected[0], destination)
  assert.ok(selected.length > 1 && selected.length <= 20)
  assert.ok(!selected.some(city => city.id === 'scenic-wulingyuan'))
  assert.ok(!selectNativeWeatherCities(region(111, 29, 112, 30), 11, 1000, 750, destination)
    .includes(destination))
})

test('precipitation cards format upstream probability and preserve zero percent', () => {
  const [rain, snow] = parseCurrentWeather([
    { current: { time: '2026-11-16T00:00', weather_code: 61, precipitation_probability: 0 } },
    { current: { time: '2026-11-16T00:00', weather_code: 73, precipitation_probability: 87 } },
  ], 2)
  assert.equal(formatPrecipitationProbability(rain.weather_code, rain.precipitation_probability), '0%')
  assert.equal(formatPrecipitationProbability(snow.weather_code, snow.precipitation_probability), '87%')
  assert.equal(formatPrecipitationProbability(0, 87), '')
  assert.equal(formatPrecipitationProbability(73, null), '')
})

test('local weather cache survives reopening and removes expired cities independently', async () => {
  let time = 0
  let stored = []
  const batches = []
  const storage = {
    read: () => structuredClone(stored),
    write: entries => { stored = structuredClone(entries) },
  }
  const open = () => createChinaWeatherLayer({
    now: () => time, storage,
    request: async cities => {
      batches.push(cities.map(city => city.id))
      return cities.map(() => ({ weather_code: 0, temperature_2m: 17 }))
    },
    onChange: () => {},
  })
  const first = open()
  await first.update([point(1)])
  time += 1000
  await first.update([point(2)])
  first.destroy()
  const reopened = open()
  await reopened.update([point(1), point(2)], { force: true })
  assert.deepEqual(batches, [[1], [2]])
  time = 900000
  await reopened.update([])
  assert.deepEqual(stored.map(([id]) => id), [2])
  await reopened.update([point(1), point(2)])
  assert.deepEqual(batches, [[1], [2], [1]])
  reopened.destroy()
})

test('daily forecast values and weekday timeline stay aligned across month boundaries', () => {
  const [weather] = parseCurrentWeather({
    current: { time: '2026-11-30T07:00', weather_code: 0, temperature_2m: 0 },
    daily: {
      time: ['2026-11-30', '2026-12-01'], weather_code: [0, 71],
      temperature_2m_max: [10, 2], temperature_2m_min: [0, -3],
      precipitation_probability_max: [0, 87],
    },
  }, 1)
  assert.equal(weather.temperature_2m, 0)
  const timeline = forecastTimeline(weather.forecast[0].date)
  assert.equal(timeline.length, 16)
  assert.deepEqual(timeline[2], { label: '二', date: '2026-12-01' })
  assert.equal(timeline.at(-1).date, '2026-12-14')
  assert.deepEqual(weather.forecast[1], {
    date: timeline[2].date, weather_code: 71, temperature_2m_max: 2,
    temperature_2m_min: -3, precipitation_probability: 87,
    sunrise: null, sunset: null, precipitation_sum: null, rain_sum: null, snowfall_sum: null,
    wind_speed_10m_max: null, wind_gusts_10m_max: null, uv_index_max: null,
  })
})

test('the timeline has current weather and ten dates for a backup forecast', () => {
  const dayCount = displayForecastDays({ provider: 'qweather' })
  const timeline = forecastTimeline('2026-11-27', dayCount)
  assert.deepEqual(timeline[0], { label: '当前', date: '' })
  assert.equal(timeline.length, 11)
  assert.equal(timeline.at(-1).date, '2026-12-06')
  assert.equal(displayForecastDays({ provider: 'open-meteo' }), 15)
  assert.equal(displayForecastDays({ forecast: Array(10) }), 10)
})
