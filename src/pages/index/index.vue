<template>
  <view class="page">
    <map id="weather-map" class="map" :latitude="center.latitude" :longitude="center.longitude"
      :scale="center.scale" :markers="markers" :show-location="located"
      :enable-scroll="pageReady && !weatherFilterOpen" :enable-zoom="pageReady && !weatherFilterOpen"
      @callouttap="openWeatherDetails" @regionchange="onRegionChange" @updated="scheduleWeather">
      <cover-view slot="callout">
        <cover-view v-for="card in cards" :key="card.id" :marker-id="card.id">
          <cover-view class="weather-card" :class="{ destination: card.destination, pressed: pressedMarker === card.id }" :style="{ width: cardWidth + 'px' }">
            <cover-view class="weather-heading" :aria-label="card.name + '，查看天气详情'">
              <cover-view class="weather-name" :aria-label="card.name">
                <cover-view class="weather-name-text" :class="{ scrolling: card.scroll }"
                  :style="card.scroll ? { animationDuration: card.scrollDuration + 's' } : {}">
                  <cover-view class="weather-name-copy">{{ card.name }}</cover-view>
                  <cover-view v-if="card.scroll" class="weather-name-copy">{{ card.name }}</cover-view>
                </cover-view>
              </cover-view>
              <cover-view class="weather-detail-chevron" aria-hidden="true">›</cover-view>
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
    <view v-if="pageReady" class="map-actions">
      <button class="map-action weather-filter-action" :class="{ active: weatherFilter }"
        :aria-label="weatherFilter ? '按天气找，已筛选' : '按天气找'" @tap="openWeatherFilter">
        <view class="weather-filter-icon" />
        <text v-if="weatherFilter" class="weather-filter-count">{{ activeFilterCount }}</text>
      </button>
      <button class="map-action locate-action" aria-label="定位" :disabled="locating || searching" @tap="locateFromControl">
        <view class="locate-icon" />
      </button>
      <button class="map-action search-action" aria-label="搜索地点" :disabled="searching || locating" @tap="searchFromControl">
        <view class="search-icon" />
      </button>
      <button v-if="failed || catalogueFailed" class="retry-action" @tap="retryWeather">重试天气</button>
      <view v-if="failed && weatherError" class="weather-request-error">{{ weatherError }}</view>
    </view>
    <view v-if="!weatherFilterOpen && extendedForecastUnavailable" class="forecast-unavailable" role="status">
      暂时无法获取该日期的天气数据，备用接口最多提供 10 天预报
    </view>
    <view v-else-if="weatherFilter && !weatherLoading && !failed && cards.length === 0" class="weather-filter-empty">{{ filterSearching ? '正在查找匹配地点…' : filterSearchError || '已查询地点暂无匹配天气' }}</view>
    <view v-if="weatherFilterOpen" class="weather-filter-mask">
      <view class="weather-filter-backdrop" @tap.stop="closeWeatherFilter" @touchmove.stop.prevent="absorbBackdropDrag" />
      <view class="weather-filter-panel">
        <view class="filter-grip" aria-hidden="true" />
        <view class="weather-filter-title">按天气找地点</view>
        <view class="weather-filter-scope">在当前地图范围内查找符合任一条件的地点</view>
        <scroll-view :scroll-y="!filterDragging" class="weather-filter-scroll">
          <view class="filter-section">
            <view class="filter-heading">日期范围</view>
            <weather-range v-model="filterDraft.dates" :max="filterDates.length - 1"
              :labels="filterDateLabels" :ticks="['当前', '第 ' + forecastDayCount + ' 天']" @dragging="setFilterDragging" />
            <view class="weather-filter-options">
              <button class="weather-filter-option" :class="{ active: filterDraft.mode === 'every' }"
                @tap="filterDraft.mode = 'every'">每天都符合</button>
              <button class="weather-filter-option" :class="{ active: filterDraft.mode === 'any' }"
                @tap="filterDraft.mode = 'any'">至少一天符合</button>
            </view>
          </view>
          <view class="filter-section">
            <view class="filter-heading">天气</view>
            <scroll-view scroll-x class="weather-type-scroll">
              <view class="weather-type-track">
                <button v-for="(option, index) in weatherTypes" :key="option.label"
                  class="weather-filter-option weather-type" :class="{ active: filterDraft.types.includes(index) }" @tap="toggleWeatherType(index)">
                  <image :src="weatherIconPath(option.icon)" mode="aspectFit" />{{ option.label }}
                </button>
              </view>
            </scroll-view>
          </view>
          <view v-for="control in filterRanges" :key="control.key" class="filter-section">
            <view class="filter-heading">{{ control.key === 'temperature' ? '气温' : control.key === 'wind' ? '风速' : control.title }}</view>
            <weather-range v-model="filterDraft[control.key]" :max="control.labels.length - 1"
              :labels="control.labels" :ticks="control.ticks" @dragging="setFilterDragging" />
          </view>
          <view class="weather-filter-scope">空气质量支持当前与逐日筛选，预报天数以实际可用数据为准。</view>
        </scroll-view>
        <view class="weather-filter-options filter-footer">
          <button class="weather-filter-option" @tap="resetWeatherFilter">重置</button>
          <button class="weather-filter-option filter-apply" @tap.stop="applyWeatherFilter">应用筛选</button>
        </view>
      </view>
    </view>
    <view v-if="pageReady" class="forecast-bar">
      <view class="timeline-hint" :class="{ visible: timelineHint }">{{ timelineHint }}</view>
      <view class="timeline-selection" aria-hidden="true" />
      <scroll-view class="forecast-timeline" scroll-x enhanced :show-scrollbar="false" :scroll-left="timelineScroll" scroll-with-animation
      aria-label="天气时间" @touchstart="startTimelineDrag" @touchend="endTimelineDrag" @touchcancel="endTimelineDrag" @scroll="onTimelineScroll">
      <view class="forecast-track">
        <view class="timeline-spacer" :style="{ width: timelineInset + 'px' }" />
        <button v-for="(item, index) in timeline" :key="index" class="timeline-day"
          :class="{ active: index === selectedTime }" :style="{ width: timelineStep + 'px' }"
          :aria-label="item.date ? item.label + ' ' + item.date : item.label"
          :aria-pressed="index === selectedTime" @tap="selectTimelineFromControl(index)">{{ item.label }}</button>
        <view class="timeline-spacer" :style="{ width: timelineInset + 'px' }" />
      </view>
      </scroll-view>
    </view>
    <button v-if="pageReady && weatherInterfaceTest && !weatherFilterOpen" class="weather-interface-action"
      aria-label="切换天气接口" @tap="switchWeatherMode">天气接口 · {{ weatherModes[weatherMode] }}</button>
    <view v-if="!pageReady" class="page-loading" role="status" aria-label="正在加载页面">
      <view class="page-loading-spinner" aria-hidden="true" />
    </view>
  </view>
