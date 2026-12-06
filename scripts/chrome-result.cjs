const { spawn } = require('node:child_process')
const { once } = require('node:events')

// Chrome clamps --window-size below 500px on some platforms. Use its debugging pipe
// to set the actual CSS viewport, without adding a browser-driver dependency.
async function readBrowserResult ({ chrome, profile, url, width, height }) {
  const child = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-pipe',
    `--user-data-dir=${profile}`
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  let sequence = 0
  let buffer = ''
  const pending = new Map()
  child.stdio[4].setEncoding('utf8')
  child.stdio[4].on('data', chunk => {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      const handler = pending.get(message.id)
      if (handler) {
        pending.delete(message.id)
        if (message.error) handler.reject(new Error(message.error.message))
        else handler.resolve(message.result)
      }
    }
  })
  const fail = error => {
    for (const handler of pending.values()) handler.reject(error)
    pending.clear()
  }
  child.on('error', fail)
  child.stdio[3].on('error', fail)
  child.on('exit', code => fail(new Error(`Chrome exited before responding: ${code}`)))
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
  })
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    await send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false
    }, sessionId)
    await send('Page.navigate', { url }, sessionId)
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const { result } = await send('Runtime.evaluate', {
        expression: 'document.querySelector("#result")?.textContent || ""',
        returnByValue: true
      }, sessionId)
      if (result.value) return JSON.parse(result.value)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error('Browser fixture did not report results')
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      const forceClose = setTimeout(() => child.kill('SIGKILL'), 1500)
      try {
        await exited
      } finally {
        clearTimeout(forceClose)
      }
    }
  }
}

module.exports = { readBrowserResult }
