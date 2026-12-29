import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

const out = process.argv[2] || 'captures'
await mkdir(out, { recursive: true })
const server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false } })
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
  ],
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      console.error(msg.text())
      errors.push(msg.text())
    }
  })
  page.on('pageerror', (err) => {
    console.error(err)
    errors.push(String(err))
  })
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port)
  await page.waitForSelector('body.live canvas', { timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)
  async function snap(file, wait = 1100) {
    await page.waitForTimeout(wait)
    if (errors.length) throw Error(errors[0])
    await page.screenshot({ path: out + '/' + file + '.png' })
    console.log(file)
  }
  async function scroll(fraction) {
    await page.evaluate(
      (f) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f),
      fraction,
    )
  }
  await snap('00_hero_sap')
  await page.getByRole('button', { name: 'Branch', exact: true }).click()
  await page.mouse.move(848, 338, { steps: 8 })
  await snap('01_hero_branched')
  await scroll(0.38)
  await snap('02_transition_sap_to_blood', 2300)
  await scroll(0.56)
  await snap('03_blood_homage', 7500)
  await scroll(0.84)
  await snap('04_return_blood_to_sap', 6800)
  if (!process.env.QUICK) {
    await scroll(0)
    await page.waitForTimeout(1800)
    await page.locator('.valves button').first().click()
    await page.waitForTimeout(800)
    await snap('valve', 100)
    await page.locator('#rewind').click()
    if (await page.locator('[aria-pressed=true]').count()) throw Error('Rewind did not clear the forks')
    await page.waitForTimeout(1200)
    // Bracket complete render callbacks, including every simulation step.
    // Collect asynchronously so query retrieval never stalls the main thread.
    const metrics = await page.evaluate(async () => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const renderer = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const raf = window.requestAnimationFrame.bind(window)
      const times = [],
        gpu = [],
        queries = []
      let frames = 0
      await new Promise((resolve) => {
        window.requestAnimationFrame = (cb) =>
          raf((t) => {
            const q = ext && gl.createQuery()
            if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
            cb(t)
            if (q) {
              gl.endQuery(ext.TIME_ELAPSED_EXT)
              queries.push(q)
              const ready = queries[0]
              if (gl.getQueryParameter(ready, gl.QUERY_RESULT_AVAILABLE)) {
                if (!gl.getParameter(ext.GPU_DISJOINT_EXT))
                  gpu.push(gl.getQueryParameter(ready, gl.QUERY_RESULT) / 1e6)
                gl.deleteQuery(queries.shift())
              }
            }
            times.push(t)
            if (++frames === 121) {
              window.requestAnimationFrame = raf
              resolve()
            }
          })
      })
      const stats = (samples) => {
        const a = samples.toSorted((x, y) => x - y)
        return {
          samples: a.length,
          median: a[Math.floor(a.length * 0.5)],
          p95: a[Math.floor(a.length * 0.95)],
        }
      }
      return {
        renderer,
        fps: 120000 / (times.at(-1) - times[0]),
        frameMs: stats(times.slice(1).map((t, i) => t - times[i])),
        gpuMs: stats(gpu),
        glError: gl.getError(),
      }
    })
    console.log(JSON.stringify(metrics))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    await snap('mobile', 350)
    await scroll(0.56)
    await snap('mobile-blood', 300)
    await scroll(0.84)
    await snap('mobile-return', 300)
    await writeFile(out + '/timing.json', JSON.stringify({ ...metrics, errors }, null, 2))
    if (metrics.glError || errors.length) throw Error('Browser validation failed')
  }
} finally {
  await browser.close()
  await server.close()
}
