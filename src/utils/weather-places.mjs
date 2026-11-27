import { strFromU8, unzlibSync } from 'fflate'
import packedPlaces from '../data/packed-weather-places.json' with { type: 'json' }
import scenicAreas from '../data/china-weather-scenic-areas.json' with { type: 'json' }
import packedOverseas from '../data/overseas-weather-places.json' with { type: 'json' }
import { project, screenPoint } from './world-projection.mjs'

const NATIVE_DISTRICT_MIN_SCALE = 9
const TAIWAN_DISTRICT_MIN_SCALE = 9
export const NATIVE_WEATHER_CARD_WIDTH = 122
const NATIVE_WEATHER_CARD_SPACING = 58
const taiwanMajorCities = new Set(['tw-tpe', 'tw-nwt', 'tw-tao', 'tw-txg', 'tw-tnn', 'tw-khh'])

function unpackPlaces(payload) {
  const bytes = typeof wx !== 'undefined'
    ? new Uint8Array(wx.base64ToArrayBuffer(payload))
    : Uint8Array.from(atob(payload), char => char.charCodeAt(0))
  return JSON.parse(strFromU8(unzlibSync(bytes)))
}

const [basePlaces, scenicPlaces, overseasScenic] = unpackPlaces(packedPlaces)
function readOverseas(payload) {
  const overseas = Object.entries(unpackPlaces(payload)).flatMap(([context, rows]) =>
    rows.map(([id, name, latitude, longitude, zoom]) =>
      [`g${id}`, name, latitude, longitude, zoom, 0, context]))
  return overseas.sort((a, b) => a[4] - b[4])
}

const places = packedOverseas ? [...basePlaces, ...readOverseas(packedOverseas)] : [...basePlaces]
let overseasReady = Boolean(packedOverseas)
let overseasLoading

export function loadOverseasWeatherPlaces(load) {
  if (overseasReady) return Promise.resolve()
  if (!overseasLoading) {
    overseasLoading = Promise.resolve().then(load).then(payload => {
      const rows = readOverseas(payload)
      for (const catalogue of [places, districtFirst, nativeCityFirst, nativeDistrictFirst]) {
        for (const row of rows) catalogue.push(row)
      }
      overseasReady = true
    }).finally(() => { overseasLoading = undefined })
  }
  return overseasLoading
}

const parents = new Map(places.filter(row => row[7]).map(row => [row[0], row[7]]))
const districts = places.filter(row => parents.has(row[0]))
const districtFirst = [...districts, ...places.filter(row => !parents.has(row[0]))]
const nativeCityFirst = [
  ...places.filter(row => taiwanMajorCities.has(row[0])),
  ...places.filter(row => !taiwanMajorCities.has(row[0])),
]
const scenicAreaIds = new Set(scenicAreas.map(row => row[0]))
const scenicParents = new Map([
  ['scenic-zhangjiajie', 'scenic-wulingyuan'],
  ['scenic-wulingyuan-baofeng-lake', 'scenic-wulingyuan'],
  ['scenic-wulingyuan-huanglong-cave', 'scenic-wulingyuan'],
  ['scenic-wulingyuan-xibu-street', 'scenic-wulingyuan'],
  ['scenic-yushan-sanqingshan-fairy-valley', 'scenic-yushan-mount-sanqing'],
  ['scenic-yushan-sanqingshan-pastoral-idyll', 'scenic-yushan-mount-sanqing'],
  ['scenic-yushan-sanqingshan-yulian-waterfalls', 'scenic-yushan-mount-sanqing'],
])
const nativeDistrictFirst = [
  ...scenicAreas,
  ...districts,
  ...scenicPlaces.filter(row => !scenicAreaIds.has(row[0])),
  ...overseasScenic,
  ...nativeCityFirst.filter(row => !parents.has(row[0])),
]

const DISTANT_DISTRICT_KM = 30
const placesById = new Map(places.map(row => [row[0], row]))
const distantDistrictZooms = new Map()
for (const [id, parentId] of parents) {
  if (id.startsWith('tw')) continue
  const [, , latitude, longitude] = placesById.get(id)
  const [, , parentLatitude, parentLongitude, parentZoom] = placesById.get(parentId)
  const radians = Math.PI / 180
  const latitudeArc = Math.sin((latitude - parentLatitude) * radians / 2)
  const longitudeArc = Math.sin((longitude - parentLongitude) * radians / 2)
  const haversine = latitudeArc ** 2 + Math.cos(latitude * radians) *
    Math.cos(parentLatitude * radians) * longitudeArc ** 2
  const distance = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, haversine)))
  if (distance >= DISTANT_DISTRICT_KM) distantDistrictZooms.set(id, parentZoom)
}

