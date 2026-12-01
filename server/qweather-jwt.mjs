import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const defaultPrivateKeyPath = new URL('./qweather-private.pem.local', import.meta.url)
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

export function createQWeatherJWT(env = process.env, now = Date.now) {
  const kid = env.QWEATHER_CREDENTIAL_ID?.trim()
  const iss = env.QWEATHER_DEVELOPER_ID?.trim()
  const sub = env.QWEATHER_PROJECT_ID?.trim()
  if (!kid || !iss || !sub) throw new Error('缺少和风 JWT 凭据 ID、开发者 ID 或项目 ID')
  const encodedKey = env.QWEATHER_PRIVATE_KEY_B64?.trim()
  const pem = encodedKey ? Buffer.from(encodedKey, 'base64') :
    readFileSync(env.QWEATHER_PRIVATE_KEY_PATH?.trim() || defaultPrivateKeyPath)
  const key = createPrivateKey(pem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('和风 JWT 需要 Ed25519 私钥')
  const iat = Math.floor(now() / 1000) - 30
  const exp = iat + 900
  const data = encode({ alg: 'EdDSA', kid }) + '.' + encode({ iss, sub, iat, exp })
  return data + '.' + sign(null, Buffer.from(data), key).toString('base64url')
}
