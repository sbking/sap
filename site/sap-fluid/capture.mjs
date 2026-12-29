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
  const choose = (id, index) => page.locator('#' + id + ' button').nth(index).click()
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
        emDashes: document.body.innerText.split('\u2014').length - 1,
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
  await page.waitForSelector('#timeline button')
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await text('.tools .sound'), 'Sound: Off')
  await snap('00_hero_sap', 1600)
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
  assert.equal(metrics.glError, 0)
  await choose('valves', 0)
  assert.equal(await page.locator('#valves button').first().getAttribute('aria-pressed'), 'true')
  await page.mouse.move(848, 338, { steps: 8 })
  await choose('valves', 0)
  await click('.tools .sound')
  assert.equal(await text('.tools .sound'), 'Sound: On')
  await click('[href="#blood"]')
  await page.waitForFunction(() => document.querySelector('#lineage').style.opacity === '1')
  await snap('01_blood_homage', 6700)
  await choose('valves', 2)
  await choose('valves', 2)
  await returnShot('01b_return_travertine')
  await goto('#effects', 0)
  await snap('02_multishot_explainer', 600)
  for (const [i, word] of ['clone', 'consumed', 'cleanup', 'HMAC-SHA256'].entries()) {
    await choose('operations', i)
    assert.ok((await text('#tree')).includes(word))
  }

  async function leaseStats(mode, strategy) {
    const result = fork.runScenario(0, mode, strategy)
    assert.ok((await text('#search')).includes(result.verdict))
    const { branches, completed, dedup_hits, decisions } = result.stats
    assert.deepEqual(await numeric('#search dd'), [branches, completed, dedup_hits, decisions])
    assert.match(await text('#search'), /WebAssembly · \d+\.\d+ ms/)
    await check('lease-' + mode + '-' + strategy)
  }
  await goto('#lease', 32)
  await leaseStats(0, 0)
  await snap('03_lease_workbench')
  await choose('protocol', 1)
  await leaseStats(1, 0)
  await click('#fold')
  await leaseStats(1, 1)
  await click('#fold')
  await leaseStats(1, 0)
  await choose('protocol', 0)
  await leaseStats(0, 0)
  for (const [i, step] of [...sibling.prefix_trace, sibling.prefix_trace.at(-1)].entries()) {
    await choose('timeline', i)
    const { a, b, active, stored } = step.lease
    assert.deepEqual(await numeric('#tokens dd'), [a, b, active, stored])
  }
  const waiting = page.waitForEvent('download')
  await click('#exchange a')
  const download = await waiting
  assert.equal(download.suggestedFilename(), 'lease.capsule')
  const file = await download.path()
  assert.deepEqual(await readFile(file), bytes)
  const picker = page.waitForEvent('filechooser')
  await click('#load')
  await (await picker).setFiles({ name: 'lease.capsule', mimeType: 'application/octet-stream', buffer: await readFile(file) })
  await page.waitForFunction(() => document.querySelector('#integrity').textContent.includes('Loaded 846 B'))
  async function drop(buffer) {
    await page.evaluate(data => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(data)], 'lease.capsule'))
      document.querySelector('#exchange').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
    }, [...buffer])
  }
  const altered = Buffer.from(bytes)
  altered[Math.floor(bytes.length / 2)] ^= 1
  const rejection = fork.probeCapsule(0, altered)
  assert.equal(rejection.error, 'Tampered')
  await drop(altered)
  await page.waitForFunction(() => document.querySelector('#integrity').textContent.includes('Tampered'))
  await drop(bytes)
  await page.waitForFunction(() => document.querySelector('#integrity').textContent.includes('Loaded 846 B'))
  for (const [i, id] of ['write', 'cancel'].entries()) {
    await click('#' + id)
    const answer = sibling.siblings[i]
    const result = await text('#' + id + '-result')
    assert.ok(result.includes(answer.verdict) && result.includes(answer.stats.decisions + ' decision'))
    assert.ok(result.includes('stored ' + answer.trace.at(-1).lease.stored))
  }
  assert.match(await text('#write-result'), /Violated: no_stale_write/)
  assert.match(await text('#cancel-result'), /Proved/)
  assert.match(await text('#write-result'), /Stale token 1 overwrote newer token 2\./)
  assert.match(await text('#cancel-result'), /A cancelled; newer token 2 stayed safe\./)
  await click('#tamper')
  assert.ok((await text('#integrity')).includes(rejection.error))
  await snap('04_lease_tamper_and_sibling')
  await click('#write')
  assert.match(await text('#write-result'), /Violated/)

  await goto('[role=tablist]')
  async function turns(report) {
    const rows = await page.locator('#turns tbody tr').evaluateAll(rows =>
      rows.map(row => [...row.cells].map((c, i) => i ? c.innerText : c.querySelector('b').innerText)))
    assert.deepEqual(rows, report.trace.map(({ action, turn }, i) =>
      [i + 1 + '. ' + action, turn.energy, turn.block, turn.strength, turn.damage].map(String)))
    const hand = report.hand ?? deck.hand
    assert.deepEqual(await page.locator('.hand b').allTextContents(), hand.map(card => card.name))
    assert.deepEqual(await page.locator('.hand span').allTextContents(), hand.map(card => card.cost + 'E'))
    assert.match(await text('.goal'), report.width ? /110 HP in 10 energy/ : /47 dmg in 5 energy/)
    const effects = await page.locator('#turns td small').allTextContents()
    for (const [i, step] of report.trace.entries()) {
      const dealt = step.turn.damage - (report.trace[i - 1]?.turn.damage ?? 0)
      if (dealt) assert.ok(effects[i].includes('+' + dealt + ' dmg'))
    }
  }
  const deck = fork.runScenario(1)
  await choose('combat', 0)
  await turns(deck)
  assert.deepEqual(await page.locator('#turns td small').allTextContents(),
    ['+4 str', '+8 dmg, vuln', '+12 dmg, +8 blk (survives 8 hit)', '+27 dmg (lethal)'])
  await snap('05_tab_deck_bfs')
  await choose('combat', 1)
  for (const i of [0, 1]) {
    await choose('rally', i)
    const probe = fork.probeCapsule(1, Buffer.from(deck.capsule_hex, 'hex'), i + 1)
    await turns(probe.siblings[0])
    await check('rally-' + i)
  }
  await choose('combat', 2)
  const slider = page.locator('#width')
  for (let w = 1; w <= 16; w++) {
    await slider.press(w === 1 ? 'Home' : 'ArrowRight')
    const report = fork.runScenario(1, 1, 0, w)
    await turns(report)
    assert.equal(Number(await text('#beam output')), report.width)
    assert.ok((await text('#turns')).includes(report.stats.pruned + ' pruned cuts'))
    await check('beam-' + w)
  }
  await slider.press('Home')
  for (let i = 0; i < 5; i++) await slider.press('ArrowRight')
  await slider.blur()
  await goto('#cards .bench', 24)
  await snap('05_tab_deck_beam')
  await page.locator('#cards-tab').press('ArrowRight')
  assert.equal(await page.locator('#maps-tab').getAttribute('aria-selected'), 'true')
  await page.locator('#maps-tab').press('Enter')
  async function maps(report) {
    const ids = await page.locator('#plans button').evaluateAll(nodes => nodes.map(n => n.ariaLabel))
    assert.deepEqual(ids, report.layouts.map(layout => 'Layout ' + layout.id))
    assert.ok((await text('#draws')).includes(report.verdict + ' · ' + report.accepted))
    if (report.seed) assert.ok((await text('#draws')).includes('Seed ' + report.seed + ' · ' + report.rejected))
    await check('maps-' + (report.seed ?? 'all'))
  }
  const all = fork.runScenario(2)
  await maps(all)
  assert.equal(all.layouts.length, 32)
  for (const [i, layout] of all.layouts.entries()) {
    await choose('plans', i)
    const display = await text('#inspect')
    assert.ok(display.includes('Layout ' + layout.id) && display.includes('Key in room ' + layout.key))
    assert.ok(display.includes('Locked · 6/7') && display.includes('Unlocked · 7/7'))
  }
  await choose('plans', 11)
  assert.ok((await text('#inspect')).includes('Must reach K while D is locked, then reach all 7 rooms.'))
  await goto('[role=tablist]', 24)
  await snap('06_tab_dungeon_grid')
  await choose('generation', 1)
  await maps(fork.runScenario(2, 1, 0, 2))
  await click('[aria-label="Next seed"]')
  await maps(fork.runScenario(2, 1, 0, 3))
  await page.locator('#seed').fill('18446744073709551615')
  await maps(fork.runScenario(2, 1, 0, 0xffff_ffff_ffff_ffffn))
  await page.locator('#seed').fill('18446744073709551616')
  assert.equal(await page.locator('#seed').getAttribute('aria-invalid'), 'true')
  await choose('generation', 0)
  await click('#workflow-tab')
  for (const [i, label] of ['closed', 'Reopened and approved', 'Keeps writes open', 'Abandoned', 'AlreadyConsumed'].entries()) {
    await choose('steps', i)
    assert.ok((await text('#history')).includes(label))
  }
  assert.ok((await text('#history')).includes('Tampered'))
  await goto('[role=tablist]')
  await snap('07_tab_durable_sqlite')
  await goto('#limits', 0)
  await click('footer .sound')
  await snap('08_limits_footer')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await goto('#sap', 0)
  await page.waitForSelector('[aria-label="Play motion"]')
  await snap('09_mobile_hero', 650)
  await click('[href="#lease"]')
  assert.ok(Math.abs((await page.locator('#lease').boundingBox()).y) <= 15)
  await choose('protocol', 0)
  await snap('10_mobile_lease')
  await choose('protocol', 1)
  await check('mobile-fenced')
  for (const tab of ['cards','maps','workflow']) {
    await click('#' + tab + '-tab')
    await check('mobile-' + tab)
    if (tab === 'cards') {
      await choose('combat', 0)
      await goto('#cards .bench', 16)
      await snap('mobile_cards')
    }
  }
  await goto('#blood', 0)
  await page.waitForFunction(() => document.querySelector('#lineage').style.opacity === '1')
  await snap('mobile_blood')
  await returnShot('mobile_return')
  await prelude(0.38)
  await page.waitForFunction(() => !document.querySelector('.stage section:not([inert])'))
  assert.equal(await page.locator('.tools').evaluate(node => node.inert), true)
  await check('cascade')
  await writeFile(out + '/timing.json', JSON.stringify({ ...metrics, evidence, errors }, null, 2))
  console.log('Passed', evidence.length, 'browser checks')
} finally {
  await browser.close()
  await server.close()
}
