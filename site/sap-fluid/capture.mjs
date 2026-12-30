import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { loadFork } from '../../examples/verify-fork-web/loader.mjs'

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
  const text = selector => page.locator(selector).innerText()
  const click = selector => page.locator(selector).click()
  const choose = (selector, index) => page.locator(selector + ' button').nth(index).click()
  const numeric = async selector => (await page.locator(selector).allTextContents()).map(Number)
  async function goto(selector, pad = 40) {
    await page.evaluate(([selector, pad]) => {
      const node = document.querySelector(selector)
      window.scrollBy({ top: node.getBoundingClientRect().top - pad, behavior: 'instant' })
    }, [selector, pad])
  }
  async function prelude(progress) {
    await page.evaluate(p => {
      const distance = document.querySelector('#sap').offsetHeight - document.querySelector('.stage').offsetHeight
      window.scrollTo({ top: distance * p, behavior: 'instant' })
    }, progress)
  }
  async function returnShot(name) {
    await prelude(0.88)
    await page.waitForFunction(() => document.querySelector('#return-copy').style.opacity === '1')
    assert.equal(await page.locator('.stage section:not([inert])').getAttribute('id'), 'return-copy')
    assert.equal(await page.locator('#effects').getAttribute('aria-labelledby'), 'effects-heading')
    // Let the animated flow reach the tips of the lower branches.
    await snap(name, await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches) ? 300 : 6700)
  }
  async function check(state) {
    const sample = await page.evaluate(() => {
      const rects = [...document.querySelectorAll('button,a,input')].filter(node => {
        const r = node.getBoundingClientRect()
        return r.width && r.height && (r.width < 44 || r.height < 44)
      })
      return {
        width: innerWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
        emDashes: document.body.textContent.split('\u2014').length - 1,
        undersized: rects.map(node => node.outerHTML.slice(0, 100)),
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
  async function snap(file, settle = 300) {
    await page.waitForTimeout(settle)
    await check(file)
    await page.screenshot({ path: out + '/' + file + '.png' })
    console.log(file)
  }
  const host = 'http://127.0.0.1:' + server.httpServer.address().port
  await page.goto(host)
  await page.waitForSelector('#sap.live canvas')
  await page.waitForSelector('.ls-scrub button')
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await text('.tools .sound'), 'Sound: Off')
  await snap('00_hero_sap', 1600)
  // Bracket complete render callbacks, including every simulation step.
  // Collect asynchronously so query retrieval never stalls the main thread.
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
  const metrics = await measureHero()
  console.log(JSON.stringify(metrics))
  assert.ok(Math.round(metrics.fps) >= 60)
  assert.equal(metrics.glError, 0)
  await choose('#valves', 0)
  assert.equal(await page.locator('#valves button').first().getAttribute('aria-pressed'), 'true')
  await page.mouse.move(848, 338, { steps: 8 })
  await choose('#valves', 0)
  await click('.tools .sound')
  assert.equal(await text('.tools .sound'), 'Sound: On')
  await click('[href="#blood"]')
  await page.waitForFunction(() => document.querySelector('#lineage').style.opacity === '1')
  await snap('01_blood_homage', 6700)
  await choose('#valves', 2)
  await choose('#valves', 2)
  await returnShot('01b_return_travertine')

  const sources = new Map()
  for (const path of ['effects/choice', 'effects/closed', 'effects/amber', 'verify-fork/lease',
    'verify-fork/deck', 'verify-fork/dungeon', 'durable-workflow/main']) {
    sources.set(path.split('/')[1] + '.blood', (await readFile('../../examples/' + path + '.blood', 'utf8')).split('\n'))
  }
  const rails = []
  async function checkSources(selector) {
    const excerpts = await page.locator(selector + ' figure').evaluateAll(figures => figures.map(figure => {
      const pre = figure.querySelector('pre')
      const code = pre.firstElementChild
      const rows = [...code.children]
      const style = getComputedStyle(code)
      const width = pre.scrollWidth - pre.clientWidth
      pre.scrollLeft = width
      const reachable = pre.scrollLeft === width
      pre.scrollLeft = 0
      return {
        file: pre.ariaLabel.split(' ')[0], first: +rows[0].dataset.n, last: +rows.at(-1).dataset.n,
        text: code.textContent, whiteSpace: style.whiteSpace, overflow: getComputedStyle(pre).overflowX,
        wrapped: rows.filter(row => row.offsetHeight > parseFloat(style.lineHeight) + 1).length,
        viewport: innerWidth, width, reachable,
      }
    }))
    assert.ok(excerpts.length)
    for (const { file, first, last, text, ...measure } of excerpts) {
      assert.equal(text, sources.get(file).slice(first - 1, last).join('\n'), file)
      assert.equal(measure.whiteSpace, 'pre')
      assert.equal(measure.overflow, 'auto')
      assert.ok(measure.reachable)
      assert.equal(measure.wrapped, 0, file)
      if (measure.viewport === 1440) assert.equal(measure.width, 0, file)
      rails.push({ file, first, last, ...measure })
    }
  }
  const waitText = (selector, part) => page.waitForFunction(([s, t]) =>
    document.querySelector(s)?.textContent.includes(t), [selector, part])
  const active = (selector, n) => page.locator(selector + ' .highlight[data-n="' + n + '"]').waitFor()
  async function exercise(prefix) {
    const mobile = prefix === 'mobile'
    async function shot(name, selector, pad = 24, delay = 300) {
      await goto(selector, pad)
      await snap(prefix + '_' + name, delay)
    }
    await checkSources('#effects-code')
    await click('.ef-gem')
    await choose('.ef-levers', 0)
    await choose('.ef-levers', 0)
    assert.equal(await text('.ef-count'), '3 / 3 clones')
    assert.ok(await page.locator('.ef-gem').isDisabled())
    await active('#effects-code', 48)
    await shot('effects_clone', '#effects .bench', 24, 850)
    await choose('.ef-levers', 1)
    assert.equal(await text('.ef-state'), 'k moved')
    await active('#effects-code', 49)
    await click('.ef-reset')
    await choose('.ef-levers', 2)
    assert.match(await text('.ef-locals'), /close\(\).*free\(buf\)/s)
    await active('#effects-code', 47)
    await click('.ef-reset')
    await choose('.ef-levers', 3)
    assert.match(await text('.ef-seal'), /846 B/)
    await active('#effects-code', 15)
    await click('.ef-thaw')
    await active('#effects-code', 19)
    await shot('effects_restore', '#effects .bench', 16, 1250)
    await choose('.ef-levers', 1)
    await click('.ef-thaw')
    assert.match(await text('.ef-message'), /restored k′ resumed with true/)
    await click('.ef-reset')

    await checkSources('#lease-code')
    async function leaseStats(mode, strategy) {
      const report = fork.runScenario(0, mode, strategy)
      const { branches, completed, dedup_hits, decisions } = report.stats
      assert.deepEqual(await numeric('.ls-stats > span:not(.ls-time) b'), [branches, completed, dedup_hits, decisions])
      assert.match(await text('.ls-time'), /Wasm\s*\d+\.\d+ ms/)
      if (mode) assert.ok((await text('.ls-proof')).includes(report.verdict))
      await check(prefix + '-lease-' + mode + '-' + strategy)
    }
    await leaseStats(0, 0)
    await shot('lease', '#lease')
    await click('.ls-replay')
    await waitText('.ls-replay', 'Pause')
    await click('.ls-replay')
    for (const [i, step] of [...sibling.prefix_trace, sibling.prefix_trace.at(-1)].entries()) {
      await choose('.ls-scrub', i)
      assert.equal(await page.locator('.ls-scope').getAttribute('aria-label'), step.state)
    }
    for (const i of [0, 1]) {
      const branch = fork.probeCapsule(0, bytes, i).siblings[0]
      await page.locator('.ls-lever').nth(i).click()
      const result = await page.locator('.ls-result').nth(i).innerText()
      assert.ok(result.toLowerCase().includes(branch.verdict.toLowerCase()))
      assert.ok(result.includes('stored ' + branch.trace.at(-1).lease.stored))
      await active('#lease-code', i ? 90 : 96)
    }
    assert.match(await text('.ls-fork'), /no_stale_write/)
    const waiting = page.waitForEvent('download')
    await click('.ls-download')
    const download = await waiting
    assert.equal(download.suggestedFilename(), 'lease.capsule')
    const file = await download.path()
    assert.deepEqual(await readFile(file), bytes)
    await click('.ls-tamper')
    assert.match(await text('.ls-notice'), /Tampered/)
    await shot('capsule_tamper', '.ls-fork', mobile ? 12 : 135, 600)
    await click('.ls-restore')
    assert.match(await text('.ls-notice'), /Original restored/)
    await choose('.ls-regions', 2)
    const cell = page.locator('.ls-matrix button[tabindex="0"]')
    await cell.press('ArrowRight')
    const byte = Number(await cell.getAttribute('data-at'))
    await cell.click()
    assert.match(await text('.ls-notice'), new RegExp('byte ' + byte + ' .*Tampered'))
    await click('.ls-restore')
    await click('.ls-rock')
    assert.match(await text('.ls-notice'), /Tampered/)
    const picker = page.waitForEvent('filechooser')
    await click('.ls-load')
    await (await picker).setFiles({ name: 'lease.capsule', mimeType: 'application/octet-stream', buffer: bytes })
    await waitText('.ls-notice', 'Loaded 846 B')
    async function drop(buffer) {
      await page.evaluate(data => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([Uint8Array.from(data)], 'lease.capsule'))
        document.querySelector('.ls-plate').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
      }, [...buffer])
    }
    const altered = Buffer.from(bytes)
    altered[Math.floor(bytes.length / 2)] ^= 1
    await drop(altered)
    await waitText('.ls-notice', 'Tampered')
    await drop(bytes)
    await waitText('.ls-notice', 'Loaded 846 B')
    await click('.ls-fenced')
    await leaseStats(1, 0)
    await click('.ls-fold')
    await leaseStats(1, 1)
    await shot('fenced', '#lease', 24, 950)
    await click('.ls-fold')
    await leaseStats(1, 0)
    await click('.ls-unfenced')
    await leaseStats(0, 0)

    await click('#cards-tab')
    await checkSources('#deck-code')
    await choose('.ca-modes', 0)
    const deck = fork.runScenario(1)
    async function combo(report) {
      assert.deepEqual(await page.locator('.ca-plaque').evaluateAll(items =>
        items.map(item => item.getAttribute('aria-label').split('. ')[1].split(',')[0])), report.trace.map(step => step.action))
      assert.equal(await text('.ca-result strong'), report.trace.at(-1).turn.damage + ' damage · ' + report.trace.length + ' plays')
    }
    await combo(deck)
    assert.deepEqual(await page.locator('.ca-name').allTextContents(), deck.hand.map(card => card.name))
    if (mobile) await shot('drivers', '#drivers', 0)
    await shot('combat_bfs', mobile ? '#cards .bench' : '[role=tablist]', 12)
    await click('.ca-play')
    await waitText('.ca-play', 'Pause')
    await click('.ca-play')
    await click('.ca-step')
    await click('.ca-reset')
    for (const [i, { turn }] of deck.trace.entries()) {
      await page.locator('.ca-plaque').nth(i).click()
      assert.equal(await text('.ca-block b'), String(turn.block))
      assert.equal(await text('.ca-strength b'), '+' + turn.strength)
      assert.equal(await text('.ca-health b'), (47 - turn.damage) + ' / 47 HP')
      assert.equal(await text('.ca-energy b'), turn.energy + ' / 5')
    }
    assert.match(await text('.ca-intent'), /Lethal/)
    await page.locator('.ca-card').first().click()
    assert.match(await text('.ca-readout'), /Play 1 /)
    await choose('.ca-modes', 1)
    for (const i of [0, 1]) {
      await choose('.ca-choices', i)
      const probe = fork.probeCapsule(1, Buffer.from(deck.capsule_hex, 'hex'), i + 1)
      await combo(probe.siblings[0])
      assert.equal(await text('.ca-seal b'), 'Rally')
    }
    await shot('combat_branch', '#cards .bench', 16, 950)
    await choose('.ca-modes', 2)
    const slider = page.locator('.ca-slider input')
    for (let w = 1; w <= 16; w++) {
      await slider.press(w === 1 ? 'Home' : 'ArrowRight')
      const report = fork.runScenario(1, 1, 0, w)
      await combo(report)
      assert.equal(Number(await text('.ca-width')), report.width)
      assert.equal(await text('.ca-metric'), report.stats.pruned + ' branches pruned')
      await check(prefix + '-beam-' + w)
    }
    await slider.press('Home')
    for (let i = 0; i < 5; i++) await slider.press('ArrowRight')
    await slider.blur()
    await shot('combat_beam', '#cards .bench', 12)

    await page.locator('#cards-tab').press('ArrowRight')
    assert.equal(await page.locator('#maps-tab').getAttribute('aria-selected'), 'true')
    await checkSources('#dungeon-code')
    async function layouts(report) {
      const labels = await page.locator('.dv-plans button').evaluateAll(nodes => nodes.map(n => n.ariaLabel))
      const sampled = report.seed !== undefined
      assert.deepEqual(labels, report.layouts.map((map, i) =>
        `${sampled ? 'Sample' : 'Layout'} ${i + 1} / ${report.layouts.length}, id ${map.id}, key in room ${map.key} (K)` +
        (sampled ? ', draws ' + map.hits : '')))
      assert.ok((await text('.dv-summary')).includes(report.verdict + ' · ' + report.accepted))
      await check(prefix + '-layouts-' + (report.seed ?? 'all'))
    }
    await choose('.dv-modes', 0)
    const all = fork.runScenario(2)
    await layouts(all)
    assert.equal(all.layouts.length, 32)
    for (const [i, layout] of all.layouts.entries()) {
      await choose('.dv-plans', i)
      assert.equal(await text('.dv-id strong'), `Layout ${i + 1} / ${all.layouts.length}`)
      assert.equal(await text('.dv-id small'), 'id ' + layout.id)
    }
    await choose('.dv-plans', 11)
    await page.mouse.move(1, 1)
    await goto('#maps .bench')
    await waitText('.dv-count', '6/7 rooms reached · Key acquired')
    await shot('dungeon_locked', '#maps .bench')
    await click('.dv-gate')
    await waitText('.dv-count', '7/7 rooms reached · Proved')
    await shot('dungeon_open', '#maps .bench')
    await choose('.dv-modes', 1)
    const seed = page.locator('#dv-seed')
    await seed.fill('2')
    await layouts(fork.runScenario(2, 1, 0, 2))
    await click('[aria-label="Next seed"]')
    await layouts(fork.runScenario(2, 1, 0, 3))
    await click('[aria-label="Previous seed"]')
    await shot('dungeon_sample', '#maps .bench', 12, 1400)
    await click('.dv-random')
    await layouts(fork.runScenario(2, 1, 0, BigInt(await seed.inputValue())))
    await seed.fill('18446744073709551615')
    await layouts(fork.runScenario(2, 1, 0, 0xffff_ffff_ffff_ffffn))
    await seed.fill('18446744073709551616')
    assert.equal(await seed.getAttribute('aria-invalid'), 'true')
    await choose('.dv-modes', 0)

    await click('#workflow-tab')
    for (const [i, label] of ['CLOSED', 'Reopened and approved', 'Keeps writes open', 'Abandoned', 'Try the same approval'].entries()) {
      await choose('.wv-steps', i)
      assert.ok((await text('.wv-vault')).includes(label), label)
      await checkSources('#workflow-code')
      if (i === 2) await shot('workflow_fork', '#workflow .bench', 18, 1250)
    }
    for (const [i, rejection] of ['AlreadyConsumed', 'Tampered'].entries()) {
      await choose('.wv-probes', i)
      assert.equal(await page.locator('.wv-probes output').nth(i).innerText(), rejection)
      await checkSources('#workflow-code')
      await active('#workflow-code', i ? 75 : 59)
    }
    await shot('workflow_rejected', '#workflow .bench', 0, 650)
    if (mobile) await shot('code', '#workflow-code', 12)
    assert.equal(await page.locator('#limits li').count(), 4)
    await shot('limits', '#limits', 0)
  }

  await exercise('desktop')
  await click('footer .sound')
  assert.equal(await text('.tools .sound'), 'Sound: Off')

  await page.setViewportSize({ width: 390, height: 844 })
  await goto('#sap', 0)
  await page.waitForFunction(() => document.querySelector('#opening').style.opacity === '1')
  await page.waitForTimeout(1500)
  const mobile = await measureHero()
  console.log(JSON.stringify(mobile))
  assert.ok(Math.round(mobile.fps) >= 60)
  assert.equal(mobile.glError, 0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('[aria-label="Play motion"]')
  await snap('mobile_hero', 650)
  await click('[href="#lease"]')
  assert.ok(Math.abs((await page.locator('#lease').boundingBox()).y) <= 15)
  await goto('#blood', 0)
  await page.waitForFunction(() => document.querySelector('#lineage').style.opacity === '1')
  await snap('mobile_blood')
  await returnShot('mobile_return')
  await prelude(0.38)
  await page.waitForFunction(() => !document.querySelector('.stage section:not([inert])'))
  assert.equal(await page.locator('.tools').evaluate(node => node.inert), true)
  await check('cascade')
  await exercise('mobile')
  await writeFile(out + '/timing.json', JSON.stringify({ ...metrics, mobile, evidence, rails, errors }, null, 2))
  console.log('Passed', evidence.length, 'browser checks and', rails.length, 'excerpt checks')
} finally {
  await browser.close()
  await server.close()
}
