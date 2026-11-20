import places from '../data/weather-places.json' with { type: 'json' }
import scenicPlaces from '../data/china-weather-scenic.json' with { type: 'json' }
import { project, screenPoint } from './world-projection.mjs'

const NATIVE_DISTRICT_MIN_SCALE = 9
const TAIWAN_DISTRICT_MIN_SCALE = 9
export const NATIVE_WEATHER_CARD_WIDTH = 122
const taiwanMajorCities = new Set(['tw-tpe', 'tw-nwt', 'tw-tao', 'tw-txg', 'tw-tnn', 'tw-khh'])

const parents = new Map(places.filter(row => row[7]).map(row => [row[0], row[7]]))
const districts = places.filter(row => parents.has(row[0]))
const districtFirst = [...districts, ...places.filter(row => !parents.has(row[0]))]
const nativeCityFirst = [
  ...places.filter(row => taiwanMajorCities.has(row[0])),
  ...places.filter(row => !taiwanMajorCities.has(row[0])),
]
const nativeDistrictFirst = [...districts, ...scenicPlaces, ...nativeCityFirst.filter(row => !parents.has(row[0]))]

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

export function selectNativeWeatherCities(region, scale, width, height) {
  const screenPosition = nativeViewportProjection(region, width, height)
  if (!screenPosition) return []
  const cities = [], positions = [], hidden = new Set()
  const showDistricts = scale >= NATIVE_DISTRICT_MIN_SCALE
  for (const [id, name, latitude, longitude, minZoom, , , , nativeCoordinates] of (showDistricts ? nativeDistrictFirst : nativeCityFirst)) {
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
    const { x, y } = position
    const width = NATIVE_WEATHER_CARD_WIDTH + 4
    if (positions.some(p => Math.abs(p.x - x) < (p.width + width) / 2 && Math.abs(p.y - y) < 58)) continue
    positions.push({ x, y, width })
    if (localDistrict) hideAncestors(id, hidden)
    cities.push({ id, name, latitude, longitude, mapLatitude: point.latitude, mapLongitude: point.longitude })
    if (cities.length === 20) break
  }
  return cities
}
