<template>
  <view class="page">
    <map id="weather-map" class="map" :latitude="center.latitude" :longitude="center.longitude"
      :scale="center.scale" :markers="markers" :show-location="located"
      :enable-satellite="satellite" @callouttap="showScenicCoordinates" @regionchange="onRegionChange" @updated="scheduleWeather">
      <cover-view slot="callout">
        <cover-view v-for="card in cards" :key="card.id" :marker-id="card.id">
          <cover-view class="weather-card" :style="{ width: cardWidth + 'px' }">
            <cover-view class="weather-name" :aria-label="card.name">
              <cover-view class="weather-name-text" :class="{ scrolling: card.scroll }"
                :style="card.scroll ? { animationDuration: card.scrollDuration + 's' } : {}">
                <cover-view class="weather-name-copy">{{ card.name }}</cover-view>
                <cover-view v-if="card.scroll" class="weather-name-copy">{{ card.name }}</cover-view>
              </cover-view>
            </cover-view>
            <cover-view class="weather-details">
              <cover-image class="weather-icon" :src="card.icon" />
              <cover-view class="weather-temperatures">
                <cover-view aria-label="最低温">{{ card.low }}</cover-view>
                <cover-view class="temperature-direction" aria-label="左低右高">↓↑</cover-view>
                <cover-view aria-label="最高温">{{ card.high }}</cover-view>
              </cover-view>
            </cover-view>
          </cover-view>
        </cover-view>
      </cover-view>
    </map>
    <view class="controls">
      <button class="control" :aria-pressed="satellite" @tap="satellite = !satellite">
        {{ satellite ? '标准图' : '卫星图' }}
      </button>
      <button class="control" :disabled="locating" @tap="locate">定位</button>
      <button v-if="failed" class="control" @tap="scheduleWeather(true)">重试天气</button>
    </view>
  </view>
</template>

<script setup>
import { ref, shallowRef } from 'vue'
import { onReady, onUnload } from '@dcloudio/uni-app'
import { selectNativeWeatherCities, NATIVE_WEATHER_CARD_WIDTH } from '../../utils/weather-places.mjs'
import { createWeatherLayer } from '../../utils/weather-layer.mjs'
import { requestCurrentWeather } from '../../services/current-weather.mjs'
import { weatherIconPath } from '../../utils/weather-code.mjs'

const center = ref({ latitude: 35.86, longitude: 104.2, scale: 5 })
const markers = shallowRef([])
const cards = shallowRef([])
const cardWidth = NATIVE_WEATHER_CARD_WIDTH
const satellite = ref(false)
const located = ref(false)
const locating = ref(false)
const failed = ref(false)
const ids = new Map()
let map, timer, moving = false, disposed = false, revision = 0, signature = ''
let rows = []

const layer = createWeatherLayer({
  request: requestCurrentWeather,
  onChange({ rows: nextRows, error }) {
    failed.value = Boolean(error)
    rows = nextRows
    renderMarkers()
  },
})

function renderMarkers() {
  const nextCards = rows.map(row => {
    if (!ids.has(row.id)) ids.set(row.id, ids.size + 1)
    const nameWidth = [...row.name].reduce((total, char) => total + (char.charCodeAt(0) < 128 ? 7 : 12), 0)
    return {
      id: ids.get(row.id),
      latitude: row.mapLatitude,
      longitude: row.mapLongitude,
      name: row.name,
      scroll: nameWidth > cardWidth - 18,
      scrollDuration: (nameWidth + 14) / 25,
      icon: weatherIconPath(row.weather_code, row.pending, row.isNight),
      low: formatTemperature(row.temperature_2m_min),
      high: formatTemperature(row.temperature_2m_max),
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
  uni.showModal({
    title: scenic.name,
    content: `纬度 ${scenic.latitude.toFixed(5)}°\n经度 ${scenic.longitude.toFixed(5)}°\n坐标与名称来源 Atlas of China (atlasofchina.com/data/)`,
    showCancel: false,
  })
}

function formatTemperature(value) {
  return Number.isFinite(value) ? Math.round(value) + '°' : '—'
}

function scheduleWeather(force = false) {
  if (!map || moving || disposed) return
  clearTimeout(timer)
  const version = ++revision
  timer = setTimeout(async () => {
    const read = method => new Promise((resolve, reject) => map[method]({ success: resolve, fail: reject }))
    try {
      const [region, { scale }] = await Promise.all([read('getRegion'), read('getScale')])
      if (revision !== version) return
      const { windowWidth, windowHeight } = uni.getWindowInfo()
      layer.update(selectNativeWeatherCities(region, scale, windowWidth, windowHeight), { force: force === true })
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

function locate() {
  locating.value = true
  uni.getLocation({
    type: 'gcj02',
    success({ latitude, longitude }) {
      if (disposed) return
      located.value = true
      center.value = { latitude, longitude, scale: 10 }
      map?.moveToLocation({ latitude, longitude })
    },
    fail() {
      if (!disposed) uni.showToast({ title: '无法获取当前位置', icon: 'none' })
    },
    complete() { locating.value = false },
  })
}

onReady(() => {
  map = uni.createMapContext('weather-map')
  scheduleWeather()
})

onUnload(() => {
  disposed = true
  revision++
  clearTimeout(timer)
  layer.destroy()
})
</script>

<style scoped>
.page { position: relative; height: 100vh; background: #f8fafc; }
.map { display: block; width: 100%; height: 100%; }
.weather-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  box-sizing: border-box;
  height: 54px;
  padding: 4px 8px;
  border: 1px solid rgba(255, 255, 255, .21);
  border-radius: 10px;
  color: #fff;
  background-color: rgba(12, 14, 18, .83);
  background-image: linear-gradient(180deg, rgba(89, 94, 106, .62), rgba(5, 7, 11, .92));
  box-shadow: 0 2px 5px rgba(0, 0, 0, .23);
  font-size: 12px;
}
.weather-name { height: 17px; overflow: hidden; text-align: center; }
.weather-name-text { white-space: nowrap; line-height: 17px; }
.weather-name-text.scrolling {
  display: flex;
  width: max-content;
  animation: weather-name-scroll 5s linear infinite;
  will-change: transform;
}
.scrolling .weather-name-copy { flex: none; padding-right: 14px; }
.weather-details { display: flex; flex: 1; align-items: center; }
.weather-icon { flex: 0 0 25px; width: 25px; height: 25px; margin-right: 5px; }
.weather-temperatures { display: flex; flex: 1; align-items: center; justify-content: space-between; white-space: nowrap; }
.temperature-direction { font-size: 11px; color: #fff; }
@keyframes weather-name-scroll {
  from { transform: translate3d(0, 0, 0); }
  to { transform: translate3d(-50%, 0, 0); }
}
.controls {
  position: absolute;
  right: 24rpx;
  bottom: calc(88rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.control {
  margin: 0;
  padding: 0 20rpx;
  background: #fff;
  color: #334155;
  border: 1rpx solid #e2e8f0;
  border-radius: 14rpx;
  font-size: 24rpx;
  line-height: 64rpx;
}
.control::after { border: 0; }
</style>
