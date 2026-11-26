import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

function overseasWeatherSubpackage() {
  const source = new URL('./src/data/overseas-weather-places.json', import.meta.url)
  const placeholder = '\0skytrip-overseas-weather-placeholder'
  return {
    name: 'skytrip-overseas-weather-subpackage',
    enforce: 'pre',
    resolveId(id, importer) {
      if (process.env.UNI_PLATFORM === 'mp-weixin' && importer &&
          id === '../data/overseas-weather-places.json') return placeholder
    },
    load(id) {
      if (id === placeholder) return 'export default null'
    },
    generateBundle() {
      if (process.env.UNI_PLATFORM !== 'mp-weixin') return
      this.emitFile({
        type: 'asset',
        fileName: 'forecast/overseas-places.js',
        source: 'module.exports = ' + JSON.stringify(JSON.parse(readFileSync(source, 'utf8'))) + '\n',
      })
    },
  }
}

export default defineConfig({ plugins: [overseasWeatherSubpackage(), uni()] })
