import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWeatherFilters, resizeWeatherFilter, temperatureTicks, weatherFilterCount, weatherMatchesFilter } from '../src/utils/weather-filter.mjs'

const dates = ['2026-12-01', '2026-12-02']
const forecast = [
  { date: dates[0], weather_code: 0, temperature_2m_min: -31, temperature_2m_max: -20, precipitation_probability: 0 },
  { date: dates[1], weather_code: 61, temperature_2m_min: 15, temperature_2m_max: 21, wind_speed_10m_max: 45 },
]

test('each day can satisfy a different condition in the selected union', () => {
  const filter = defaultWeatherFilters(3)
  filter.types = [0]
  assert.equal(weatherMatchesFilter(forecast, dates, filter), false)
  filter.wind = [2, 3]
  assert.equal(weatherMatchesFilter(forecast, dates, filter), true)
  filter.wind = [0, 5]
  filter.mode = 'any'
  assert.equal(weatherMatchesFilter(forecast, dates, filter), true)
})

test('temperature uses either endpoint and AQI requires actual data for each date', () => {
  const filter = defaultWeatherFilters(3)
  filter.temperature = [0, 0]
  assert.equal(weatherMatchesFilter(forecast, [dates[0]], filter), true)
  assert.equal(weatherMatchesFilter(forecast, [dates[1]], filter), false)
  filter.temperature = defaultWeatherFilters(3).temperature
  filter.air = [0, 1]
  assert.equal(weatherMatchesFilter(forecast, dates, filter, { [dates[0]]: 80 }), false)
  assert.equal(weatherMatchesFilter(forecast, dates, filter, { [dates[0]]: 80, [dates[1]]: 100 }), true)
})

test('the current slot uses live code, temperature, wind and AQI', () => {
  const current = { weather_code: 2, temperature_2m: 25, wind_speed_10m: 55 }
  const filter = defaultWeatherFilters(3)
  filter.types = [0]
  assert.equal(weatherMatchesFilter(forecast, ['', dates[0]], filter, {}, current), false)
  const temperature = temperatureTicks.indexOf(25)
  filter.temperature = [temperature, temperature]
  assert.equal(weatherMatchesFilter(forecast, ['', dates[0]], filter, {}, current), true)
  filter.temperature = defaultWeatherFilters(3).temperature
  filter.wind = [3, 4]
  assert.equal(weatherMatchesFilter(forecast, [''], filter, {}, current), true)
  filter.wind = defaultWeatherFilters(3).wind
  filter.air = [0, 0]
  assert.equal(weatherMatchesFilter(forecast, [''], filter, { '': 35 }, current), true)
})

test('the filter badge counts changed settings and groups selected weather types', () => {
  const filter = defaultWeatherFilters(3)
  assert.deepEqual(filter.dates, [0, 2])
  assert.equal(weatherFilterCount(filter, 3), 0)
  filter.dates = [0, 0]
  filter.mode = 'any'
  filter.types = [0, 1]
  filter.wind = [1, 5]
  assert.equal(weatherFilterCount(filter, 3), 4)
})

test('shorter timelines clamp custom dates and keep the default range full', () => {
  const filter = defaultWeatherFilters(16)
  assert.deepEqual(resizeWeatherFilter(filter, 15, 10).dates, [0, 10])
  filter.dates = [8, 14]
  assert.deepEqual(resizeWeatherFilter(filter, 15, 10).dates, [8, 10])
  filter.dates = [11, 15]
  assert.deepEqual(resizeWeatherFilter(filter, 15, 10).dates, [10, 10])
  assert.deepEqual(resizeWeatherFilter(defaultWeatherFilters(11), 10, 15).dates, [0, 15])
})
