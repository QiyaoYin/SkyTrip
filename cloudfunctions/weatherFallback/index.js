const handler = import('./handler.mjs')

exports.main = async function main(event) {
  return (await handler).main(event)
}