function hideAncestors(id, hidden) {
  for (let parent = parents.get(id); parent; parent = parents.get(parent)) hidden.add(parent)
}

export function selectWorldWeatherCities(camera,width,height) {
  const cities=[], occupied=[], hidden = new Set()
  for(const [id,name,latitude,longitude,minZoom,,context] of (camera.zoom >= 7 ? districtFirst : places)) {
    if(camera.zoom<minZoom || hidden.has(id)) continue
    const p=screenPoint(camera,latitude,longitude,width,height)
    if(p.x<0||p.x>width||p.y<0||p.y>height) continue
    const half=Math.max(36,Math.min(110,name.length*6+8))
    const box={l:p.x-half,r:p.x+half,t:p.y-42,b:p.y+27}
    if(occupied.some(b=>box.l<b.r&&box.r>b.l&&box.t<b.b&&box.b>b.t)) continue
    occupied.push(box)
    hideAncestors(id, hidden)
    cities.push({id,name,context,latitude,longitude,mapLatitude:latitude,mapLongitude:longitude})
    if(cities.length>=20) break
  }
  return cities
}

function nativeViewportProjection(region, width, height) {
  const sw = region?.southwest, ne = region?.northeast
  if (!sw || !ne) return null
  const wrap = n => ((n % 360) + 360) % 360
  const span = ne.longitude - sw.longitude
  const longitudeSpan = Math.abs(span) >= 359 ? 360 : wrap(span)
  if (!longitudeSpan || ne.latitude <= sw.latitude) return null
  const { y: north } = project(ne.latitude, 0)
  const { y: south } = project(sw.latitude, 0)
  if (south <= north) return null
  return ({ latitude, longitude }) => {
    const offset = wrap(longitude - sw.longitude)
    if (latitude < sw.latitude || latitude > ne.latitude || offset > longitudeSpan) return null
    return {
      x: offset / longitudeSpan * width,
      y: (project(latitude, 0).y - north) / (south - north) * height,
    }
  }
}

export function selectNativeWeatherCities(region, scale, width, height, destination) {
  const screenPosition = nativeViewportProjection(region, width, height)
  if (!screenPosition) return []
  const cities = [], positions = [], hidden = new Set(), selectedAreas = new Set()
  if (destination) {
    const position = screenPosition({ latitude: destination.mapLatitude, longitude: destination.mapLongitude })
    if (position) {
      positions.push({ ...position, width: NATIVE_WEATHER_CARD_WIDTH + 4 })
      cities.push(destination)
    }
  }
  const showDistricts = scale >= NATIVE_DISTRICT_MIN_SCALE
  for (const [id, name, latitude, longitude, minZoom, , context, , nativeCoordinates, heritageId] of (showDistricts ? nativeDistrictFirst : nativeCityFirst)) {
    if (scale < 5 && parents.has(id)) continue
    const distantZoom = distantDistrictZooms.get(id)
    const localDistrict = parents.has(id) && distantZoom === undefined
    let minimumScale = (distantZoom ?? minZoom) + 2
    if (id.startsWith('tw')) {
      if (localDistrict) minimumScale = TAIWAN_DISTRICT_MIN_SCALE
      else minimumScale = id === 'tw-tpe' ? 5 : taiwanMajorCities.has(id) ? 6 : 8
    } else if (localDistrict) {
      minimumScale = Math.max(minimumScale, NATIVE_DISTRICT_MIN_SCALE)
    }
    if (scale < minimumScale || hidden.has(id)) continue
    const point = nativeCoordinates
      ? { latitude: nativeCoordinates[0], longitude: nativeCoordinates[1] }
      : { latitude, longitude }
    const position = screenPosition(point)
    if (!position) continue
    if (scale < 12 && selectedAreas.has(scenicParents.get(id))) continue
    const { x, y } = position
    const width = NATIVE_WEATHER_CARD_WIDTH + 4
    if (positions.some(p => Math.abs(p.x - x) < (p.width + width) / 2 && Math.abs(p.y - y) < NATIVE_WEATHER_CARD_SPACING)) continue
    positions.push({ x, y, width })
    if (scenicAreaIds.has(id)) selectedAreas.add(id)
    if (localDistrict) hideAncestors(id, hidden)
    cities.push({ id, name, latitude, longitude, context, mapLatitude: point.latitude, mapLongitude: point.longitude, ...(heritageId && { heritageId }) })
    if (cities.length === 20) break
  }
  return cities
}

