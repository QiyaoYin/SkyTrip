<template>
  <view class="detail-page" :class="{ leaving }">
    <view class="page-header">
      <button class="back" aria-label="返回地图" @tap="close">‹ 返回</button>
      <view class="city">{{ name }}</view>
    </view>

    <view v-if="weather" class="current-panel" :class="currentBackground">
      <view v-if="rainStreaks.length" class="rain-window" aria-hidden="true">
        <view v-for="(streak, index) in rainStreaks" :key="index" class="rain-streak" :style="streak">
          <view class="rain-tail" />
        </view>
      </view>
      <view class="current-lead">
        <view class="current-temperature">{{ formatTemperature(weather.current.temperature_2m) }}</view>
        <view class="condition">{{ weatherCodeText(weather.current.weather_code) }} ｜ 体感 {{ formatTemperature(weather.current.apparent_temperature) }}</view>
      </view>
      <view class="metrics">
        <view class="metric">
          <text class="muted">空气质量</text>
          <text v-if="aqi" class="metric-value" :style="{ color: aqi.color }">{{ aqi.label }} · {{ aqi.score }}</text>
          <text v-else class="metric-value">{{ airError ? '暂无数据' : '查询中' }}</text>
        </view>
        <view class="metric">
          <text class="muted">湿度</text>
          <text class="metric-value">{{ measure(weather.current.relative_humidity_2m, '%') }}</text>
        </view>
        <view class="metric">
          <text class="muted">风速</text>
          <text class="metric-value">{{ measure(weather.current.wind_speed_10m, ' km/h') }}</text>
        </view>
      </view>
      <view class="updated">天气更新时间 {{ localTime(weather.current.time) }}（当地）</view>
      <view v-if="air" class="updated">{{ air.aqi_standard === 'cn-mee' ? '中国 AQI' : '美国 AQI' }}<text v-if="air.time"> · 更新时间 {{ localTime(air.time) }}（当地）</text></view>
      <button v-if="airError" class="inline-button" @tap="loadAir">重试空气质量</button>
      <view v-if="airError" class="updated">{{ airError }}</view>
    </view>

    <view v-if="!weather" class="state">
      {{ weatherError || '正在加载天气…' }}
      <button v-if="weatherError && canRequest" class="inline-button" @tap="loadWeather">重试天气</button>
    </view>

    <view v-if="weather" class="forecast-panel">
      <view v-for="day in days" :id="'forecast-' + day.date" :key="day.date" class="forecast-day" :class="weatherBackground(day.weather_code)">
        <view v-if="day.unavailable" class="day-row">
          <view class="day-date">
            <view>{{ day.weekday }}</view>
            <view class="muted day-short-date">{{ day.shortDate }}</view>
          </view>
          <text class="muted">暂时无法获取该日期的天气数据</text>
        </view>
        <view v-else class="day-row" role="button" :aria-expanded="expandedDates[day.date]" @tap="toggleDay(day.date)">
          <view class="day-date">
            <view>{{ day.weekday }}</view>
            <view class="muted day-short-date">{{ day.shortDate }}</view>
          </view>
          <view class="day-condition">
            <view>{{ weatherCodeText(day.weather_code) }}</view>
            <view v-if="day.precipitation_probability > 0 || day.precipitation_sum > 0" class="precipitation">
              <text v-if="day.precipitation_probability > 0">{{ roundWeatherNumber(day.precipitation_probability) }}%</text>
              <text v-if="day.precipitation_sum > 0">{{ roundWeatherNumber(day.precipitation_sum) }} mm</text>
            </view>
          </view>
          <view class="day-range">
            <text class="low">{{ formatTemperature(day.temperature_2m_min) }}</text>
            <view class="range-track" aria-hidden="true">
              <template v-if="day.track">
                <view v-if="day.track.left + day.track.right >= 100" class="range-dot"
                  :style="{ left: day.track.left + '%' }" />
                <view v-else class="range-fill" :style="{ clipPath: 'inset(0 ' + day.track.right + '% 0 ' + day.track.left + '% round 6px)' }" />
              </template>
            </view>
            <text>{{ formatTemperature(day.temperature_2m_max) }}</text>
          </view>
          <view class="day-chevron" :class="{ expanded: expandedDates[day.date] }" aria-hidden="true" />
        </view>
        <view v-if="!day.unavailable" class="day-expansion" :class="{ open: expandedDates[day.date], positioned: positionedDate === day.date }"
          :aria-hidden="!expandedDates[day.date]">
          <view class="day-expansion-clip">
            <view v-if="hourlyByDate[day.date]" class="expanded-day"
              :style="positionedDate === day.date ? { minHeight: autoOpenHeight } : {}">
              <view class="day-extra">
                <text>日出 {{ clockTime(day.sunrise) }}</text>
                <text>日落 {{ clockTime(day.sunset) }}</text>
                <text>紫外线指数 {{ measure(day.uv_index_max, '') }}</text>
              </view>
              <view class="hourly-panel">
                <view v-if="hourlyByDate[day.date]?.loading" class="hourly-status">正在加载小时预报…</view>
                <view v-else-if="hourlyByDate[day.date]?.error" class="hourly-status">
                  {{ hourlyByDate[day.date].error }}
                  <button class="inline-button" @tap="loadHourly(day.date)">重试</button>
                </view>
                <view v-else-if="!hourlyByDate[day.date]?.hours.length" class="hourly-status">暂无小时预报</view>
                <template v-else>
                  <view class="hour-grid hour-header">
                    <text v-for="column in hourColumns" :key="column[0]">{{ column[0] }}<text v-if="column[1]" class="hour-unit">{{ column[1] }}</text></text>
                  </view>
                  <view v-for="(hour, index) in hourlyByDate[day.date].hours" :key="index" class="hour-grid hour-row">
                    <text class="hour-time">{{ clockTime(hour.time) }}</text>
                    <text class="hour-temperature">{{ formatTemperature(hour.temperature_2m, '-') }}</text>
                    <image class="hour-icon" :aria-label="weatherCodeText(hour.weather_code)"
                      :src="weatherIconPath(hour.weather_code, false, hour.is_day === 0)" mode="aspectFit" />
                    <text>{{ hourlyMeasure(hour.precipitation_probability, '%') }}</text>
                    <text>{{ hourlyMeasure(hour.precipitation) }}</text>
                    <text>{{ hourlyMeasure(hour.relative_humidity_2m, '%') }}</text>
                    <text>{{ hourlyMeasure(hour.wind_speed_10m) }}</text>
                  </view>
                </template>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
    <view v-if="weather" class="source">
      <view v-if="context">{{ context }}</view>
      <view>坐标 {{ latitude.toFixed(5) }}, {{ longitude.toFixed(5) }}<text v-if="scenicSource"> · {{ scenicSource }}</text></view>
    </view>
  </view>
