import { roundWeatherData } from '../utils/weather-precision.mjs'

export const weatherInterfaceTest = import.meta.env?.VITE_WEATHER_INTERFACE_TEST === '1'
const gatewayUrl = (import.meta.env?.VITE_WEATHER_GATEWAY_URL || '').trim()
export const weatherGatewayConfigured = /^https:\/\/[^/?#]+\/[^?#]+$/.test(gatewayUrl)
const cloudEnvironment = (import.meta.env?.VITE_WEATHER_CLOUD_ENV || '').trim()
const cloudConfigured = Boolean(cloudEnvironment)
let cloudInitialized = false

const base = (import.meta.env?.VITE_WEATHER_FALLBACK_BASE_URL || '').trim().replace(/\/+$/, '')
export const weatherFallbackConfigured = weatherGatewayConfigured || cloudConfigured || /^https:\/\/[^/]+/.test(base)

function cloudRequestError(error) {
  const info = error?.errMsg || error?.message || ''
  const code = String(info.match(/(?:errCode|code)\s*[:=]\s*(-?\d+)/i)?.[1] ?? error?.errCode ?? '')
  const suffix = /^-?\d+$/.test(code) ? '（错误码 ' + code + '）' : ''
  if (code === '-601034' || /请先开通云开发/.test(info)) {
    return new Error('当前小程序尚未开通或授权云开发，请用管理员账号在微信开发者工具开通云开发' + suffix)
  }
  if (/非法的?\s*env|invalid[^\n]*env|env[^\n]*not found/i.test(info)) {
    return new Error('微信小程序无法访问该云环境，请检查 AppID 关联及环境 ID' + suffix)
  }
  if (/function[^\n]*not (?:exist|found)|函数不存在/i.test(info)) {
    return new Error('当前云环境找不到 weatherFallback，请确认函数已部署' + suffix)
  }
  if (/denied|permission|unauthori[sz]ed|无权|权限/i.test(info)) {
    return new Error('天气云函数调用被拒绝，请检查云开发调用权限' + suffix)
  }
  if (/timeout|timed out|超时/i.test(info)) return new Error('天气云函数请求超时' + suffix)
  return new Error('无法调用天气云函数，请检查环境关联和函数部署' + suffix)
}

async function requestCloudWeather(payload, count) {
  const cloud = typeof wx === 'undefined' ? null : wx.cloud
  if (!cloud?.callFunction) throw new Error('当前微信版本不支持云开发，请更新微信')
  if (!cloudInitialized) {
    try {
      cloud.init({ env: cloudEnvironment })
      cloudInitialized = true
    } catch (error) {
      throw cloudRequestError(error)
    }
  }
  let timer
  try {
    const { result } = await Promise.race([
      cloud.callFunction({ name: 'weatherFallback', data: payload }).catch(error => {
        throw cloudRequestError(error)
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('天气云函数请求超时')), 35000)
      }),
    ])
    if (Array.isArray(result?.data) && result.data.length === count) return result.data
    throw new Error(result?.error?.message || '天气云函数返回的数据不完整')
  } finally {
    clearTimeout(timer)
  }
}

export function weatherFallback(kind, points, date) {
  const payload = {
    kind,
    latitude: points.map(point => point.latitude).join(','),
    longitude: points.map(point => point.longitude).join(','),
    ...(date && { date }),
  }
  if (!weatherGatewayConfigured && cloudConfigured) return requestCloudWeather(payload, points.length)
  return new Promise((resolve, reject) => {
    if (!weatherFallbackConfigured) {
      reject(new Error('备用天气服务尚未配置'))
      return
    }
    uni.request({
      url: weatherGatewayConfigured ? gatewayUrl : base + '/api/weather/fallback',
      data: payload,
      timeout: 32000,
      success({ statusCode, data }) {
        const rows = Array.isArray(data) ? data : data?.data
        if (statusCode === 200 && Array.isArray(rows) && rows.length === points.length) resolve(rows)
        else if (weatherGatewayConfigured && statusCode === 404) reject(new Error('天气网关路由不存在，请核对路径'))
        else if (weatherGatewayConfigured && [401, 403].includes(statusCode)) {
          reject(new Error('天气网关拒绝访问，请检查该路由的访问权限'))
        }
        else if (statusCode === 404) reject(new Error('备用天气服务未部署或未更新'))
        else reject(new Error(data?.error?.message || '备用天气数据暂不可用'))
      },
      fail({ errMsg } = {}) {
        reject(new Error(/domain|合法域名/i.test(errMsg || '')
          ? '请把备用天气服务的 HTTPS 域名加入 request 合法域名'
          : '无法连接备用天气服务'))
      },
    })
  })
}

