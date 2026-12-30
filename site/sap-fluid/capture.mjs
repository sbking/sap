import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview, runnerImport } from 'vite'
import { loadFork } from '../../examples/verify-fork-web/loader.mjs'

const out = process.argv[2] || 'captures'

async function verifyCamera() {
  const { module: { cameraPose, shots } } = await runnerImport('./src/TravertineScene.ts')
  let maxVelocityJump = 0, minSpeed = Infinity, interiorStops = 0
  const h = 1e-5
  // One-sided derivatives in channel units per unit of progress. Extrapolate
  // to the knot so curvature on either side doesn't count as a velocity jump.
  function velocity(p, step) {
    const at = cameraPose(p), near = cameraPose(p + step), far = cameraPose(p + 2 * step)
    return at.map((x, j) => (4 * near[j] - far[j] - 3 * x) / (2 * step))
  }
  for (const [i, [p, ...pose]] of shots.entries()) {
    assert.deepEqual(cameraPose(p), pose)
    if (i === 0 || i === shots.length - 1) continue
    const left = velocity(p, -h), right = velocity(p, h)
    maxVelocityJump = Math.max(maxVelocityJump, ...left.map((v, j) => Math.abs(v - right[j])))
  }
  for (let i = 1; i < 10000; i++) {
    const p = i / 10000
    const speed = Math.hypot(...velocity(p, h))
    minSpeed = Math.min(minSpeed, speed)
    if (speed < 1e-5) interiorStops++
    const k = shots.findIndex(s => s[0] > p)
    cameraPose(p).forEach((value, j) => {
      const a = shots[k - 1][j + 1], b = shots[k][j + 1]
      assert.ok(value >= Math.min(a, b) - 1e-12 && value <= Math.max(a, b) + 1e-12)
    })
  }
  const curve = { exactPoses: shots.length, interiorSamples: 9999, interiorStops, minSpeed, maxVelocityJump, overshoots: 0 }
  console.log('Camera', curve)
  assert.equal(interiorStops, 0)
  assert.ok(maxVelocityJump < 0.0001)
  return curve
}

