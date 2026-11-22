<template>
  <view class="page">
    <map id="weather-map" class="map" :latitude="center.latitude" :longitude="center.longitude"
      :scale="center.scale" :markers="markers" :show-location="located"
      @callouttap="showScenicCoordinates" @regionchange="onRegionChange" @updated="scheduleWeather">
      <cover-view slot="callout">
        <cover-view v-for="card in cards" :key="card.id" :marker-id="card.id">
          <cover-view class="weather-card" :class="{ destination: card.destination }" :style="{ width: cardWidth + 'px' }">
            <cover-view class="weather-name" :aria-label="card.name">
              <cover-view class="weather-name-text" :class="{ scrolling: card.scroll }"
                :style="card.scroll ? { animationDuration: card.scrollDuration + 's' } : {}">
                <cover-view class="weather-name-copy">{{ card.name }}</cover-view>
                <cover-view v-if="card.scroll" class="weather-name-copy">{{ card.name }}</cover-view>
              </cover-view>
            </cover-view>
            <cover-view class="weather-details">
              <cover-view class="weather-symbol">
                <cover-image class="weather-icon" :src="card.icon" />
                <cover-view v-if="card.precipitation" class="precipitation-probability"
                  :aria-label="'降水概率 ' + card.precipitation">{{ card.precipitation }}</cover-view>
              </cover-view>
              <cover-view v-if="card.daily" class="weather-temperature daily-temperature">
                <cover-view class="forecast-low" :aria-label="'最低温 ' + card.low">{{ card.low }}</cover-view>
                <cover-view class="temperature-range-icon" aria-hidden="true">↗</cover-view>
                <cover-view :aria-label="'最高温 ' + card.high">{{ card.high }}</cover-view>
              </cover-view>
              <cover-view v-else class="current-temperature" aria-label="当前 2 米气温">{{ card.temperature }}</cover-view>
            </cover-view>
          </cover-view>
        </cover-view>
      </cover-view>
    </map>
    <view class="map-actions">
      <button class="map-action locate-action" aria-label="定位" :disabled="locating || searching" @tap="locate()">
        <view class="locate-icon" />
      </button>
      <button class="map-action search-action" aria-label="搜索地点" :disabled="searching || locating" @tap="openSearch">
        <view class="search-icon" />
      </button>
      <button v-if="failed" class="retry-action" @tap="scheduleWeather(true)">重试天气</button>
    </view>
    <view class="forecast-bar">
      <view v-if="timelineHint" class="timeline-hint" :style="{ left: 'calc(50% + ' + hintOffset + 'px)' }">{{ timelineHint }}</view>
      <scroll-view class="forecast-timeline" scroll-x enhanced :show-scrollbar="false" :scroll-left="timelineScroll"
      aria-label="天气时间" @scroll="onTimelineScroll">
      <view class="forecast-track">
        <view class="timeline-spacer" :style="{ width: timelineInset + 'px' }" />
        <button v-for="(item, index) in timeline" :key="index" class="timeline-day"
          :class="{ active: index === selectedTime }" :style="{ width: timelineStep + 'px' }"
          :aria-label="item.date ? item.label + ' ' + item.date : item.label"
          :aria-pressed="index === selectedTime" @tap="moveTimeline(index)">{{ item.label }}</button>
        <view class="timeline-spacer" :style="{ width: timelineInset + 'px' }" />
      </view>
      </scroll-view>
    </view>
  </view>
</template>

<script setup>
import { computed, nextTick, ref, shallowRef } from 'vue'
import { onReady, onShow, onUnload } from '@dcloudio/uni-app'
import { weatherCoordinates, selectNativeWeatherCities, NATIVE_WEATHER_CARD_WIDTH } from '../../utils/weather-places.mjs'
import { createWeatherLayer } from '../../utils/weather-layer.mjs'
import { requestCurrentWeather } from '../../services/current-weather.mjs'
import { forecastTimeline } from '../../services/open-meteo.mjs'
import { formatPrecipitationProbability, weatherIconPath } from '../../utils/weather-code.mjs'