</template>

<script setup>
import { formatTemperature } from '../../utils/weather-precision.mjs'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { onReady, onShow, onUnload, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { weatherCoordinates, selectNativeWeatherCities, NATIVE_WEATHER_CARD_WIDTH, loadOverseasWeatherPlaces, nearbyWeatherCandidates, spaceWeatherMatches } from '../../utils/weather-places.mjs'
import { createWeatherLayer } from '../../utils/weather-layer.mjs'
import { initializeWeatherSession } from '../../services/weather-session.mjs'
import { hasUsableWeather, requestCurrentWeather } from '../../services/current-weather.mjs'
import { onWeatherRecovery, preservesOpenMeteoHorizon, setWeatherMode, weatherGatewayConfigured, weatherInterfaceTest } from '../../services/weather-fallback.mjs'
import WeatherRange from '../../components/weather-range.vue'
import { dailyAirQuality } from '../../services/daily-air-quality.mjs'
import {
  airFilterEnabled, airTicks, defaultWeatherFilters, probabilityTicks, temperatureTicks,
  resizeWeatherFilter, weatherFilterCount, weatherMatchesFilter, weatherTypes, windTicks,
} from '../../utils/weather-filter.mjs'
import { DEFAULT_DISPLAY_DAYS, displayForecastDays, forecastTimeline } from '../../services/open-meteo.mjs'
import { formatPrecipitationProbability, weatherIconPath } from '../../utils/weather-code.mjs'

const center = ref({ latitude: 35.86, longitude: 104.2, scale: 5 })
const markers = shallowRef([])
const cards = shallowRef([])
const weatherFilter = shallowRef(null)
const weatherFilterOpen = ref(false)
const filterDragging = ref(false)
const weatherLoading = ref(false)
const weatherModes = { auto: '自动', 'open-meteo': 'Open-Meteo', qweather: weatherGatewayConfigured ? '和风 HTTPS' : '和风云函数' }
const weatherMode = ref('auto')
const pageReady = ref(false)
let initialWeatherPending = true
const filterRanges = [
  { key: 'temperature', title: '最低温或最高温', labels: temperatureTicks.map(value =>
    value === -Infinity ? '低于 -30°C' : value === Infinity ? '高于 40°C' : value + '°C'), ticks: ['<-30°', '5°', '>40°'] },
  { key: 'probability', title: '降水概率', labels: probabilityTicks.map(value => value + '%'),
    ticks: probabilityTicks.map(value => value + '%') },
  { key: 'wind', title: '最大风速', labels: windTicks.map(value => Number.isFinite(value) ? value + ' km/h' : '不限'),
    ticks: ['0', '10', '30', '50', '100', '不限'] },
  { key: 'air', title: '空气质量', labels: airTicks, ticks: airTicks },
]
const filterSearching = ref(false)
const filterSearchError = ref('')
const FILTER_MATCH_TARGET = 4
const FILTER_BATCH_SIZE = 20
const FILTER_EXTRA_LIMIT = 40
let filterAirRows = {}
let extraRows = []
let filterRevision = 0
let viewport
const cardWidth = NATIVE_WEATHER_CARD_WIDTH
const located = ref(false)
const locating = ref(false)
const searching = ref(false)
let destination
const failed = ref(false)
const weatherError = ref('')
const catalogueFailed = ref(false)
const ids = new Map()
let map, timer, moving = false, disposed = false, revision = 0, signature = ''
let rows = []
const timelineStep = 55
const timelineInset = ref(0)
const selectedTime = ref(0)
const timelineScroll = ref(0)
const timelineHint = ref('')
const pressedMarker = ref(null)
let hintTimer, timelineMotionTimer, timelineSnapTimer, detailTimer
let timelineDragging = false
let ignoreCalloutUntil = 0
let timelineTarget = null
let scrollOffset = 0
const launchTime = new Date()
const timelineDate = ref(new Date(launchTime.getTime() - launchTime.getTimezoneOffset() * 60000).toISOString().slice(0, 10))
const extendedForecastUnavailable = ref(false)
const forecastDayCount = ref(DEFAULT_DISPLAY_DAYS)
const timeline = computed(() => forecastTimeline(timelineDate.value, forecastDayCount.value))
const filterDates = computed(() => timeline.value.map(day => day.date))
const filterDateLabels = computed(() => filterDates.value.map(date => date ? date.slice(5).replace('-', '月') + '日' : '当前'))
const filterDraft = ref(defaultWeatherFilters(filterDates.value.length))
const activeFilterCount = computed(() => weatherFilter.value ? weatherFilterCount(weatherFilter.value, filterDates.value.length) : 0)

let layer = createMapWeatherLayer()

function createMapWeatherLayer() {
  let refreshFirstRequest = true
  return createWeatherLayer({
    cacheExpiry: row => row.expiresAt,
    request: cities => requestCurrentWeather(cities, { refresh: refreshFirstRequest }),
    onChange({ rows: nextRows, error, loading }) {
      weatherLoading.value = loading
      failed.value = Boolean(error)
      weatherError.value = error?.message ?? ''
      resetFilterSearch()
      rows = nextRows
      const reference = rows.find(row => row.forecast?.length && row.id === destination?.id)
        || rows.find(row => row.forecast?.length)
      if (reference) timelineDate.value = reference.forecast[0].date
      if (!loading && !error) updateForecastHorizon(rows)
      renderMarkers()
      if (!loading && !error) {
        const usable = rows.find(hasUsableWeather)
        if (usable) {
          refreshFirstRequest = false
          initialWeatherPending = false
        } else if (rows.length) {
          failed.value = true
          weatherError.value = '当前区域暂无可用天气，请重试。'
        }
        refreshWeatherMatches()
      }
    },
  })
}

function switchWeatherMode() {
  protectMapControls()
  const modes = Object.keys(weatherModes)
  weatherMode.value = setWeatherMode(modes[(modes.indexOf(weatherMode.value) + 1) % modes.length])
  revision++
  clearTimeout(timer)
  layer.destroy()
  layer = createMapWeatherLayer()
  resetFilterSearch()
  rows = []
  failed.value = false
  weatherError.value = ''
  renderMarkers()
  scheduleWeather(true)
}

function updateForecastHorizon(places, fallbackDays = DEFAULT_DISPLAY_DAYS) {
  const available = places.filter(place => place.forecast?.length)
  if (!available.length) return
  const days = available.reduce((limit, place) => Math.min(limit, displayForecastDays(place, preservesOpenMeteoHorizon())), fallbackDays)
  const previous = forecastDayCount.value
  if (days === previous) return
  forecastDayCount.value = days
  filterDraft.value = resizeWeatherFilter(filterDraft.value, previous, days)
  if (weatherFilter.value) {
    const resized = resizeWeatherFilter(weatherFilter.value, previous, days)
    weatherFilter.value = weatherFilterCount(resized, days + 1) ? resized : null
  }
  if (selectedTime.value > days) moveTimeline(days)
}

function selectTime(index) {
  index = Math.min(index, forecastDayCount.value)
  if (index === selectedTime.value) return
  selectedTime.value = index
  renderMarkers()
  scheduleWeather()
}

function showTimelineHint(index) {
  clearTimeout(hintTimer)
  const date = timeline.value[index]?.date
  timelineHint.value = index > 1 && date ? date.slice(5, 7) + '月' + date.slice(8, 10) + '日' : ''
  if (timelineHint.value) hintTimer = setTimeout(() => { timelineHint.value = '' }, 1200)
}

function startTimelineDrag() {
  protectMapControls()
  timelineDragging = true
  clearTimeout(timelineSnapTimer)
  cancelTimelineMotion()
}

function endTimelineDrag() {
  protectMapControls()
  timelineDragging = false
  settleTimeline()
}

function settleTimeline() {
  clearTimeout(timelineSnapTimer)
  if (timelineDragging || timelineTarget !== null) return
  timelineSnapTimer = setTimeout(() => {
    if (Math.abs(scrollOffset - selectedTime.value * timelineStep) > 1) moveTimeline(selectedTime.value)
  }, 110)
}

function onTimelineScroll(event) {
  scrollOffset = event.detail.scrollLeft
  if (timelineTarget !== null) {
    if (Math.abs(scrollOffset - timelineTarget) > 1) return
    cancelTimelineMotion()
  }
  const index = Math.max(0, Math.min(timeline.value.length - 1, Math.round(scrollOffset / timelineStep)))
  selectTime(index)
  showTimelineHint(index)
  settleTimeline()
}

function cancelTimelineMotion() {
  clearTimeout(timelineMotionTimer)
  timelineTarget = null
}

async function moveTimeline(index) {
  clearTimeout(timelineSnapTimer)
  const offset = index * timelineStep
  cancelTimelineMotion()
  timelineTarget = offset
  timelineMotionTimer = setTimeout(cancelTimelineMotion, 600)
  if (timelineScroll.value === offset && scrollOffset !== offset) {
    timelineScroll.value = scrollOffset
    await nextTick()
  }
  timelineScroll.value = offset
  selectTime(index)
  showTimelineHint(index)
}

function absorbBackdropDrag() {}

function setFilterDragging(dragging) {
  filterDragging.value = dragging
}

function resetWeatherFilter() {
  filterDraft.value = defaultWeatherFilters(filterDates.value.length)
}

function openWeatherFilter() {
  protectMapControls()
  filterDragging.value = false
  filterDraft.value = weatherFilter.value ? JSON.parse(JSON.stringify(weatherFilter.value)) :
    defaultWeatherFilters(filterDates.value.length)
  weatherFilterOpen.value = true
}

function toggleWeatherType(index) {
  const types = filterDraft.value.types
  filterDraft.value.types = types.includes(index) ? types.filter(value => value !== index) : [...types, index]
}

function closeWeatherFilter() {
  protectMapControls()
  weatherFilterOpen.value = false
}

function applyWeatherFilter() {
  const filter = filterDraft.value
  weatherFilter.value = weatherFilterCount(filter, filterDates.value.length) ? filter : null
  closeWeatherFilter()
  resetFilterSearch()
  moveTimeline(filter.dates[0])
  if (!weatherLoading.value) refreshWeatherMatches()
  renderMarkers()
}

function resetFilterSearch() {
  filterRevision++
  filterSearching.value = false
  filterSearchError.value = ''
  filterAirRows = {}
  extraRows = []
}

function matchingWeatherRows() {
  const filter = weatherFilter.value
  if (!filter) return rows
  const dates = filterDates.value.slice(filter.dates[0], filter.dates[1] + 1)
  const matches = [...rows, ...extraRows].filter(row => !row.pending &&
    weatherMatchesFilter(row.forecast, dates, filter, filterAirRows[row.id], row))
  return viewport ? spaceWeatherMatches(matches, ...viewport) : matches
}

async function refreshWeatherMatches() {
  const filter = weatherFilter.value
  if (!filter || !viewport || moving || searching.value || disposed) return
  const version = ++filterRevision
  const isCurrent = () => version === filterRevision && !disposed && !moving && !searching.value
  const useAir = airFilterEnabled(filter)
  const addAir = async places => {
    if (!useAir || !places.length) return
    try {
      const result = await dailyAirQuality(places)
      if (isCurrent()) Object.assign(filterAirRows, result)
    } catch {
      if (isCurrent()) filterSearchError.value = '部分空气质量数据暂不可用'
    }
  }
  const bounds = viewport
  filterSearching.value = true
  try {
    await addAir(rows)
    if (!isCurrent()) return
    renderMarkers()
    if (cards.value.length >= FILTER_MATCH_TARGET) return
    const candidates = nearbyWeatherCandidates(...bounds, rows.map(row => row.id), FILTER_EXTRA_LIMIT)
    for (let start = 0; start < candidates.length && cards.value.length < FILTER_MATCH_TARGET; start += FILTER_BATCH_SIZE) {
      const batch = candidates.slice(start, start + FILTER_BATCH_SIZE)
      const forecast = await requestCurrentWeather(batch)
      if (!isCurrent()) return
      const loaded = batch.map((place, index) => ({ ...place, ...forecast[index] }))
      await addAir(loaded)
      if (!isCurrent()) return
      extraRows.push(...loaded)
      updateForecastHorizon(loaded, forecastDayCount.value)
      renderMarkers()
    }
  } catch {
    if (isCurrent()) filterSearchError.value = '部分地点天气暂不可用'
  } finally {
    if (isCurrent()) filterSearching.value = false
  }
}

function renderMarkers() {
  const date = timeline.value[selectedTime.value]?.date
  const matches = matchingWeatherRows()
  const extendedDate = selectedTime.value > 10 && preservesOpenMeteoHorizon()
  extendedForecastUnavailable.value = Boolean(extendedDate &&
    [...rows, ...extraRows].some(row => row.forecast?.length && displayForecastDays(row) === 10) &&
    !matches.some(row => row.forecast?.some(day => day.date === date)))
  const nextCards = matches.flatMap(row => {
    const weather = date ? row.forecast?.find(day => day.date === date) : row
    if (extendedDate && !weather) return []
    if (!ids.has(row.id)) ids.set(row.id, ids.size + 1)
    const nameWidth = [...row.name].reduce((total, char) => total + (char.charCodeAt(0) < 128 ? 7 : 12), 0)
    return [{
      id: ids.get(row.id),
      latitude: row.mapLatitude,
      longitude: row.mapLongitude,
      name: row.name,
      destination: row.id.startsWith('destination-'),
      scroll: nameWidth > cardWidth - 28,
      scrollDuration: (nameWidth + 14) / 25,
      icon: weatherIconPath(weather?.weather_code, row.pending, !date && row.isNight),
      daily: Boolean(date),
      temperature: formatTemperature(weather?.temperature_2m),
      high: formatTemperature(weather?.temperature_2m_max),
      low: formatTemperature(weather?.temperature_2m_min),
      precipitation: formatPrecipitationProbability(weather?.weather_code, weather?.precipitation_probability),
    }]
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

function protectMapControls() {
  ignoreCalloutUntil = Date.now() + 300
  if (detailTimer) {
    clearTimeout(detailTimer)
    detailTimer = undefined
    pressedMarker.value = null
  }
}

function locateFromControl() {
  protectMapControls()
  locate()
}

function searchFromControl() {
  protectMapControls()
  openSearch()
}

function selectTimelineFromControl(index) {
  protectMapControls()
  moveTimeline(index)
}

function canOpenWeatherDetails() {
  return !disposed && pageReady.value && !weatherFilterOpen.value && !timelineDragging && Date.now() >= ignoreCalloutUntil
}

function openWeatherDetails(event) {
  if (!canOpenWeatherDetails()) return
  const markerId = Number(event.detail?.markerId)
  const place = [...rows, ...extraRows].find(row => ids.get(row.id) === markerId)
  if (!place || pressedMarker.value !== null) return
  pressedMarker.value = markerId
  const name = encodeURIComponent(place.name)
  const context = place.context ? '&context=' + encodeURIComponent(place.context) : ''
  const heritage = place.heritageId ? '&heritage=' + encodeURIComponent(place.heritageId) : ''
  const scenic = place.id.startsWith('scenic-') ? '&scenic=1' : ''
  const selectedDate = timeline.value[selectedTime.value]?.date
  const date = selectedDate ? '&date=' + encodeURIComponent(selectedDate) : ''
  detailTimer = setTimeout(() => {
    detailTimer = undefined
    if (!canOpenWeatherDetails()) {
      pressedMarker.value = null
      return
    }
    uni.navigateTo({
      url: `/forecast/index?name=${name}&latitude=${place.latitude}&longitude=${place.longitude}${scenic}${heritage}${context}${date}`,
      complete() { pressedMarker.value = null },
    })
  }, 125)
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
      viewport = [region, windowWidth, windowHeight]
      const places = selectNativeWeatherCities(region, scale, windowWidth, windowHeight, destination)
      if (initialWeatherPending && !places.length) {
        const { latitude: mapLatitude, longitude: mapLongitude } = center.value
        places.push({
          id: 'startup-' + mapLatitude + ',' + mapLongitude,
          name: located.value ? '当前位置' : '地图中心',
          mapLatitude, mapLongitude,
          ...weatherCoordinates(mapLatitude, mapLongitude),
        })
      }
      layer.update(places, { force: force === true })
    } catch {
      if (revision !== version) return
      failed.value = true
      weatherError.value = '暂时无法读取地图范围，请重试。'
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
    filterRevision++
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
        filterRevision++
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
    complete() {
      locating.value = false
      scheduleWeather()
    },
  })
}

onShareAppMessage(() => ({ title: 'SkyTrip · 世界天气', path: '/pages/index/index' }))
onShareTimeline(() => ({ title: 'SkyTrip · 世界天气' }))

const stopWeatherRecovery = onWeatherRecovery(() => {
  layer.destroy()
  layer = createMapWeatherLayer()
  resetFilterSearch()
  scheduleWeather(true)
})

onReady(async () => {
  const { windowWidth } = uni.getWindowInfo()
  timelineInset.value = Math.max(0, (windowWidth - 86 - timelineStep) / 2)
  uni.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] })
  await initializeWeatherSession()
  if (disposed) return
  map = uni.createMapContext('weather-map')
  pageReady.value = true
  scheduleWeather()
  locate({ silent: true })
})

