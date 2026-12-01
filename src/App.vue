<script>
import { initializeWeatherSession } from './services/weather-session.mjs'
import { setWeatherForeground } from './services/weather-fallback.mjs'

export default {
  onLaunch() { initializeWeatherSession() },
  onShow() { setWeatherForeground(true) },
  onHide() { setWeatherForeground(false) },
}
</script>

<style>
page { height: 100%; background: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
button::after { border: none; }
</style>
