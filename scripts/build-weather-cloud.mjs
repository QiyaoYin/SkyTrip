import { copyFile, mkdir } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const output = new URL('dist/cloudfunctions/weatherFallback/', root)
const functionSource = new URL('cloudfunctions/weatherFallback/', root)

const files = [
  [new URL('index.js', functionSource), 'index.js'],
  [new URL('package.json', functionSource), 'package.json'],
  [new URL('handler.mjs', functionSource), 'handler.mjs'],
  ...[
    'server/qweather.mjs', 'server/qweather-jwt.mjs', 'server/weather-validation.mjs',
    'src/services/qweather-data.mjs', 'src/utils/weather-precision.mjs',
  ].map(path => [new URL(path, root), path]),
]

await Promise.all(files.map(async ([source, path]) => {
  const target = new URL(path, output)
  await mkdir(new URL('./', target), { recursive: true })
  await copyFile(source, target)
}))
console.log('Cloud function built at dist/cloudfunctions/weatherFallback')
