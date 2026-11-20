<template>
  <view class="page">
    <map id="weather-map" class="map" :latitude="center.latitude" :longitude="center.longitude"
      :scale="center.scale" :markers="markers" :show-location="located"
      :enable-satellite="satellite" @regionchange="onRegionChange" @updated="scheduleWeather" />
    <view class="controls">
      <button class="control" :aria-pressed="satellite" @tap="toggleSatellite">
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
import { selectNativeWeatherCities } from '../../utils/weather-places.mjs'
import { createWeatherLayer } from '../../utils/weather-layer.mjs'
import { requestCurrentWeather } from '../../services/current-weather.mjs'
import { weatherIconPath } from '../../utils/weather-code.mjs'

const center = ref({ latitude: 35.86, longitude: 104.2, scale: 5 })
const markers = shallowRef([])
const satellite = ref(false)
const located = ref(false)
const locating = ref(false)
const failed = ref(false)
const ids = new Map()
let map, timer, moving = false, disposed = false, revision = 0, signature = ''

const layer = createWeatherLayer({
  request: requestCurrentWeather,
  onChange({ rows, error }) {
    failed.value = Boolean(error)
    const next = rows.map(row => {
      if (!ids.has(row.id)) ids.set(row.id, ids.size + 1)
      return {
        id: ids.get(row.id),
        latitude: row.mapLatitude,
        longitude: row.mapLongitude,
        iconPath: weatherIconPath(row.weather_code, row.pending),
        width: 32,
        height: 32,
        anchor: { x: 0.5, y: 1 },
        label: {
          content: row.name,
          color: satellite.value ? '#ffffff' : '#626873',
          fontSize: 12,
          bgColor: '#00000000',
          padding: 0,
          anchorX: -row.name.length * 6,
          anchorY: 4,
        },
      }
    })
    const key = JSON.stringify(next)
    if (key === signature) return
    signature = key
    markers.value = next
  },
})

function toggleSatellite() {
  satellite.value = !satellite.value
  const color = satellite.value ? '#ffffff' : '#626873'
  markers.value = markers.value.map(marker => ({ ...marker, label: { ...marker.label, color } }))
  signature = JSON.stringify(markers.value)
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