</template>

<script setup>
import { formatTemperature, roundWeatherNumber } from '../utils/weather-precision.mjs'
import { computed, nextTick, reactive, ref, shallowRef } from 'vue'
import { onLoad, onUnload, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { weatherCodeText, weatherIconPath } from '../utils/weather-code.mjs'
import {
  airQualityLevel, cachedAirQuality, cachedHourlyWeather, forecastTemperatureBounds,
  requestWeatherDetails, temperatureTrack, weatherBackground,
} from './weather-details.mjs'

const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const name = ref('天气详情')
const leaving = ref(false)
let closeTimer
const weather = shallowRef(null)
const currentBackground = computed(() => weatherBackground(weather.value?.current.weather_code, weather.value?.current.isNight))
const rainIntensity = {
  'sky-drizzle': [7, 2.5, 5],
  'sky-light-rain': [10, 2.1, 8],
  'sky-rain': [14, 1.7, 12],
  'sky-heavy-rain': [19, 1.35, 16],
  'sky-violent-rain': [24, 1.05, 22],
  'sky-freezing': [10, 2.3, 7],
}
const rainStreaks = computed(() => {
  const intensity = rainIntensity[currentBackground.value.split(' ')[1]]
  if (!intensity) return []
  const [count, duration, length] = intensity
  return Array.from({ length: count }, (_, index) => ({
    left: ((index + .2 + (index * 17 % 7) / 12) / count * 100) + '%',
    height: (length + index * 13 % 5) + 'px',
    animationDuration: (duration + (index * 11 % 7) * .09) + 's',
    animationDelay: -(index * .618 % duration) + 's',
  }))
})

const air = shallowRef(null)
const aqi = computed(() => airQualityLevel(air.value?.aqi ?? air.value?.us_aqi))
const weatherError = ref('')
const airError = ref('')
const expandedDates = reactive({})
const positionedDate = ref('')
const FORECAST_TOP_RATIO = .28
const autoOpenHeight = (1 - FORECAST_TOP_RATIO) * 100 + 'vh'
const hourColumns = [['时间'], ['气温'], ['天气'], ['降水概率'], ['降水量', 'mm'], ['湿度'], ['风速', 'km/h']]
const hourlyByDate = reactive({})
const canRequest = ref(false)
const scenicSource = ref('')
const context = ref('')
let initialDate = ''
let latitude, longitude, unloaded = false, weatherLoading = false, airLoading = false

const days = computed(() => {
  const forecast = weather.value?.days ?? []
  const bounds = forecastTemperatureBounds(forecast)
  return forecast.map(day => {
    const date = new Date(day.date + 'T00:00:00Z')
    return {
      ...day,
      weekday: '周' + weekdays[date.getUTCDay()],
      shortDate: (date.getUTCMonth() + 1) + '月' + date.getUTCDate() + '日',
      track: temperatureTrack(day.temperature_2m_min, day.temperature_2m_max, bounds),
    }
  })
})

function forecastShare() {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !canRequest.value) {
    return { title: 'SkyTrip · 世界天气', query: '' }
  }
  const query = 'name=' + encodeURIComponent(name.value) + '&latitude=' + latitude + '&longitude=' + longitude
  return { title: name.value + ' · SkyTrip 天气', query }
}