export function nearbyWeatherCandidates(region, width, height, excluded, limit) {
  const projectPoint = nativeViewportProjection(region, width, height)
  if (!projectPoint || !limit) return []
  const columns = 5, gridRows = 4
  const cells = Array.from({ length: columns * gridRows }, () => [])
  const seen = new Set(excluded)

  for (const catalogue of [nativeCityFirst, scenicAreas, scenicPlaces, overseasScenic]) {
    for (const [id, name, latitude, longitude, minZoom, , context, , nativeCoordinates, heritageId] of catalogue) {
      if (seen.has(id)) continue
      const [mapLatitude, mapLongitude] = nativeCoordinates ?? [latitude, longitude]
      const point = projectPoint({ latitude: mapLatitude, longitude: mapLongitude })
      if (!point) continue
      seen.add(id)
      const column = Math.min(columns - 1, Math.floor(point.x / width * columns))
      const row = Math.min(gridRows - 1, Math.floor(point.y / height * gridRows))
      const cell = cells[row * columns + column]
      cell.push({ id, name, latitude, longitude, context, mapLatitude, mapLongitude, heritageId, minZoom })
    }
  }

  for (const cell of cells) cell.sort((a, b) => a.minZoom - b.minZoom)
  const candidates = []
  for (let rank = 0; candidates.length < limit; rank++) {
    const count = candidates.length
    for (const cell of cells) {
      if (cell[rank]) candidates.push(cell[rank])
      if (candidates.length === limit) break
    }
    if (candidates.length === count) break
  }
  return candidates
}

export function spaceWeatherMatches(matches, region, width, height, limit = 20) {
  const projectPoint = nativeViewportProjection(region, width, height)
  if (!projectPoint) return []
  const positions = []
  const visible = []
  for (const place of matches) {
    const point = projectPoint({ latitude: place.mapLatitude, longitude: place.mapLongitude })
    if (!point || positions.some(other =>
      Math.abs(other.x - point.x) < NATIVE_WEATHER_CARD_WIDTH + 4 &&
      Math.abs(other.y - point.y) < NATIVE_WEATHER_CARD_SPACING)) continue
    positions.push(point)
    visible.push(place)
    if (visible.length >= limit) break
  }
  return visible
}

export function weatherCoordinates(mapLatitude, mapLongitude) {
  let latitude = mapLatitude, longitude = mapLongitude
  const sin = n => Math.sin(n * Math.PI)
  // Invert the same GCJ-02 offset used by scripts/map_coordinates.py.
  for (let i = 0; i < 4; i++) {
    const x = longitude - 105, y = latitude - 35
    const wave = (20 * sin(6 * x) + 20 * sin(2 * x)) * 2 / 3
    const dy = -100 + 2 * x + 3 * y + .2 * y ** 2 + .1 * x * y + .2 * Math.sqrt(Math.abs(x)) + wave
      + (20 * sin(y) + 40 * sin(y / 3) + 160 * sin(y / 12) + 320 * sin(y / 30)) * 2 / 3
    const dx = 300 + x + 2 * y + .1 * x ** 2 + .1 * x * y + .1 * Math.sqrt(Math.abs(x)) + wave
      + (20 * sin(x) + 40 * sin(x / 3) + 150 * sin(x / 12) + 300 * sin(x / 30)) * 2 / 3
    const rad = latitude * Math.PI / 180
    const e = .006693421622965943
    const m = 1 - e * Math.sin(rad) ** 2
    latitude = mapLatitude - dy * 180 / (6378245 * (1 - e) / m ** 1.5 * Math.PI)
    longitude = mapLongitude - dx * 180 / (6378245 / Math.sqrt(m) * Math.cos(rad) * Math.PI)
  }
  return { latitude, longitude }
}
