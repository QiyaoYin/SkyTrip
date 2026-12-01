export class WeatherError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function parseCoordinates(params) {
  for (const key of params.keys()) {
    if (!['latitude', 'longitude'].includes(key)) {
      throw new WeatherError(400, 'INVALID_PARAMETER', `不支持参数 ${key}，仅接受 latitude 和 longitude`)
    }
  }
  const result = {}
  for (const [key, min, max] of [['latitude', -90, 90], ['longitude', -180, 180]]) {
    const values = params.getAll(key)
    const raw = values[0]?.trim()
    // 拒绝空值、多坐标、重复参数、Infinity 和隐式十六进制转换。
    if (values.length !== 1 || !raw || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
      throw new WeatherError(400, 'INVALID_COORDINATES', `${key} 必须是单个有效数字`)
    }
    const value = Number(raw)
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new WeatherError(400, 'INVALID_COORDINATES', `${key} 必须在 ${min} 到 ${max} 之间`)
    }
    result[key] = value
  }
  return result
}