onShareAppMessage(() => {
  const { title, query } = forecastShare()
  return { title, path: query ? '/forecast/index?' + query : '/pages/index/index' }
})
onShareTimeline(forecastShare)

onLoad(options => {
  uni.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] })
  const label = options?.name
  if (label) {
    try { name.value = decodeURIComponent(label) } catch { name.value = label }
  }
  if (options?.context) {
    try { context.value = decodeURIComponent(options.context) } catch { context.value = options.context }
  }
  latitude = Number(options?.latitude)
  longitude = Number(options?.longitude)
  if (!options?.latitude || !options?.longitude || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    weatherError.value = '地点坐标无效。'
    return
  }
  if (options?.scenic === '1') scenicSource.value = options.heritage ? 'UNESCO' : 'Atlas of China'
  initialDate = /^\d{4}-\d{2}-\d{2}$/.test(options?.date || '') ? options.date : ''
  canRequest.value = true
  loadWeather()
  loadAir()
})
onUnload(() => {
  unloaded = true
  clearTimeout(closeTimer)
})

async function loadWeather() {
  if (weatherLoading) return
  weatherLoading = true
  weatherError.value = ''
  try {
    const result = await requestWeatherDetails(latitude, longitude)
    if (unloaded) return
    weather.value = result
    const date = initialDate
    initialDate = ''
    const highlightedDay = date && result.days.find(day => day.date === date)
    if (highlightedDay) {
      positionedDate.value = date
      if (!highlightedDay.unavailable) {
        expandedDates[date] = true
        loadHourly(date)
      }
      await nextTick()
      if (unloaded) return
      const query = uni.createSelectorQuery()
      query.select('#forecast-' + date).boundingClientRect()
      query.selectViewport().scrollOffset()
      query.exec(([row, viewport]) => {
        if (!row || !viewport || unloaded) return
        const inset = Math.round(uni.getWindowInfo().windowHeight * FORECAST_TOP_RATIO)
        uni.pageScrollTo({ scrollTop: Math.max(0, viewport.scrollTop + row.top - inset), duration: 240 })
      })
    }
  } catch (error) {
    if (!unloaded) weatherError.value = error.message
  } finally { weatherLoading = false }
}

