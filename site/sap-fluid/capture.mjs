import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { loadFork } from '../../examples/verify-fork-web/loader.mjs'

const out = process.argv[2] || 'captures'
for (const file of ['index.html', ...(await readdir('src', { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile()).map(entry => entry.parentPath + '/' + entry.name)]) {
  assert.ok(!(await readFile(file, 'utf8')).includes('\u2014'), file)
}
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
  page.setDefaultTimeout(6500)
  const bytes = await readFile('public/wasm/lease.capsule')
  const wasm = await readFile('public/wasm/sap_fork.wasm')
  assert.equal(bytes.length, 846)
  assert.equal(wasm.length, 497674)
  const fork = await loadFork(wasm)
  assert.deepEqual(Buffer.from(fork.runScenario(0).capsule_hex, 'hex'), bytes)
  const sibling = fork.probeCapsule(0, bytes)
  assert.equal(sibling.valid, true)

  const evidence = []
  const measureHero = () => page.evaluate(async () => {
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

  const sources = new Map()
  for (const path of ['effects/site_snippets_tests', 'verify-fork/lease', 'durable-workflow/main']) {
    const lines = (await readFile('../../examples/' + path + '.blood', 'utf8')).split('\n')
    sources.set(path.split('/')[1] + '.blood', lines)
  }
  const host = 'http://127.0.0.1:' + server.httpServer.address().port
  const metrics = {}
  const rails = []
  const click = selector => page.locator(selector).click()
  const choose = (selector, i) => page.locator(selector + ' button').nth(i).click()
  const text = selector => page.locator(selector).innerText()
  const highlighted = async selector => page.locator(selector + ' .highlight:visible')
    .evaluateAll(rows => rows.map(row => Number(row.dataset.n)))
  async function goto(selector, pad = 20) {
    await page.locator(selector).evaluate((node, top) => {
      window.scrollBy({ top: node.getBoundingClientRect().top - top, behavior: 'instant' })
    }, pad)
  }
  async function check(state) {
    const sample = await page.evaluate(() => {
      const targets = [...document.querySelectorAll('button, a, input, summary')]
        .filter(node => node.checkVisibility()).map(node => {
          const { width, height } = node.getBoundingClientRect()
          return { width, height, name: node.textContent.trim().slice(0, 36) }
        })
      return {
        width: innerWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
        emDashes: document.body.textContent.split('\u2014').length - 1,
        undersized: targets.filter(t => t.width < 44 || t.height < 44),
        minTarget: Math.min(...targets.map(t => Math.min(t.width, t.height))),
        glError: document.querySelector('canvas').getContext('webgl2').getError(),
      }
    })
    evidence.push({ state, ...sample })
    assert.equal(sample.overflow, 0, state)
    assert.equal(sample.emDashes, 0, state)
    assert.equal(sample.glError, 0, state)
    assert.deepEqual(sample.undersized, [], state)
    assert.deepEqual(errors, [])
  }
  async function verifyCode() {
    const excerpts = await page.locator('.source figure:visible').evaluateAll(figures => figures.map(figure => {
      const pre = figure.querySelector('pre')
      const code = pre.firstElementChild
      const rows = [...code.children]
      const style = getComputedStyle(code)
      const overflow = pre.scrollWidth - pre.clientWidth
      return {
        file: pre.ariaLabel, first: +rows[0].dataset.n, last: +rows.at(-1).dataset.n,
        raw: code.textContent, whiteSpace: style.whiteSpace, font: style.fontFamily, overflow,
        wrapped: rows.filter(row => row.offsetHeight > parseFloat(style.lineHeight) + 1).length,
        width: innerWidth, numbered: rows.every((row, i) => +row.dataset.n === +rows[0].dataset.n + i),
      }
    }))
    assert.equal(excerpts.length, 5)
    for (const { raw, ...r } of excerpts) {
      assert.equal(raw, sources.get(r.file).slice(r.first - 1, r.last).join('\n'))
      assert.ok(r.numbered)
      assert.match(r.font, /OpenMono Cond/)
      assert.equal(r.whiteSpace, 'pre')
      assert.equal(r.wrapped, 0)
      if (r.width === 1440) assert.equal(r.overflow, 0, r.file + ' line ' + r.first)
      if (!rails.some(row => row.width === r.width && row.file === r.file &&
        row.first === r.first && row.last === r.last)) rails.push(r)
    }
  }
  async function exercise(mobile) {
    const device = mobile ? 'mobile' : 'desktop'
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 })
    await page.goto(host + '/?size=' + device)
    await page.waitForSelector('#sap.live canvas')
    await page.waitForSelector('#probes button')
    await page.evaluate(() => document.fonts.ready)
    async function snap(name, desktop, portrait = desktop, pad = 24) {
      const state = device + '-' + name
      if (desktop) await goto(mobile ? portrait : desktop, pad)
      await page.waitForTimeout(200)
      await check(state)
      await page.screenshot({ path: out + '/' + state + '.png' })
      console.log(state)
    }
    async function shot(name, selector) {
      await page.waitForFunction(s => document.querySelector(s).style.opacity === '1', selector)
      await page.waitForTimeout(name === '00-hero' ? 1500 : 4400)
      const timing = await measureHero()
      console.log(name, timing.fps)
      metrics[device + '-' + name] = timing
      assert.equal(timing.glError, 0)
      assert.ok(Math.round(timing.fps) >= 60)
      await snap(name)
    }
    assert.equal(await text('.tools .sound'), 'Sound: Off')
    await shot('00-hero', '#opening')
    await choose('#valves', 0)
    assert.equal(await page.locator('#valves button').first().getAttribute('aria-pressed'), 'true')
    await choose('#valves', 0)
    await click('.tools .sound')
    assert.equal(await text('.tools .sound'), 'Sound: On')
    await click('[href="#blood"]')
    await shot('01-blood', '#lineage')
    await choose('#valves', 2)
    await choose('#valves', 2)
    await page.evaluate(() => {
      const distance = document.querySelector('#sap').offsetHeight - document.querySelector('.stage').offsetHeight
      window.scrollTo({ top: distance * .88, behavior: 'instant' })
    })
    await shot('02-return', '#return-copy')
    await click('#motion')
    assert.equal(await page.locator('#motion').getAttribute('aria-label'), 'Play motion')
    await click('#motion')
    await goto('#branch .bench')
    await verifyCode()
    if (mobile) {
      const pre = page.locator('#paths pre')
      await pre.evaluate(node => node.scrollLeft = node.scrollWidth)
      await page.waitForFunction(() => !document.querySelector('#paths pre').classList.contains('continues'))
      await pre.evaluate(node => node.scrollLeft = 0)
      await page.waitForFunction(() => document.querySelector('#paths pre').classList.contains('continues'))
    }
    await snap('03-start', '#branch .bench')
    for (let i = 1; i <= 4; i++) {
      await choose('#paths .controls', 0)
      assert.equal(await text('#paths .controls span'), i + ' / 4')
      assert.deepEqual(await highlighted('#paths'), [[8], [9,19,20,21], [10,19,20,21], [18,22]][i - 1])
      assert.equal(await page.locator('#paths .tree button:enabled').count(), [0, 1, 3, 7, 7][i])
      await snap('04-paths-' + i, '#branch .bench', '#paths .execution')
    }
    assert.match(await text('#paths .result'), /"root\/left\/a", "root\/left\/b", "root\/right\/a", "root\/right\/b"/)
    for (const node of await page.locator('#paths .tree button').all()) {
      await node.click()
      const path = await node.getAttribute('data-path')
      assert.equal(await text('#paths .readout'), 'path = "' + path + '"')
      const shot = /\/(left|a)$/.test(path) ? 20 : 21
      assert.deepEqual(await highlighted('#paths'), path === 'root' ? [8] : [7 + path.split('/').length, shot])
    }
    await snap('05-focus', '#branch .bench', '#paths .execution')
    await choose('#paths .controls', 2)
    await choose('#paths .controls', 1)
    assert.equal(await text('#paths .controls span'), '4 / 4')
    await click('#prune-tab')
    await verifyCode()
    if (mobile) await snap('06-prune-code', '#branch .bench')
    for (let i = 1; i <= 3; i++) {
      await choose('#prune .controls', 0)
      assert.deepEqual(await highlighted('#prune'), [[28,29,30], [29,31,39], [29,30,40,41]][i - 1])
      await snap('06-prune-' + i, '#branch .bench', '#prune .execution')
    }
    assert.match(await text('#prune .log.bad'), /record_pruned\(4\)[\s\S]*finish\(\[4\]\)[\s\S]*Frame freed/)
    assert.match(await text('#prune .result'), /40/)
    for (const node of await page.locator('#prune .tree button').all()) await node.click()
    await choose('#prune .controls', 2)
    await choose('#prune .controls', 1)
    await page.locator('#prune-tab').press('ArrowLeft')
    assert.ok(await page.locator('#paths').isVisible())
    if (mobile) await snap('07-freeze-code', '#freeze')
    for (const [i, stage] of ['suspended', 'sealed', 'tamper', 'restored'].entries()) {
      if (i === 3) {
        await choose('#pipeline', 2)
        assert.match(await text('#seal'), /verified/)
      }
      await choose('#pipeline', i)
      assert.deepEqual(await highlighted('#freeze'), [[52,53,54,55,56], [66], [67], [67,68,69,70]][i])
      if (i === 2) {
        assert.match(await text('#seal'), /ContCodecError.Unauthenticated/)
        assert.ok(await page.locator('#pipeline button').last().isDisabled())
      }
      await snap('07-' + i + '-' + stage, '#freeze .bench', '#pipeline')
    }
    await snap('08-practice', '#practice')
    assert.match(await text('#stats'), /^49 branches · 8 folded/)
    if (mobile) await snap('08-lease-code', '#lease .bench')
    assert.equal(await page.locator('#inspector').getAttribute('open'), null)
    for (let i = 0; i < 6; i++) {
      await choose('#events', i)
      assert.equal(await page.locator('#events [aria-pressed=true] span').innerText(), String(i + 1))
    }
    await snap('09-frozen', '#lease .bench', '#schedule')
    for (let i = 0; i < 2; i++) {
      await choose('#probes', i)
      const verdict = await text('#outcome')
      assert.match(verdict, i ? /Safe[\s\S]*Token 2 kept/ : /VIOLATED: no_stale_write[\s\S]*Token 1 overwrote token 2/)
      await snap(i ? '11-safe' : '10-violation', '#lease .bench', '#schedule')
    }
    await click('#inspector summary')
    await page.waitForSelector('#matrix button')
    assert.equal(await page.locator('#matrix button').count(), 846)
    await snap('12-inspect', '#inspector')
    for (let i = 0; i < 4; i++) await choose('#regions', i)
    await choose('#regions', 1)
    await click('#flip-byte')
    assert.match(await text('#inspection'), /Tampered/)
    await snap('13-tamper', '#inspector')
    await click('#flip-byte')
    await click('#matrix [tabindex="0"]')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    assert.match(await text('#inspection'), /Tampered/)
    const pending = page.waitForEvent('download')
    await click('#download')
    const file = await pending
    assert.deepEqual(await readFile(await file.path()), bytes)
    const corrupt = Buffer.from(bytes)
    corrupt[160] ^= 1
    for (const [buffer, status] of [[corrupt, 'File rejected'], [bytes, 'Loaded 846 bytes']]) {
      const choosing = page.waitForEvent('filechooser')
      await click('#upload')
      await (await choosing).setFiles({ name: 'lease.capsule', mimeType: 'application/octet-stream', buffer })
      await page.waitForFunction(s => document.querySelector('#inspection').textContent.includes(s), status)
    }
    await click('#inspector summary')
    await choose('#modes', 1)
    await verifyCode()
    assert.equal(await text('#proof h4'), 'Proved: 178 schedules, 0 violations')
    for (let i = 0; i < 2; i++) {
      if (i) await click('#fold')
      const report = fork.runScenario(0, 1, 1 - i)
      assert.deepEqual(await page.locator('meter').evaluateAll(ms => ms.map(m => [m.value, m.max])),
        report.reach.map(row => [row.true_hits, row.hits]))
      await snap(i ? '15-folded' : '14-proved', '#lease .bench', '#schedule')
    }
    await click('#fold')
    await choose('#modes', 0)
    for (let i = 0; i < 6; i++) {
      await choose('#timeline', i)
      assert.deepEqual(await highlighted('#workflow'), [
        [9,28], [10,11,38], [11,12,13,15,16,42,43], [15,16,44], [15,16,56,59], [15,16,72,75],
      ][i])
      await verifyCode()
      if (mobile && [0,4,5].includes(i)) await snap('16-code-' + i, '#workflow .bench')
      await snap('16-workflow-' + i, '#workflow .bench', '#timeline')
    }
    assert.match(await text('#guards'), /AlreadyConsumed[\s\S]*Tampered/)
    assert.equal(await page.locator('#limits li').count(), 4)
    await click('footer .sound')
    assert.equal(await text('.tools .sound'), 'Sound: Off')
    await snap('17-limits', '#limits', '#limits', 0)
    if (mobile) await snap('18-footer', 'footer')
    await click('footer a:first-child')
    await page.waitForFunction(() => scrollY < 5)
  }
  await exercise(false)
  await exercise(true)
  await writeFile(out + '/timing.json', JSON.stringify({ metrics, evidence, rails, errors }, null, 2))
  console.log('Passed', evidence.length, 'browser checks and', rails.length, 'excerpt checks')
} finally {
  await browser.close()
  await server.close()
}
