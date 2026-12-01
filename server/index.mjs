import { fileURLToPath } from 'node:url'
import { createWeatherServer } from './app.mjs'

try {
  process.loadEnvFile(fileURLToPath(new URL('./qweather.local', import.meta.url)))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '127.0.0.1'
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1–65535 的整数')

const server = createWeatherServer()
server.on('error', error => {
  console.error('[SkyTrip weather] 启动失败:', error.message)
  process.exitCode = 1
})
server.listen(port, host, () => console.log(`SkyTrip weather API listening on http://${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(1), 5000).unref()
  })
}