async function loadAir() {
  if (airLoading) return
  airLoading = true
  airError.value = ''
  try {
    const result = await cachedAirQuality(latitude, longitude)
    if (!unloaded) air.value = result
  } catch (error) {
    if (!unloaded) airError.value = error.message
  } finally { airLoading = false }
}

function close() {
  if (leaving.value) return
  leaving.value = true
  closeTimer = setTimeout(() => {
    uni.navigateBack({ fail() { uni.reLaunch({ url: '/pages/index/index' }) } })
  }, 170)
}

function toggleDay(date) {
  if (positionedDate.value === date) positionedDate.value = ''
  expandedDates[date] = !expandedDates[date]
  if (expandedDates[date]) loadHourly(date)
}

async function loadHourly(date) {
  if (hourlyByDate[date]?.loading) return
  hourlyByDate[date] = { loading: true, hours: [] }
  try {
    const hours = await cachedHourlyWeather(latitude, longitude, date)
    if (!unloaded) hourlyByDate[date] = { hours }
  } catch (error) {
    if (!unloaded) hourlyByDate[date] = { hours: [], error: error.message }
  }
}

function measure(value, unit) {
  return Number.isFinite(value) ? roundWeatherNumber(value) + unit : '—'
}

function hourlyMeasure(value, unit = '') {
  return Number.isFinite(value) && value !== 0 ? roundWeatherNumber(value) + unit : '-'
}

function clockTime(time) {
  return typeof time === 'string' ? time.slice(11, 16) : '—'
}

function localTime(time) {
  return typeof time === 'string' ? time.slice(0, 16).replace('T', ' ') : '—'
}
</script>