const center = ref({ latitude: 35.86, longitude: 104.2, scale: 5 })
const markers = shallowRef([])
const cards = shallowRef([])
const cardWidth = NATIVE_WEATHER_CARD_WIDTH
const located = ref(false)
const locating = ref(false)
const searching = ref(false)
let destination
const failed = ref(false)
const ids = new Map()
let map, timer, moving = false, disposed = false, revision = 0, signature = ''
let rows = []
const timelineStep = 55
const timelineInset = ref(0)
const selectedTime = ref(0)
const timelineScroll = ref(0)
const timelineHint = ref('')
const hintOffset = ref(0)
let hintTimer
let scrollOffset = 0
const launchTime = new Date()
const timelineDate = ref(new Date(launchTime.getTime() - launchTime.getTimezoneOffset() * 60000).toISOString().slice(0, 10))
const timeline = computed(() => forecastTimeline(timelineDate.value))

const weatherCacheKey = 'skytrip:map-weather:v2'
const layer = createWeatherLayer({
  storage: {
    read() {
      uni.removeStorageSync('skytrip:map-weather:v1')
      return uni.getStorageSync(weatherCacheKey)
    },
    write(entries) {
      if (entries.length) uni.setStorageSync(weatherCacheKey, entries)
      else uni.removeStorageSync(weatherCacheKey)
    },
  },
  request: requestCurrentWeather,
  onChange({ rows: nextRows, error }) {
    failed.value = Boolean(error)
    rows = nextRows
    const reference = rows.find(row => row.forecast?.length && row.id === destination?.id)
      || rows.find(row => row.forecast?.length)
    if (reference) timelineDate.value = reference.forecast[0].date
    renderMarkers()
  },
})

function selectTime(index) {
  if (index === selectedTime.value) return
  selectedTime.value = index
  renderMarkers()
  scheduleWeather()
}

function showTimelineHint(index, offset) {
  clearTimeout(hintTimer)
  const date = timeline.value[index].date
  timelineHint.value = index > 1 ? date.slice(5, 7) + '月' + date.slice(8, 10) + '日' : ''
  hintOffset.value = index * timelineStep - offset
  if (timelineHint.value) hintTimer = setTimeout(() => { timelineHint.value = '' }, 1200)
}

function onTimelineScroll(event) {
  scrollOffset = event.detail.scrollLeft
  const index = Math.max(0, Math.min(timeline.value.length - 1, Math.round(scrollOffset / timelineStep)))
  selectTime(index)
  showTimelineHint(index, scrollOffset)
}

async function moveTimeline(index) {
  const offset = index * timelineStep
  if (timelineScroll.value === offset && scrollOffset !== offset) {
    timelineScroll.value = scrollOffset
    await nextTick()
  }
  timelineScroll.value = offset
  selectTime(index)
  showTimelineHint(index, offset)
}

function renderMarkers() {
  const date = timeline.value[selectedTime.value].date
  const nextCards = rows.map(row => {
    const weather = date ? row.forecast?.find(day => day.date === date) : row
    if (!ids.has(row.id)) ids.set(row.id, ids.size + 1)
    const nameWidth = [...row.name].reduce((total, char) => total + (char.charCodeAt(0) < 128 ? 7 : 12), 0)
    return {
      id: ids.get(row.id),
      latitude: row.mapLatitude,
      longitude: row.mapLongitude,
      name: row.name,
      destination: row.id.startsWith('destination-'),
      scroll: nameWidth > cardWidth - 18,
      scrollDuration: (nameWidth + 14) / 25,
      icon: weatherIconPath(weather?.weather_code, row.pending, !date && row.isNight),
      daily: Boolean(date),
      temperature: formatTemperature(weather?.temperature_2m),
      high: formatTemperature(weather?.temperature_2m_max),
      low: formatTemperature(weather?.temperature_2m_min),
      precipitation: formatPrecipitationProbability(weather?.weather_code, weather?.precipitation_probability),
    }
  })
  const key = JSON.stringify(nextCards)
  if (key === signature) return
  signature = key
  cards.value = nextCards
  const nextMarkers = nextCards.map(({ id, latitude, longitude }) => ({
    id, latitude, longitude,
    iconPath: '/static/weather/anchor.png',
    width: 1,
    height: 1,
    customCallout: { display: 'ALWAYS', anchorY: 2 },
  }))
  if (nextMarkers.length !== markers.value.length || nextMarkers.some((marker, index) =>
    marker.id !== markers.value[index].id)) markers.value = nextMarkers
}