export function createWeatherRouting(fallbackConfigured, allowManual = false) {
  let defaultGroup = 0
  let activeGroup = 0
  let revision = 0
  let mode = 'auto'
  let startup
  let probe
  let timer
  let foreground = false
  let checking = false
  const listeners = new Set()

  function scheduleRecovery() {
    clearTimeout(timer)
    if (foreground && probe && mode === 'auto' && activeGroup !== defaultGroup && !checking) {
      timer = setTimeout(checkRecovery, 60000)
    }
  }

  function selectGroup(group) {
    if (group === activeGroup) return
    activeGroup = group
    revision++
    scheduleRecovery()
  }

  async function checkRecovery() {
    if (!probe || checking || activeGroup === defaultGroup || mode !== 'auto') return
    checking = true
    const before = revision
    try {
      await probe(defaultGroup)
      if (foreground && mode === 'auto' && before === revision) {
        selectGroup(defaultGroup)
        for (const listener of listeners) listener()
      }
    } catch { /* Keep the backup group until both default endpoints recover. */ }
    finally {
      checking = false
      scheduleRecovery()
    }
  }

  return {
    startWeatherSession(check, startupTimeout = 2000) {
      if (startup) return startup
      probe = check
      startup = (async () => {
        let deadline
        try {
          await Promise.race([
            check(0, startupTimeout),
            new Promise((_, reject) => {
              deadline = setTimeout(() => reject(new Error('天气接口启动检测超时')), startupTimeout)
            }),
          ])
        } catch {
          if (fallbackConfigured) defaultGroup = activeGroup = 1
        } finally {
          clearTimeout(deadline)
        }
      })()
      return startup
    },

    weatherSessionReady() { return startup },

    preservesOpenMeteoHorizon() { return mode === 'auto' && defaultGroup === 0 && activeGroup === 1 },

    setWeatherForeground(value) {
      foreground = value
      scheduleRecovery()
    },

    onWeatherRecovery(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    setWeatherMode(next) {
      if (allowManual && ['auto', 'open-meteo', 'qweather'].includes(next)) {
        mode = next
        scheduleRecovery()
      }
      return mode
    },

    weatherCacheKey(key) {
      if (mode !== 'auto') return mode + ':' + key
      return activeGroup === 0 && revision === 0 ? key : `group-${activeGroup}-${revision}:${key}`
    },

    async withWeatherFallback(openMeteo, qweather) {
      await startup
      if (mode === 'open-meteo') return roundWeatherData(await openMeteo())
      if (mode === 'qweather') return roundWeatherData(await qweather())
      const requests = [openMeteo, qweather]
      const first = activeGroup
      const before = revision
      try {
        return roundWeatherData(await requests[first]())
      } catch (error) {
        if (!fallbackConfigured) {
          throw new Error(error.message + '，小程序尚未配置备用天气服务', { cause: error })
        }
        try {
          const result = roundWeatherData(await requests[1 - first]())
          if (mode === 'auto' && before === revision && first === defaultGroup) selectGroup(1 - first)
          return result
        } catch (backupError) {
          throw new Error(error.message + '；' + backupError.message, { cause: backupError })
        }
      }
    },
  }
}

export const {
  startWeatherSession, weatherSessionReady, preservesOpenMeteoHorizon, setWeatherForeground, onWeatherRecovery,
  setWeatherMode, weatherCacheKey, withWeatherFallback,
} = createWeatherRouting(weatherFallbackConfigured, weatherInterfaceTest)