const curve = await verifyCamera()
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
  let page
  function onConsole(msg) {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      console.error(msg.text())
      errors.push(msg.text())
    }
  }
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
  for (const path of ['effects/paths', 'verify-fork/lease', 'durable-workflow/main']) {
    const lines = (await readFile('../../examples/' + path + '.blood', 'utf8')).split('\n')
    sources.set(path.split('/')[1] + '.blood', lines)
  }
  const host = 'http://127.0.0.1:' + server.httpServer.address().port
  async function socialCard() {
    const card = await browser.newPage({ viewport: { width: 1200, height: 630 } })
    card.on('console', onConsole)
    card.on('pageerror', err => errors.push(String(err)))
    await card.goto(host)
    await card.waitForSelector('#sap.live canvas')
    const metadata = await card.evaluate(() => ({
      canonical: document.querySelector('link[rel="canonical"]')?.href,
      ...Object.fromEntries([...document.querySelectorAll('meta[property^="og:"],meta[name^="twitter:"]')]
        .map(m => [m.getAttribute('property') ?? m.name, m.content])),
      github: ['#github-corner', '.actions', 'footer'].map(s => document.querySelector(s + ' a[href^="https://github.com/"], a' + s)?.href),
    }))
    const origin = 'https://saplang.com/'
    const title = await card.title()
    assert.ok(metadata['og:description'] && metadata['og:image:alt'])
    assert.deepEqual(metadata, {
      canonical: origin, 'og:type': 'website', 'og:site_name': 'Sap', 'og:url': origin,
      'og:title': title, 'og:description': metadata['og:description'], 'og:image': origin + 'og.png',
      'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': metadata['og:image:alt'],
      'twitter:card': 'summary_large_image', 'twitter:title': title,
      'twitter:description': metadata['og:description'], 'twitter:image': origin + 'og.png',
      github: Array(3).fill('https://github.com/sbking/sap'),
    })
    // Leave only the live wordmark, subtitle and sculpture at sharing size.
    await card.addStyleTag({ content: `
      .tools, .actions, #github-corner, #opening p:not(.subtitle) { display: none }
      #opening h1 { font-size: 164px }
      #opening .subtitle { font-size: 44px; margin: .55em 0 0 }
    ` })
    await card.evaluate(() => document.fonts.ready)
    await card.waitForTimeout(1600)
    const png = await card.screenshot({ path: out + '/og.png' })
    assert.equal(png.readUInt32BE(16), 1200)
    assert.equal(png.readUInt32BE(20), 630)
    assert.equal(await card.evaluate(() => document.querySelector('canvas').getContext('webgl2').getError()), 0)
    await card.close()
    assert.deepEqual(errors, [])
    return metadata
  }
  const metadata = await socialCard()
  const metrics = {}
  const arrivals = {}
  const scroll = {}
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
    assert.equal(excerpts.length, 8)
    assert.deepEqual(excerpts.slice(0, 3).map(r => [r.file, r.first, r.last]), [
      ['paths.blood', 3, 5], ['paths.blood', 7, 12], ['paths.blood', 14, 25],
    ])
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
    page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
    })
    page.on('console', onConsole)
    page.on('pageerror', err => errors.push(String(err)))
    page.setDefaultTimeout(6500)
    await page.goto(host + '/?size=' + device)
    await page.waitForSelector('#sap.live canvas')
    await page.waitForSelector('#probes button')
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), mobile)
    async function snap(name, desktop, portrait = desktop, pad = 24) {
      const state = device + '-' + name
      if (desktop) await goto(mobile ? portrait : desktop, pad)
      await page.waitForTimeout(200)
      await check(state)
      await page.screenshot({ path: out + '/' + state + '.png' })
      console.log(state)
    }
    // Keep the test viewport unchanged while capturing the whole lesson.
    async function spread(name, first, last) {
      const state = device + '-' + name
      const clip = await page.evaluate(([start, end]) => {
        const y = Math.floor(document.querySelector(start).getBoundingClientRect().top + scrollY) - 20
        const bottom = Math.ceil(document.querySelector(end).getBoundingClientRect().bottom + scrollY)
        return { x: 0, y, width: innerWidth, height: bottom - y + 20 }
      }, [first, last])
      await check(state)
      await page.screenshot({ path: out + '/' + state + '.png', fullPage: true, clip })
    }
    async function arrival(id) {
      await page.evaluate(id => {
        document.documentElement.style.scrollBehavior = 'auto'
        location.hash = id
      }, id)
      await page.waitForFunction(id => document.querySelector('#' + id).getBoundingClientRect().top < innerHeight, id)
      await page.evaluate(() => document.documentElement.style.removeProperty('scroll-behavior'))
      await snap('arrival-' + id)
      const bounds = await page.locator('#' + id).evaluate(section => {
        const heading = section.querySelector('h2,h3').getBoundingClientRect()
        const intro = section.querySelector('.walkthrough,p,ul')
        const primer = section.querySelector('.walkthrough,.freeze-primer')
        return {
          top: heading.top, headingEnd: heading.bottom, introTop: intro.getBoundingClientRect().top,
          introEnd: (primer ?? intro).getBoundingClientRect().bottom, hasPrimer: !!primer,
          bench: section.querySelector('.bench')?.getBoundingClientRect().top, height: innerHeight,
        }
      })
      arrivals[device + '-' + id] = bounds
      assert.ok(bounds.top >= 0 && bounds.headingEnd <= bounds.introTop && bounds.introTop < bounds.height, id)
      if (bounds.bench) {
        assert.ok(bounds.introEnd <= bounds.bench, id)
        if (!bounds.hasPrimer) assert.ok(bounds.bench < bounds.height, id)
      }
    }
    async function shot(name, selector) {
      if (selector) await page.waitForFunction(s => document.querySelector(s).style.opacity === '1', selector)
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
    // Observe real Web Audio starts. Compare against the opt-in droplet, with
    // more than one cue cooldown between clicks so silence cannot be debounce.
    await page.evaluate(() => {
      window.starts = []
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.starts.push(this.buffer.duration)
        return start.apply(this, args)
      }
    })
    await click('.tools .sound')
    assert.equal(await text('.tools .sound'), 'Sound: On')
    await page.waitForFunction(() => window.starts.length === 1)
    const plink = await page.evaluate(() => window.starts.pop())
    assert.equal(Math.round(plink * 1000), 130)
    const soundAt = async (x, y) => {
      await page.waitForTimeout(120)
      assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).tagName, [x, y]), 'CANVAS')
      if (mobile) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      return page.evaluate(() => window.starts.splice(0))
    }
    const dry = mobile ? await soundAt(65, 530) : await soundAt(620, 325)
    const liquid = mobile ? await soundAt(112, 477) : await soundAt(790, 266)
    assert.deepEqual(dry, [])
    assert.deepEqual(liquid, [plink])
    await click('[href="#blood"]')
    await shot('01-blood', '#lineage')
    await choose('#valves', 2)
    await choose('#valves', 2)
    await click('#motion')
    assert.equal(await page.locator('#motion').getAttribute('aria-label'), 'Play motion')
    await click('#motion')
    const motion = await page.evaluate(async () => {
      const stage = document.querySelector('.stage')
      const canvas = stage.querySelector('canvas')
      const distance = document.querySelector('#sap').offsetHeight - stage.offsetHeight
      // A resize notification with a stable stage must not reset the backbuffer.
      const observer = new MutationObserver(() => {})
      observer.observe(canvas, { attributeFilter: ['width', 'height'] })
      window.dispatchEvent(new Event('resize'))
      const bufferWrites = observer.takeRecords().length
      observer.disconnect()
      // The lineage opacity follows progress directly. Only the desktop spring
      // should still be catching up on the first frame after a jump.
      window.scrollTo({ top: distance * 0.75, behavior: 'instant' })
      await new Promise(requestAnimationFrame)
      return { bufferWrites, firstFrameOpacity: Number(document.querySelector('#lineage').style.opacity), distance }
    })
    assert.equal(motion.bufferWrites, 0)
    assert.equal(motion.firstFrameOpacity, mobile ? 0 : 1)
    const overlap = []
    for (const p of [0.75, 0.85, 0.95, 1]) {
      await page.evaluate(top => scrollTo({ top, behavior: 'instant' }), motion.distance * p)
      await page.waitForTimeout(650)
      const top = await page.locator('article').evaluate(node => node.getBoundingClientRect().top / innerHeight)
      assert.ok(top > 0 && top < (overlap.at(-1)?.top ?? 1))
      overlap.push({ p, top })
      if (p < 1) await snap('overlap-' + p * 100)
    }
    await shot('02-return')
    assert.ok(await page.locator('.tools').evaluate(node => node.inert && node.style.opacity === '0'))
    await arrival('branch')
    const visiblePills = () => page.locator('.sound').evaluateAll(nodes => nodes.filter(b => {
      const r = b.getBoundingClientRect()
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b
    }).map(b => [b.innerText, getComputedStyle(b).position]))
    const on = await visiblePills()
    assert.deepEqual(on, [['Sound: On', 'fixed']])
    await click('footer .sound')
    const off = await visiblePills()
    assert.deepEqual(off, [])
    await snap('branch-muted')
    const drawing = await page.evaluate(async () => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      const draw = gl.drawElements
      let draws = 0
      gl.drawElements = function (...args) {
        draws++
        return draw.apply(this, args)
      }
      const article = document.querySelector('article')
      const top = article.getBoundingClientRect().top
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame)
      const covered = draws
      scrollBy({ top: -100, behavior: 'instant' })
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      gl.drawElements = draw
      return { top, covered, uncovered: draws - covered }
    })
    assert.ok(drawing.top <= 0 && drawing.covered === 0 && drawing.uncovered > 0, JSON.stringify(drawing))
    scroll[device] = { ...motion, overlap, drawing, dry, liquid, on, off }
    await goto('#branch', 16)
    await verifyCode()
    for (const step of await page.locator('.walkthrough > li').all()) {
      const stacked = await step.evaluate(row => {
        const copy = row.firstElementChild.getBoundingClientRect()
        const code = row.lastElementChild.getBoundingClientRect()
        return code.top >= copy.bottom
      })
      assert.equal(stacked, mobile)
    }
    await spread('branch-primer', '#effects-heading', '.walkthrough')
    await spread('branch-bench', '#branch > h3', '#branch .note')
    assert.equal(await text('#paths .controls span'), '4 / 4')
    assert.equal(await page.locator('#paths .tree button:enabled').count(), 7)
    assert.match(await text('#paths .result'), /Vec<str>.*\s*\["root\/left\/a", "root\/left\/b", "root\/right\/a", "root\/right\/b"\]/)
    if (mobile) {
      for (const pre of await page.locator('#branch pre:visible').all()) {
        await pre.evaluate(async node => {
          const overflow = node.scrollWidth > node.clientWidth
          const first = node.querySelector('[data-n]').dataset.n
          // Only the three-line effect declaration fits the narrow viewport.
          if (overflow !== (node.querySelectorAll('[data-n]').length > 3)) {
            throw Error('Unexpected mobile code width on line ' + first)
          }
          for (const x of [0, node.scrollWidth, 0]) {
            node.scrollLeft = x
            await new Promise(requestAnimationFrame)
            if ((getComputedStyle(node).maskImage !== 'none') !== (overflow && x === 0)) {
              throw Error('Wrong scroll fade on line ' + first)
            }
          }
        })
      }
    }
    await snap('03-start', '#branch .bench')
    for (let i = 1; i <= 4; i++) {
      await choose('#paths .controls', 1)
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
    await choose('#paths .controls', 0)
    assert.equal(await text('#paths .controls span'), '1 / 4')
    await choose('#paths .controls', 2)
    assert.equal(await text('#paths .controls span'), '4 / 4')
    await click('#prune-tab')
    assert.equal(await text('#prune .controls span'), '3 / 3')
    assert.match(await text('#prune .log.good'), /Returned 40/)
    assert.match(await text('#prune .log.bad'), /Unwound[\s\S]*record_pruned\(4\)[\s\S]*finish\(\[4\]\)[\s\S]*Frame freed/)
    await verifyCode()
    if (mobile) await snap('06-prune-code', '#branch .bench')
    for (let i = 1; i <= 3; i++) {
      await choose('#prune .controls', 1)
      assert.deepEqual(await highlighted('#prune'), [[28,29,30], [29,31,39], [29,30,40,41]][i - 1])
      await snap('06-prune-' + i, '#branch .bench', '#prune .execution')
    }
    assert.match(await text('#prune .log.bad'), /record_pruned\(4\)[\s\S]*finish\(\[4\]\)[\s\S]*Frame freed/)
    assert.match(await text('#prune .result'), /40/)
    for (const node of await page.locator('#prune .tree button').all()) await node.click()
    await choose('#prune .controls', 0)
    assert.equal(await text('#prune .controls span'), '1 / 3')
    await choose('#prune .controls', 2)
    assert.equal(await text('#prune .controls span'), '3 / 3')
    await page.locator('#prune-tab').press('ArrowLeft')
    assert.ok(await page.locator('#paths').isVisible())
    await arrival('freeze')
    await spread('freeze', '#freeze h2', '#freeze .note')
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
    await arrival('practice')
    await arrival('lease')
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
    await arrival('workflow')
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
    assert.equal(await text('.tools .sound'), 'Sound: Off')
    await arrival('limits')
    await spread('limits', '#limits h2', '#limits ul')
    await snap('18-footer', 'footer')
    await click('footer .sound')
    assert.equal(await text('.tools .sound'), 'Sound: On')
    await click('footer .sound')
    await click('footer a:first-child')
    await page.waitForFunction(() => scrollY < 5)
    await page.close()
    assert.deepEqual(errors, [])
  }
  await exercise(false)
  await exercise(true)
  await writeFile(out + '/timing.json', JSON.stringify({ curve, scroll, metrics, arrivals, evidence, rails, errors, metadata }, null, 2))
  console.log('Passed', evidence.length, 'browser checks and', rails.length, 'excerpt checks')
} finally {
  await browser.close()
  await server.close()
}