function showScenicCoordinates(event) {
  const markerId = event.detail?.markerId
  const scenic = rows.find(row => row.id.startsWith('scenic-') && ids.get(row.id) === markerId)
  if (!scenic) return
  const source = scenic.heritageId
    ? `UNESCO (whc.unesco.org/en/list/${scenic.heritageId}/maps/)`
    : 'Atlas of China (atlasofchina.com/data/)'
  uni.showModal({
    title: scenic.name,
    content: `纬度 ${scenic.latitude.toFixed(5)}°\n经度 ${scenic.longitude.toFixed(5)}°\n坐标来源 ${source}`,
    showCancel: false,
  })
}

function formatTemperature(value) {
  return Number.isFinite(value) ? Math.round(value) + '°' : '—'
}

function scheduleWeather(force = false) {
  if (!map || moving || disposed || searching.value) return
  clearTimeout(timer)
  const version = ++revision
  timer = setTimeout(async () => {
    const read = method => new Promise((resolve, reject) => map[method]({ success: resolve, fail: reject }))
    try {
      const [region, { scale }] = await Promise.all([read('getRegion'), read('getScale')])
      if (revision !== version) return
      const { windowWidth, windowHeight } = uni.getWindowInfo()
      layer.update(selectNativeWeatherCities(region, scale, windowWidth, windowHeight, destination), { force: force === true })
    } catch {
      if (revision === version) failed.value = true
    }
  }, 350)
}

function onRegionChange(event) {
  const type = event.detail?.type || event.type
  if (type === 'begin') {
    moving = true
    revision++
    clearTimeout(timer)
    layer.invalidate()
  } else if (type === 'end') {
    moving = false
    scheduleWeather()
  }
}

function openSearch() {
  searching.value = true
  const pick = ({ latitude, longitude }) => {
    if (disposed) return
    uni.chooseLocation({
      latitude,
      longitude,
      success(result) {
        const { latitude: mapLatitude, longitude: mapLongitude } = result
        if (disposed || !Number.isFinite(mapLatitude) || !Number.isFinite(mapLongitude)) return
        const name = result.name?.trim() || result.address?.trim() || '搜索地点'
        destination = {
          id: `destination-${mapLatitude}/${mapLongitude}/${name}`,
          name,
          mapLatitude,
          mapLongitude,
          ...weatherCoordinates(mapLatitude, mapLongitude),
        }
        revision++
        clearTimeout(timer)
        layer.invalidate()
        center.value = { latitude: mapLatitude, longitude: mapLongitude, scale: 11 }
        map?.moveToLocation({ latitude: mapLatitude, longitude: mapLongitude, complete: () => scheduleWeather() })
      },
      fail({ errMsg } = {}) {
        if (!disposed && !/cancel/i.test(errMsg || '')) {
          uni.showToast({ title: '无法打开地点搜索，请检查位置权限', icon: 'none' })
        }
      },
      complete() {
        searching.value = false
        scheduleWeather()
      },
    })
  }
  if (map) map.getCenterLocation({ success: pick, fail: () => pick(center.value) })
  else pick(center.value)
}

function locate({ silent = false } = {}) {
  if (locating.value || searching.value || disposed) return
  locating.value = true
  uni.getLocation({
    type: 'gcj02',
    success({ latitude, longitude }) {
      if (disposed) return
      destination = undefined
      located.value = true
      center.value = { latitude, longitude, scale: 10 }
      map?.moveToLocation({ latitude, longitude, complete: () => scheduleWeather() })
    },
    fail() {
      if (!disposed && !silent) uni.showToast({ title: '无法获取当前位置', icon: 'none' })
    },
    complete() { locating.value = false },
  })
}

onReady(() => {
  const { windowWidth } = uni.getWindowInfo()
  timelineInset.value = Math.max(0, (windowWidth - 88 - timelineStep) / 2)
  map = uni.createMapContext('weather-map')
  scheduleWeather()
  locate({ silent: true })
})

onShow(() => scheduleWeather())

onUnload(() => {
  disposed = true
  revision++
  clearTimeout(timer)
  clearTimeout(hintTimer)
  layer.destroy()
})
</script>