function loadOverseasCatalogue() {
  // #ifdef MP-WEIXIN
  return loadOverseasWeatherPlaces(() => require.async('../../forecast/overseas-places.js'))
    .then(() => {
      if (disposed) return
      catalogueFailed.value = false
      if (weatherFilter.value) layer.invalidate()
      scheduleWeather()
    })
    .catch(() => { if (!disposed) catalogueFailed.value = true })
  // #endif
}

function retryWeather() {
  if (catalogueFailed.value) loadOverseasCatalogue()
  scheduleWeather(true)
}

onShow(() => {
  scheduleWeather()
  loadOverseasCatalogue()
})

onUnload(() => {
  disposed = true
  stopWeatherRecovery()
  revision++
  clearTimeout(timer)
  clearTimeout(hintTimer)
  clearTimeout(timelineMotionTimer)
  clearTimeout(detailTimer)
  clearTimeout(timelineSnapTimer)
  layer.destroy()
})
</script>

<style scoped>
.page { position: relative; height: 100vh; background: #f8fafc; }
.map-action::after, .retry-action::after, .timeline-day::after { border: 0; }
.weather-interface-action {
  position: absolute; z-index: 6; left: 16px; top: calc(48px + env(safe-area-inset-top));
  margin: 0; padding: 0 11px; border-radius: 10px; background: #fff;
  color: #234365; font-size: 11px; line-height: 30px; box-shadow: 0 2px 8px #0f172a29;
}
.page-loading {
  position: absolute; z-index: 5; inset: 0; display: flex;
  align-items: center; justify-content: center;
  background: #f8fafc;
}
.page-loading-spinner {
  width: 32px; height: 32px; border: 3px solid #dce8f2;
  border-top-color: #376ea6; border-radius: 50%;
  animation: page-loading-spin .85s linear infinite;
}
@keyframes page-loading-spin { to { transform: rotate(360deg); } }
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
.weather-card { transition: transform 120ms ease-out, background-color 120ms ease-out; }
.weather-card.pressed { transform: scale(.94); background-color: rgba(34, 62, 94, .95); }
.weather-card.destination { border: 2px solid #60a5fa; }
.weather-heading { display: flex; align-items: center; flex: none; height: 14px; }
.weather-name { flex: 1; min-width: 0; height: 14px; overflow: hidden; text-align: center; }
.weather-detail-chevron { flex: none; width: 10px; color: #bfe9ff; font-size: 15px; line-height: 14px; text-align: right; }
.weather-name-text { white-space: nowrap; line-height: 14px; }
.weather-name-text.scrolling {
  display: flex;
  width: max-content;
  animation: weather-name-scroll 5s linear infinite;
  will-change: transform;
}
.scrolling .weather-name-copy { flex: none; padding-right: 14px; }
.weather-details { position: relative; display: flex; flex: 1; width: 100%; min-height: 0; align-items: center; }
.weather-symbol { position: absolute; left: 0; top: 0; bottom: 0; width: 29px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.precipitation-probability { width: 100%; text-align: center; color: #bfe9ff; font-size: 9px; line-height: 9px; white-space: nowrap; }
.weather-icon { flex: none; width: 21px; height: 21px; }
.weather-temperature, .current-temperature { font-size: 14px; font-weight: 600; white-space: nowrap; }
.weather-temperature { display: flex; flex: 1; align-items: center; justify-content: center; }
.current-temperature { display: block; position: absolute; left: 0; top: 50%; width: 100%; height: 20px; margin-top: -10px; line-height: 20px; text-align: center; }
.daily-temperature { margin-left: 29px; font-size: 10px; }
.temperature-range-icon { flex: none; margin: 0 3px; color: #bfe9ff; font-size: 11px; line-height: 14px; }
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
.weather-filter-action { overflow: visible; left: 16px; bottom: calc(64px + env(safe-area-inset-bottom)); }
.weather-filter-action.active { color: #164b82; background: #deeeff; }
.weather-filter-icon { width: 19px; height: 19px; background: currentColor; clip-path: polygon(4% 8%, 96% 8%, 62% 51%, 62% 90%, 38% 76%, 38% 51%); }
.weather-filter-count { position: absolute; top: -5px; right: -5px; width: 15px; height: 15px; line-height: 15px; text-align: center; box-shadow: 0 0 0 2px #fff; border-radius: 50%; color: #fff; background: #215f9b; font-size: 10px; }
.weather-filter-empty { position: absolute; bottom: calc(112px + env(safe-area-inset-bottom)); left: 16px; padding: 5px 10px; border-radius: 12px; background: #fff; color: #334155; font-size: 11px; pointer-events: none; }
.weather-filter-mask { position: absolute; z-index: 4; inset: 0; display: flex; align-items: flex-end; overflow: hidden; }
.weather-filter-backdrop { position: absolute; inset: 0; background: #0f223044; animation: filter-backdrop-in 180ms ease-out both; }
.weather-filter-panel {
  position: relative;
  animation: filter-panel-in 260ms cubic-bezier(.22, .75, .25, 1) both;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 75%;
  padding: 9px 18px calc(12px + env(safe-area-inset-bottom));
  border-radius: 26px 26px 0 0;
  background: #f2f7fc;
  box-shadow: 0 -8px 32px #16344e29;
  box-sizing: border-box;
}
@keyframes filter-backdrop-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes filter-panel-in {
  from { transform: translateY(100%); }
  to { transform: translateY(0); }
}
.filter-grip { flex: none; align-self: center; width: 32px; height: 4px; margin-bottom: 14px; border-radius: 5px; background: #b8c9da; }
.weather-filter-title { color: #173550; font-size: 21px; font-weight: 700; }
.weather-filter-scope { flex: none; margin-top: 5px; color: #50657b; font-size: 12px; line-height: 18px; }
.weather-filter-options { display: flex; gap: 8px; margin-top: 10px; }
.weather-filter-option { margin: 0; padding: 0 12px; border-radius: 11px; background: #eef4fa; color: #344c64; font-size: 13px; line-height: 36px; }
.weather-filter-scroll { flex: 1; height: 0; margin-top: 14px; }
.filter-section { margin-bottom: 9px; padding: 12px; border-radius: 14px; background: #fff; color: #173550; }
.filter-heading { height: 22px; font-size: 14px; font-weight: 650; }
.filter-section .weather-filter-options .weather-filter-option { flex: 1; }
.weather-type-scroll { margin-top: 4px; white-space: nowrap; }
.weather-type-track { display: inline-flex; gap: 7px; }
.weather-type { display: flex; align-items: center; gap: 5px; flex: none; }
.weather-type image { width: 21px; height: 21px; }
.filter-footer { flex: none; }
.filter-footer .weather-filter-option { line-height: 42px; }
.filter-footer .filter-apply { flex: 1; color: #fff; background: #215e93; font-weight: 600; }
.weather-filter-option.active { background: #dbedfc; color: #164b82; box-shadow: inset 0 0 0 1px #93bedf; }
.weather-filter-option::after { border: 0; }
.search-action { right: 16px; bottom: calc(64px + env(safe-area-inset-bottom)); }
.forecast-unavailable { position: absolute; bottom: calc(116px + env(safe-area-inset-bottom)); left: 16px; right: 16px; padding: 8px 10px; border-radius: 10px; color: #334155; background: #fff; text-align: center; font-size: 12px; pointer-events: none; }
.weather-request-error { position: absolute; right: 16px; bottom: calc(155px + env(safe-area-inset-bottom)); max-width: 240px; padding: 6px 9px; border-radius: 9px; background: #fff; color: #334155; font-size: 11px; pointer-events: none; }
.retry-action { right: 16px; bottom: calc(118px + env(safe-area-inset-bottom)); font-size: 12px; border-radius: 10px; }
.forecast-bar {
  position: absolute;
  left: 16px;
  right: 70px;
  bottom: calc(10px + env(safe-area-inset-bottom));
  border-radius: 22px;
  background: linear-gradient(145deg, #fbfdff, #edf3fa);
  box-shadow: 0 3px 12px #1c39532b, inset 0 0 0 1px #ffffffda;
}
.timeline-selection {
  position: absolute;
  top: 6px;
  left: 50%;
  width: 51px;
  height: 32px;
  transform: translateX(-50%);
  border-radius: 16px;
  background: linear-gradient(160deg, #e3f3ff, #c9defa);
  box-shadow: 0 1px 4px #2d5c9120, inset 0 0 0 1px #ffffff9e;
  pointer-events: none;
}
.timeline-hint {
  position: absolute;
  bottom: 50px;
  left: 50%;
  opacity: 0;
  transform: translate(-50%, 4px);
  transition: opacity 160ms ease, transform 160ms ease;
  padding: 4px 8px;
  border-radius: 8px;
  background: rgba(0, 0, 0, .68);
  color: #fff;
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
  pointer-events: none;
}
.timeline-hint.visible { opacity: 1; transform: translate(-50%, 0); }
.forecast-timeline {
  box-sizing: border-box;
  width: 100%;
  height: 44px;
  position: relative;
  border-radius: 22px;
  white-space: nowrap;
}
.forecast-track { display: inline-flex; align-items: center; height: 44px; }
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
  transition: color 150ms ease, transform 150ms ease;
}
.timeline-day.active { transform: scale(1.04); color: #163f73; font-weight: 600; }
.search-icon, .locate-icon { position: relative; box-sizing: border-box; width: 17px; height: 17px; border: 2px solid currentColor; border-radius: 50%; }
.search-icon { margin: 0 4px 4px 0; }
.search-icon::after { position: absolute; right: -5px; bottom: -3px; width: 7px; height: 2px; background: currentColor; transform: rotate(45deg); content: ''; }
.locate-icon { outline: 1px dashed currentColor; outline-offset: 3px; }
.locate-icon::after { position: absolute; inset: 3px; border-radius: 50%; background: currentColor; content: ''; }
@media (prefers-reduced-motion: reduce) {
  .page-loading-spinner { animation: none; }
  .weather-filter-panel, .weather-filter-backdrop { animation: none; }
  .weather-card, .timeline-day, .timeline-hint { transition: none; }
}
</style>
