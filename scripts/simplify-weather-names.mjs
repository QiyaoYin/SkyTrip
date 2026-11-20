import { readFileSync } from 'node:fs'
import { Converter } from 'opencc-js'

const simplify = Converter({ from: 'tw', to: 'cn' })
// A few regional variants are simplified in two steps (for example, 麼 can pass through 么).
const normalize = name => simplify(simplify(name))
const rows = JSON.parse(readFileSync(0, 'utf8'))
for (const row of rows) {
  row[1] = normalize(row[1])
  if (typeof row[6] === 'string') row[6] = normalize(row[6])
}
process.stdout.write(JSON.stringify(rows) + '\n')