<style scoped>
.page { position: relative; height: 100vh; background: #f8fafc; }
.map-action::after, .retry-action::after, .timeline-day::after { border: 0; }
.map { display: block; width: 100%; height: 100%; }
.weather-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  box-sizing: border-box;
  height: 54px;
  padding: 3px 7px;
  border: 1px solid rgba(255, 255, 255, .21);
  border-radius: 10px;
  color: #fff;
  background-color: rgba(12, 14, 18, .83);
  background-image: linear-gradient(180deg, rgba(89, 94, 106, .62), rgba(5, 7, 11, .92));
  box-shadow: 0 2px 5px rgba(0, 0, 0, .23);
  font-size: 12px;
}
.weather-card.destination { border: 2px solid #60a5fa; }
.weather-name { flex: none; height: 14px; overflow: hidden; text-align: center; }
.weather-name-text { white-space: nowrap; line-height: 14px; }
.weather-name-text.scrolling {
  display: flex;
  width: max-content;
  animation: weather-name-scroll 5s linear infinite;
  will-change: transform;
}
.scrolling .weather-name-copy { flex: none; padding-right: 14px; }
.weather-details { position: relative; display: flex; flex: 1; width: 100%; min-height: 0; align-items: center; }
.weather-symbol { position: absolute; left: 0; top: 0; bottom: 0; width: 21px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.precipitation-probability { color: #bfe9ff; font-size: 9px; line-height: 9px; white-space: nowrap; }
.weather-icon { flex: none; width: 21px; height: 21px; }
.weather-temperature, .current-temperature { font-size: 14px; font-weight: 600; white-space: nowrap; }
.weather-temperature { display: flex; flex: 1; align-items: center; justify-content: center; }
.current-temperature { display: block; position: absolute; left: 0; top: 50%; width: 100%; height: 20px; margin-top: -10px; line-height: 20px; text-align: center; }
.daily-temperature { margin-left: 25px; }
.temperature-range-icon { flex: none; margin: 0 5px; color: #bfe9ff; font-size: 11px; line-height: 14px; }
.forecast-low { color: #bfd0e5; }
@keyframes weather-name-scroll {
  from { transform: translate3d(0, 0, 0); }
  to { transform: translate3d(-50%, 0, 0); }
}
.map-action, .retry-action {
  position: absolute;
  bottom: calc(10px + env(safe-area-inset-bottom));
  margin: 0;
  background: #fff;
  color: #334155;
  box-shadow: 0 2px 8px rgba(15, 23, 42, .18);
}
.map-action { display: flex; align-items: center; justify-content: center; padding: 0; width: 44px; height: 44px; border-radius: 50%; }
.locate-action { right: 16px; }
.search-action { right: 16px; bottom: calc(64px + env(safe-area-inset-bottom)); }
.retry-action { right: 16px; bottom: calc(118px + env(safe-area-inset-bottom)); font-size: 12px; border-radius: 10px; }
.forecast-bar {
  position: absolute;
  left: 16px;
  right: 70px;
  bottom: calc(10px + env(safe-area-inset-bottom));
}
.timeline-hint {
  position: absolute;
  bottom: 50px;
  transform: translateX(-50%);
  padding: 4px 8px;
  border-radius: 8px;
  background: rgba(0, 0, 0, .68);
  color: #fff;
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
  pointer-events: none;
}
.forecast-timeline {
  box-sizing: border-box;
  width: 100%;
  height: 44px;
  border: 1px solid #e2e8f0;
  border-radius: 22px;
  background: #fff;
  box-shadow: 0 2px 8px rgba(15, 23, 42, .18);
  white-space: nowrap;
}
.forecast-track { display: inline-flex; align-items: center; height: 42px; }
.timeline-spacer { flex: none; }
.timeline-day {
  flex: none;
  height: 34px;
  line-height: 34px;
  margin: 0;
  padding: 0;
  border-radius: 17px;
  background: transparent;
  color: #334155;
  font-size: 13px;
}
.timeline-day.active { background: #e8f2ff; color: #1d4ed8; font-weight: 600; }
.search-icon, .locate-icon { position: relative; box-sizing: border-box; width: 17px; height: 17px; border: 2px solid currentColor; border-radius: 50%; }
.search-icon { margin: 0 4px 4px 0; }
.search-icon::after { position: absolute; right: -5px; bottom: -3px; width: 7px; height: 2px; background: currentColor; transform: rotate(45deg); content: ''; }
.locate-icon { outline: 1px dashed currentColor; outline-offset: 3px; }
.locate-icon::after { position: absolute; inset: 3px; border-radius: 50%; background: currentColor; content: ''; }
</style>
