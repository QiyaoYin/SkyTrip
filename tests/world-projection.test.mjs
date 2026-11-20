import test from 'node:test'
import assert from 'node:assert/strict'
import { project, unproject, panCamera, screenPoint, coordinateAt, zoomAt, viewport, worldSize, MIN_ZOOM, MAX_ZOOM } from '../src/utils/world-projection.mjs'

const near=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} ≠ ${expected}`)

test('WGS-84 coordinates round trip through Web Mercator',()=>{
  for(const [latitude,longitude] of [[31.23,121.47],[51.5,-0.1],[-33.86,151.2],[0,-179.99]]){
    const p=project(latitude,longitude),result=unproject(p.x,p.y)
    near(result.latitude,latitude);near(result.longitude,longitude)
  }
})

test('horizontal dragging crosses the date line continuously and never clamps to an edge',()=>{
  const start={latitude:20,longitude:179,zoom:3}
  const before=screenPoint(start,20,-179,390,700)
  const next=panCamera(start,-30,0)
  assert.ok(next.longitude<0)
  const after=screenPoint(next,20,-179,390,700)
  near(after.x,before.x-30)
  for(const direction of [-1,1]){
    const camera=panCamera(start,direction*worldSize(start.zoom)*20,0)
    near(camera.longitude,start.longitude);near(camera.latitude,start.latitude)
  }
})

test('pinch zoom preserves the geographic point under its focal point',()=>{
  const start={latitude:31,longitude:121,zoom:4.25}
  const before=coordinateAt(start,90,210,390,700)
  const zoomed=zoomAt(start,5.75,90,210,390,700)
  const after=coordinateAt(zoomed,90,210,390,700)
  near(before.latitude,after.latitude);near(before.longitude,after.longitude)
  near(zoomed.zoom,5.75)
  assert.equal(zoomAt(start,100,90,210,390,700).zoom,MAX_ZOOM)
  assert.equal(zoomAt(start,-100,90,210,390,700).zoom,MIN_ZOOM)
})

test('viewports across the date line retain wrapped bounds and global views cover 360 degrees',()=>{
  const crossing=viewport({latitude:0,longitude:179,zoom:3},390,700)
  assert.ok(crossing.southwest.longitude>crossing.northeast.longitude)
  const global=viewport({latitude:0,longitude:0,zoom:1},1200,700)
  assert.equal(global.southwest.longitude,-180)
  assert.equal(global.northeast.longitude,180)
})
