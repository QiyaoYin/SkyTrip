export const MAX_LATITUDE = 85.05112878
export const MIN_ZOOM = 1
export const MAX_ZOOM = 12
const clamp = (n, low, high) => Math.max(low, Math.min(high, n))
export const wrapLongitude = longitude => ((longitude + 180) % 360 + 360) % 360 - 180
export const worldSize = zoom => 256 * 2 ** zoom

export function project(latitude, longitude) {
  const rad = clamp(latitude, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI / 180
  return { x: (longitude + 180) / 360, y: (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 }
}

export function unproject(x, y) {
  return {
    longitude: wrapLongitude(x * 360 - 180),
    latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * clamp(y, 0, 1)))) * 180 / Math.PI,
  }
}

export function screenPoint(camera, latitude, longitude, width, height) {
  const center = project(camera.latitude, camera.longitude)
  const point = project(latitude, longitude)
  const dx = point.x - center.x
  return { x: width / 2 + (dx - Math.round(dx)) * worldSize(camera.zoom), y: height / 2 + (point.y - center.y) * worldSize(camera.zoom) }
}

export function coordinateAt(camera, x, y, width, height) {
  const center = project(camera.latitude, camera.longitude)
  const size = worldSize(camera.zoom)
  return unproject(center.x + (x-width/2)/size, center.y + (y-height/2)/size)
}

export function panCamera(camera, dx, dy) {
  const center=project(camera.latitude,camera.longitude)
  const position=unproject(center.x-dx/worldSize(camera.zoom),center.y-dy/worldSize(camera.zoom))
  return {...position,zoom:camera.zoom}
}

export function zoomAt(camera, zoom, x, y, width, height) {
  const value=clamp(zoom,MIN_ZOOM,MAX_ZOOM)
  const center=project(camera.latitude,camera.longitude)
  const oldSize=worldSize(camera.zoom)
  const newSize=worldSize(value)
  const px=x-width/2, py=y-height/2
  const anchor={x:center.x+px/oldSize,y:center.y+py/oldSize}
  return {...unproject(anchor.x-px/newSize,anchor.y-py/newSize),zoom:value}
}

export function viewport(camera,width,height) {
  const center=project(camera.latitude,camera.longitude)
  const span=width/worldSize(camera.zoom)
  const sw=unproject(center.x-span/2,center.y+height/worldSize(camera.zoom)/2)
  const ne=unproject(center.x+span/2,center.y-height/worldSize(camera.zoom)/2)
  return {
    southwest:span>=1?{...sw,longitude:-180}:sw,
    northeast:span>=1?{...ne,longitude:180}:ne,
  }
}

export function visibleWorldCopies(centerX,width,zoom) {
  const half=width/worldSize(zoom)/2
  const result=[]
  for(let copy=Math.floor(centerX-half);copy<=Math.floor(centerX+half);copy++) result.push(copy)
  return result
}