<style scoped>
.detail-page { min-height: 100vh; padding-bottom: calc(16px + env(safe-area-inset-bottom)); color: #16283b; background: #f0f4f8; }
.detail-page { animation: detail-enter 220ms cubic-bezier(.2, .7, .3, 1) both; }
.detail-page.leaving { pointer-events: none; animation: detail-exit 170ms ease-in both; }
@keyframes detail-enter {
  from { opacity: .65; transform: translateY(9px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes detail-exit {
  from { opacity: 1; transform: translateY(0); }
  to { opacity: .65; transform: translateY(9px); }
}
.page-header { display: flex; align-items: center; gap: 12px; padding: calc(var(--status-bar-height, 0px) + 48px) 16px 12px; }
.city { min-width: 0; font-size: 28px; font-weight: 700; overflow-wrap: anywhere; }
.back { flex: none; margin: 0; padding: 0 9px; border-radius: 8px; background: #e3ebf3; color: #22384e; font-size: 13px; line-height: 34px; }
.back::after, .inline-button::after { border: 0; }
.current-panel, .state { margin: 0 12px 12px; padding: 14px; border-radius: 16px; background-color: #fff; }
.sky-clear { background-image: radial-gradient(ellipse at 94% 4%, #ffecc0, transparent 64%), linear-gradient(140deg, #fff, #e6f4ff); }
.sky-night { background-image: radial-gradient(ellipse at 92% 0, #b9c4ed, transparent 75%), linear-gradient(140deg, #edf0ff, #dbe4fa); }
.sky-partly-cloudy { background-image: radial-gradient(ellipse at 76% 0, #fff3d8, transparent 57%), radial-gradient(ellipse at 20% 75%, #fff, transparent 62%), linear-gradient(140deg, #f5faff, #d4e9fa); }
.sky-night-cloud { background-image: radial-gradient(ellipse at 18% 75%, #f9faff, transparent 65%), linear-gradient(140deg, #f1f3ff, #ced8f2); }
.sky-overcast { background-image: linear-gradient(145deg, #f0f3f7, #d5dee8 58%, #c8d4df); }
.sky-cloud { background-image: radial-gradient(ellipse at 90% 15%, #fff, transparent 68%), linear-gradient(125deg, #f5f8fc, #dfeaf4); }
.sky-fog { background-image: linear-gradient(175deg, #e3eaf0, #f8fafc 42%, #e5edf2 65%, #f5f8fa); }
.rain-glass {
  background-image:
    radial-gradient(ellipse at 18% 0%, #ffffffc9, transparent 65%),
    radial-gradient(ellipse at 92% 90%, #f0f7ffb3, transparent 63%),
    linear-gradient(155deg, var(--glass-light), var(--glass-dark));
}
.sky-drizzle { --glass-light: #f5fbfd; --glass-dark: #dfedf3; }
.sky-light-rain { --glass-light: #eff7fc; --glass-dark: #d5e6f3; }
.sky-rain { --glass-light: #e9f4fc; --glass-dark: #c2d8ea; }
.sky-heavy-rain { --glass-light: #e4eef8; --glass-dark: #b2c9e0; }
.sky-violent-rain { --glass-light: #e1ebf5; --glass-dark: #a5bdd6; }
.sky-freezing { --glass-light: #f5f6ff; --glass-dark: #d3def5; }
.rain-window { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; }
.rain-streak { position: absolute; top: 0; width: 1px; animation: rain-fall linear infinite; }
.rain-tail { height: 100%; border-radius: 1px; background: linear-gradient(180deg, transparent, #639ccc42 75%, #e3f4ffd9); }
@keyframes rain-fall {
  from { top: -24px; opacity: 0; }
  18%, 76% { opacity: .85; }
  to { top: 100%; opacity: 0; }
}
.snow-glass {
  background-image:
    radial-gradient(circle var(--flake-r) at 23% 30%, #fff 0 45%, #fff6 69%, transparent 100%),
    radial-gradient(circle var(--flake-r) at 73% 68%, #fff 0 38%, #fff8 60%, transparent 100%),
    radial-gradient(circle calc(var(--flake-r) * .48) at 46% 75%, #fff 0 48%, transparent 100%),
    linear-gradient(135deg, var(--glass-light), var(--glass-dark));
}
.sky-light-snow { --flake-r: 2px; --texture-size: 66px 54px, 81px 63px, 72px 57px, 100% 100%; --glass-light: #f8fcff; --glass-dark: #e2e6f3; }
.sky-snow { --flake-r: 3.1px; --texture-size: 49px 47px, 63px 49px, 57px 39px, 100% 100%; --glass-light: #f3f9fd; --glass-dark: #ced7eb; }
.sky-heavy-snow { --flake-r: 4.6px; --texture-size: 35px 37px, 47px 39px, 43px 32px, 100% 100%; --glass-light: #eef7ff; --glass-dark: #bac7e2; }
.snow-glass { background-size: var(--texture-size); }
.sky-storm { background-image: radial-gradient(ellipse at 80% 0, #d0c4e2, transparent 67%), linear-gradient(130deg, #f0eefa, #d2d9ee); }
.current-panel {
  position: relative;
  background-size: var(--texture-size, 165% 150%);
  animation: current-sky-drift 12s ease-in-out infinite alternate;
}
.current-panel.rain-glass { animation: none; background-size: 100% 100%; }
.current-panel.snow-glass {
  animation: precipitation-glass-drift 11s linear infinite alternate;
}
.current-panel.sky-heavy-snow { animation-duration: 8s; }
@keyframes precipitation-glass-drift {
  from { background-position: 0 0, 4px 2px, -5px 5px, 0 0; }
  to { background-position: 1px 24px, 3px 17px, -3px 10px, 0 0; }
}
@keyframes current-sky-drift {
  from { background-position: 0% 0%; }
  to { background-position: 100% 65%; }
}
.current-lead, .metrics, .day-row, .day-range { display: flex; align-items: center; }
.current-lead { gap: 10px; }
.current-temperature { font-size: 42px; font-weight: 650; line-height: 1.08; }
.condition { white-space: nowrap; }
.condition, .metric-value { font-size: 14px; font-weight: 600; }
.muted, .updated { color: #50657b; font-size: 11px; }
.metrics { justify-content: space-between; gap: 8px; margin: 12px 0 8px; }
.metric { display: flex; flex-direction: column; gap: 3px; }
.updated { margin-top: 3px; }
.forecast-panel { width: 100%; margin-bottom: 12px; background: #fff; }
.current-panel { margin-bottom: 8px; }
.forecast-day { padding: 0 16px; }
.forecast-day + .forecast-day { border-top: 1px solid #edf1f5; }
.day-row { gap: 7px; min-height: 60px; padding: 4px 0; font-size: 13px; }
.day-date { flex: 0 0 47px; font-weight: 600; }
.day-short-date { font-size: 9px; white-space: nowrap; }
.day-condition { display: flex; box-sizing: border-box; flex: 0 0 76px; flex-wrap: wrap; align-items: center; gap: 2px 3px; font-size: 11px; }
.precipitation { display: flex; flex-basis: 100%; gap: 4px; color: #185c91; font-size: 10px; white-space: nowrap; }
.day-range { flex: 1; min-width: 0; gap: 4px; justify-content: space-between; font-weight: 600; }
.day-chevron { flex: none; width: 6px; height: 6px; margin: 0 3px; border-top: 1.5px solid #50657b; border-right: 1.5px solid #50657b; transform: rotate(45deg); }
.day-chevron.expanded { transform: rotate(135deg); }
.day-range text { min-width: 27px; text-align: center; }
.low { color: #275987; }
.range-track { position: relative; flex: 1; min-width: 8px; height: 6px; border-radius: 6px; background: #dce3ea; }
.range-fill { position: absolute; inset: 0; border-radius: 6px; background: linear-gradient(90deg, #399fe3, #73c5cf 43%, #ffc36b 68%, #f58b3b); }
.range-dot { position: absolute; top: 0; width: 4px; height: 6px; border-radius: 3px; background: #5c88ae; transform: translateX(-50%); }
.day-extra { display: flex; flex-wrap: wrap; gap: 6px 12px; padding: 0 0 12px; color: #50657b; font-size: 11px; }
.day-expansion {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  visibility: hidden;
  transition: grid-template-rows 230ms ease, opacity 180ms ease, visibility 230ms;
}
.day-expansion.open { grid-template-rows: 1fr; opacity: 1; visibility: visible; }
.day-expansion.positioned { transition: opacity 180ms ease; }
.day-expansion-clip { min-height: 0; overflow: hidden; }
.day-chevron { transition: transform 230ms ease; }
.expanded-day { padding-bottom: 14px; }
.hourly-panel { border-radius: 10px; padding: 5px 6px; background: #fff; }
.hour-grid {
  display: grid;
  grid-template-columns: 1fr .8fr .75fr 1.25fr 1.12fr .8fr 1.25fr;
  align-items: center;
  justify-items: center;
  gap: 2px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.hour-grid text { min-width: 0; }
.hour-header { padding: 7px 0; color: #50657b; font-size: 9px; font-weight: 650; }
.hour-unit { display: block; margin-top: 2px; font-size: 8px; }
.hour-row { min-height: 30px; padding: 3px 0; border-top: 1px solid #edf1f5; font-size: 10px; }
.hour-time, .hour-temperature { font-weight: 650; }
.hour-icon { width: 19px; height: 19px; }
.hourly-status { padding: 8px 0; color: #50657b; font-size: 12px; }
.source { margin: 8px 16px; color: #50657b; font-size: 10px; }
.inline-button { display: inline-block; margin: 8px 0 0; padding: 0 8px; background: #e2edf8; color: #174c79; font-size: 11px; line-height: 26px; }
@media (prefers-reduced-motion: reduce) {
  .detail-page, .detail-page.leaving, .current-panel { animation: none; }
  .rain-window { display: none; }
  .day-expansion, .day-expansion.positioned, .day-chevron { transition: none; }
}
</style>
