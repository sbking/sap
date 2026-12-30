import choice from '../../../examples/effects/choice.blood?raw'
import closed from '../../../examples/effects/closed.blood?raw'
import amber from '../../../examples/effects/amber.blood?raw'
import { capsule, loadRuntime, type Fork } from './runtime'
import { cue } from './ui'
import './effectsLab.css'

const operations = [
  ['Clone', 'resume(mut k)', 'M4 12h3c5 0 4-7 9-7h4m-4-3 4 3-4 3M7 12c5 0 4 7 9 7h4m-4-3 4 3-4 3'],
  ['Move', 'resume(move k)', 'M3 12h17m-7-7 7 7-7 7M3 7h4M3 17h4'],
  ['Abort', 'abort(move k)', 'M4 8h10a6 6 0 1 1 0 12H7M9 3 4 8l5 5'],
  ['Freeze', 'to_bytes()', 'M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M3.5 11l4-1-1-4m11 12-1-4 4-1m-17 0 4 1-1 4m11-12-1 4 4 1'],
] as const

function icon(path: string) {
  return `<svg class="ef-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`
}

// Only the three trusted, bundled excerpts enter the rail. Keep their source
// numbers and indentation even when a long expression wraps on a narrow screen.
function excerpts(host: HTMLElement) {
  const files = [
    ['choice', choice, 3, 5],
    ['closed', closed, 47, 49],
    ['amber', amber, 14, 19],
  ] as const
  host.classList.add('ef-code')
  host.innerHTML = files.map(([name, file, start, end]) => {
    const lines = file.split('\n').slice(start - 1, end)
    const indent = Math.min(...lines.map(line => line.search(/\S/)))
    const source = lines.map((line, i) => {
      const text = line.slice(indent).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      const tokens = text.replace(/(\b(?:true|false|\d+)\b)|(\b\w+(?=\(|&lt;))|(?<!\.)\b(?:pub|multishot|effect|fn|let|if|move|mut|return|try|catch|fail)\b/g,
        (word, literal, call) => `<span class="ef-${literal ? 'literal' : call ? 'call' : 'key'}">${word}</span>`)
      return `<span class="ef-line" data-n="${start + i}">${tokens}</span>`
    })
    return `<section class="ef-file" aria-label="${name}.blood">
      <div class="ef-filename">${icon('M6 2h8l5 5v15H6zM14 2v6h5M9 12h7M9 16h5')}${name}.blood<span>${start}–${end}</span></div>
      <pre><code>${source.join('\n')}</code></pre></section>`
  }).join('')
  const lines = host.querySelectorAll<HTMLElement>('.ef-line')
  return (active: number) => {
    for (const line of lines) {
      if (Number(line.dataset.n) === active) line.setAttribute('aria-current', 'step')
      else line.removeAttribute('aria-current')
    }
  }
}

// The Wasm ABI exposes full capsule probes. Model the lifetime of each
// handle here. The token and available actions supply the example locals.
function restore(fork: Fork, bytes: Uint8Array) {
  const probe = fork.probeCapsule(0, bytes)
  if (!probe.valid) throw Error(probe.error)
  const x = probe.prefix_trace.at(-1)!.lease!.a
  const buf = probe.choice_label.split('|')
  let open = true
  function close() { open = false }
  const cleanup = [() => { buf.length = 0 }, close]
  function unwind() {
    while (cleanup.length) cleanup.pop()!()
  }
  return {
    x, buf,
    clone() { return restore(fork, bytes.slice()) },
    freeze() {
      // The web example freezes the lease at the same deterministic prefix.
      const saved = capsule(fork.runScenario(0))
      if (saved.length !== bytes.length || saved.some((v, i) => v !== bytes[i])) throw Error('Different lease prefix')
      return saved
    },
    run(value: boolean) {
      if (!open) throw Error('Consumed frame')
      const result = fork.probeCapsule(0, bytes, Number(value))
      if (!result.valid) throw Error(result.error)
      unwind()
      return Boolean(result.siblings[0].choice)
    },
    abort: unwind,
  }
}

type Frame = ReturnType<typeof restore>
type Action = 'suspend' | 'clone' | 'move' | 'abort' | 'freeze' | 'restore' | 'runCopy'
type Scene = {
  action: Action
  socket: 'suspended' | 'moved' | 'aborted'
  copy: boolean
  frozen: boolean
}

export function mountEffectsLab(host: HTMLElement, codeHost: HTMLElement): void {
  const focus = excerpts(codeHost)
  host.classList.add('ef-engine')
  host.innerHTML = `
    <div class="ef-plate">
      <div class="ef-head">
        <div class="ef-state"></div>
        <div class="ef-count"></div>
        <button type="button" class="ef-reset">${icon('M4 4v6h6M4.5 10a8 8 0 1 1 .5 6')}Reset</button>
      </div>
      <div class="ef-stage">
        <canvas class="ef-glass" role="img"></canvas>
        <button type="button" class="ef-gem" aria-label="Clone k" title="Clone k" disabled></button>
      </div>
      <div class="ef-locals"></div>
    </div>
    <div class="ef-levers" role="group" aria-label="Continuation operations">
      ${operations.map(([name, call, path]) => `<button type="button" class="ef-lever" disabled>
        <span>${icon(path)}${name}</span><code>${call}</code></button>`).join('')}
    </div>
    <div class="ef-message" role="status" aria-atomic="true"></div>
    <div class="ef-amber" hidden>
      <div class="ef-specimen">
        <div class="ef-seal">${icon('M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3')}HMAC-SHA256 <span></span></div>
        <div class="ef-stream"></div>
      </div>
      <button type="button" class="ef-thaw">from_bytes()</button>
    </div>
    <div class="ef-note">Stack model · Live Wasm data from <code>lease.capsule</code></div>`
  const get = <T extends HTMLElement = HTMLElement>(name: string) => host.querySelector<T>('.ef-' + name)!
  const reset = get<HTMLButtonElement>('reset')
  const thaw = get<HTMLButtonElement>('thaw')
  const gem = get<HTMLButtonElement>('gem')
  const levers = [...host.querySelectorAll<HTMLButtonElement>('.ef-lever')]
  const [clone, move, abort, freeze] = levers
  const canvas = get<HTMLCanvasElement>('glass')
  const draw = instrument(canvas, gem)
  const message = get('message')
  const limit = 3
  let fork: Fork
  let initial: Uint8Array | undefined
  let k: Frame | undefined
  let copy: Frame | undefined
  let frozen: Uint8Array | undefined
  let clones = 0
  let socket: Scene['socket'] = 'suspended'
  focus(4)
  get('state').textContent = 'Choice.flip()'
  message.textContent = 'Opening the suspended frame…'
  reset.disabled = true

  function update(action: Action, line: number, caption: string) {
    focus(line)
    const state = 'k ' + socket
    get('state').textContent = state
    get('count').textContent = `${clones} / ${limit} clones`
    const locals = k
      ? [`x = <b>${k.x}</b>`, `buf = <b>Vec[${k.buf.length}]</b>`, 'defer close()']
      : socket === 'aborted' ? ['✓ defer close()', '✓ free(buf)'] : ['Resumed with true', 'Socket empty']
    if (get('plate').dataset.socket !== socket) {
      get('locals').innerHTML = locals.map(value => `<span>${value}</span>`).join('')
    }
    get('plate').dataset.socket = socket
    const active = ['clone', 'move', 'abort', 'freeze'].indexOf(action)
    const keyboard = document.activeElement?.matches(':focus-visible')
    const focused = document.activeElement
    levers.forEach((lever, i) => {
      lever.disabled = !k || (lever === clone && clones === limit)
      lever.classList.toggle('ef-active', active === i || (lever === freeze && (action === 'restore' || action === 'runCopy')))
    })
    gem.disabled = clone.disabled
    get('amber').hidden = !frozen
    thaw.textContent = copy ? 'Run k′' : 'from_bytes()'
    message.textContent = caption
    if (keyboard && focused instanceof HTMLButtonElement && host.contains(focused) && focused.disabled) {
      const next = k ? move : frozen ? thaw : reset
      next.focus()
    }
    canvas.setAttribute('aria-label', `main(), loop, Choice.flip(). ${state}. ${clones} clones resumed with false.${copy ? ' Independent k′ ready.' : ''}`)
    draw({ action, socket, copy: !!copy, frozen: !!frozen })
  }

  function start(bytes: Uint8Array) {
    k = restore(fork, bytes.slice())
    frozen = copy = undefined
    clones = 0
    socket = 'suspended'
    reset.disabled = false
    update('suspend', 4, 'Choice.flip() pauses the stack. Tap k to run a clone and keep the original.')
  }

  function failed() {
    initial = undefined
    message.textContent = 'Could not open the Wasm capsule. Reset to try again.'
    reset.disabled = false
    gem.disabled = true
    for (const lever of levers) lever.disabled = true
    get('amber').hidden = true
  }

  async function load() {
    reset.disabled = true
    const runtime = await loadRuntime()
    fork = runtime.fork
    initial = runtime.bytes
    start(initial)
  }

  reset.onclick = () => {
    cue('slideThunk')
    if (!initial) return void load().catch(failed)
    try { start(initial) } catch { failed() }
  }
  gem.onclick = clone.onclick = () => {
    if (!k || clones >= limit) return
    const value = k.clone().run(false)
    clones++
    cue(clones === 1 ? 'diverterSnap' : 'dropletPlink')
    update('clone', 48, `Clone ${clones} resumed with ${value}. ${clones === limit ? 'All three rails are full. You still own k.' : 'You still own k. Clone it again or move it.'}`)
  }
  move.onclick = () => {
    if (!k) return
    const value = k.run(true)
    k = undefined
    socket = 'moved'
    cue('slideThunk')
    update('move', 49, `The original resumed with ${value}. Moving k leaves the socket empty.`)
  }
  abort.onclick = () => {
    if (!k) return
    k.abort()
    k = undefined
    socket = 'aborted'
    cue('diverterSnap')
    update('abort', 47, 'The stack unwound in reverse. It ran defer close(), then freed buf.')
  }
  freeze.onclick = () => {
    if (!k) return
    try { frozen = k.freeze() } catch { return failed() }
    const hex = [...frozen.slice(0, 12)].map(byte => byte.toString(16).padStart(2, '0'))
    get('stream').innerHTML = '[u8] ' + hex.map((pair, i) =>
      `<span style="--ef-index:${i}">${pair} </span>`).join('') + '…'
    get('seal').querySelector('span')!.textContent = frozen.length + ' B'
    cue('amberFreeze')
    update('freeze', 15, 'Freezing borrows k. Restore the sealed bytes to get a separate continuation.')
  }
  thaw.onclick = () => {
    if (!frozen) return
    cue('dropletPlink')
    if (copy) {
      const value = copy.run(true)
      copy = undefined
      update('runCopy', 49, `The restored k′ resumed with ${value}. The sealed bytes can be restored again.`)
    } else {
      copy = restore(fork, frozen.slice())
      update('restore', 19, `The seal checked out. Run k′ independently${k ? ' or keep using k' : ''}.`)
    }
  }
  void load().catch(failed)
}

type Pen = CanvasRenderingContext2D
type Paint = string | CanvasGradient
const tau = 2 * Math.PI
const clamp = (n: number) => Math.min(1, Math.max(0, n))

// Unit step response of m=1, k=400, c=40. Time is measured in seconds.
function spring(t: number) {
  const u = 20 * Math.max(0, t)
  return u > 12 ? 1 : 1 - (1 + u) * Math.exp(-u)
}

function blend(gradient: CanvasGradient, ...stops: string[]) {
  stops.forEach((color, i) => gradient.addColorStop(i / (stops.length - 1), color))
  return gradient
}

function circle(p: Pen, x: number, y: number, r: number, fill: Paint) {
  p.beginPath()
  p.arc(x, y, r, 0, tau)
  p.fillStyle = fill
  p.fill()
}

function halo(p: Pen, x: number, y: number, r: number, color: string) {
  circle(p, x, y, r, blend(p.createRadialGradient(x, y, 0, x, y, r), color, '#f67d0000'))
}

function stroke(p: Pen, path: Path2D, color: Paint, width: number) {
  p.lineWidth = width
  p.strokeStyle = color
  p.stroke(path)
}

function bronze(p: Pen, x: number, y: number, r: number) {
  return blend(p.createLinearGradient(x - r * .6, y - r, x + r * .6, y + r),
    '#6c4627', '#ffe2a3', '#966444', '#3c281a', '#bd8855', '#52331a', '#f2c084')
}

function lens(p: Pen, x: number, y: number, r: number, lit: boolean) {
  circle(p, x, y + 2, r + 2, '#080605')
  circle(p, x, y, r + 1, bronze(p, x, y, r))
  circle(p, x, y, r - 1, '#100b09')
  const glass = p.createRadialGradient(x - r / 4, y - r / 3, 0, x, y, r * .77)
  circle(p, x, y, r * .72, lit
    ? blend(glass, '#fffde6', '#ffe079', '#ff9818', '#a13703', '#ffde79')
    : blend(glass, '#776857', '#302a25', '#191511', '#5a4936'))
  if (lit) {
    halo(p, x, y, r * 2.7, '#ff980041')
    circle(p, x - r / 4, y - r / 3, r * .2, '#fffeed')
  }
}

// A cut stone with a deep pavilion, a broad table and two rings of facets.
// The girdle squares off as the borrowed frame crystallizes.
function prism(p: Pen, x: number, y: number, scale: number, slab: number, label: string, glint: number) {
  if (scale < .01) return
  p.save()
  p.translate(x, y)
  p.scale(scale, scale)
  halo(p, 0, 0, 114, '#ff8500b8')
  const w = 24 + 18 * slab, h = 49 + 17 * slab
  const outline = [[-w,-84],[w,-84],[59,-h],[59,h],[w,84],[-w,84],[-59,h],[-59,-h]]
  const table = [[-17,-56],[17,-56],[39,-32],[39,32],[17,56],[-17,56],[-39,32],[-39,-32]]
  const cut = (vertices: number[][], paint: Paint, edge = '#fff6ac85', width = .8) => {
    p.beginPath()
    for (const [a, b] of vertices) p.lineTo(a, b)
    p.closePath()
    p.fillStyle = paint
    p.fill()
    p.lineWidth = width
    p.strokeStyle = edge
    p.stroke()
  }
  cut(outline, '#a34204', '#fdb845', 4)
  const colors = ['#fff4b0', '#fd9d04', '#903001', '#ffcc33', '#ff7500', '#ffde70', '#a73400', '#ffc82a']
  for (let i = 0; i < 8; i++) {
    const n = (i + 1) % 8
    const [a, b] = outline[i], [c, d] = outline[n]
    const mid = [(a + c) * .44, (b + d) * .44]
    cut([outline[i], outline[n], mid], blend(p.createLinearGradient(a, b, c, d), colors[i], '#fff4a1', colors[n]))
    cut([outline[i], mid, table[i]], blend(p.createLinearGradient(a, b, table[i][0], table[i][1]),
      '#fff0a8', colors[n], '#bc3e01'))
    cut([outline[n], mid, table[n]], colors[(i + 3) % 8])
    cut([table[i], table[n], mid], blend(p.createLinearGradient(a, b, c, d), '#a63e01', colors[i], '#ffdb49'))
  }
  cut(table, blend(p.createLinearGradient(-34, -58, 17, 66), '#fff7ad', '#ffb317', '#ffdb54', '#ff9d08', '#be4500'), '#fff4a3', 2)
  p.clip()
  halo(p, -5, -2, 53, '#fff3a896')
  cut([[-42,-56],[4,-56],[-38,27]], '#ffffcf30', 'transparent')
  cut([[42,60],[-35,60],[42,16]], '#af3a032d', 'transparent')
  if (slab > 0) {
    p.save()
    p.globalAlpha *= slab
    cut([[-42,-56],[36,-56],[-42,20]], '#fff8cb52', '#fffade96')
    cut([[-42,46],[42,-38],[42,-26],[-42,58]], '#fffad936', 'transparent')
    p.restore()
  }
  if (scale > .5) {
    for (let i = 1; i < 84; i++) {
      const a = Math.sin(i * 26) * 36, b = Math.cos(i * 7) * 54
      if (Math.abs(a) > 20 || Math.abs(b) > 28) circle(p, a, b, .45 + (i % 5) * .21, '#fffad19a')
    }
  }
  const sweep = -120 + 240 * glint
  cut([[sweep-36,-90],[sweep+8,-90],[sweep+76,90],[sweep+44,90]], '#fffbe944', 'transparent')
  p.textAlign = 'center'
  p.font = 'italic bold 70px Georgia, serif'
  p.fillStyle = '#ffef94'
  p.fillText(label, -1, 24)
  p.fillStyle = '#411706'
  p.fillText(label, -1, 22)
  p.restore()
}

function socket(p: Pen, x: number, y: number, scale: number, light: number) {
  p.save()
  p.translate(x, y)
  p.scale(scale, scale)
  const metal = bronze(p, 0, 0, 125)
  circle(p, 0, 4, 125, '#080605')
  circle(p, 0, 0, 124, metal)
  circle(p, 0, 0, 122, '#211a14')
  circle(p, 0, 0, 119, '#100e0c')
  circle(p, 0, 0, 103, metal)
  circle(p, 0, 0, 98, '#160e09')
  circle(p, 0, 0, 96, blend(p.createLinearGradient(0, -96, 0, 96), '#030201', '#17100c', '#423325'))
  circle(p, 0, 0, 90, '#090807')
  for (let i = 0; i < 120; i++) {
    p.rotate(tau / 120)
    p.fillStyle = i % 5 === 0 ? '#dbb47d' : '#805f40'
    p.fillRect(-.6, 108, 1.2, i % 5 === 0 ? 10 : 4)
  }
  for (let i = 0; i < 4; i++) {
    p.rotate(tau / 4)
    for (const sign of [-1, 1]) {
      const segment = new Path2D()
      segment.arc(0, 0, 88, sign * .24, sign * .58, sign < 0)
      stroke(p, segment, metal, 2)
    }
    lens(p, 0, 112, 6, light > .5)
  }
  if (light) {
    p.globalAlpha = light
    halo(p, 0, 0, 134, '#ffa525c9')
  }
  p.restore()
}

// Cubic Bézier rails keep horizontal tangents where they meet the contacts.
function wire(p: Pen, x: number, y: number, endX: number, endY: number, progress: number, phase: number) {
  const dx = endX - x, dy = endY - y
  const path = new Path2D()
  path.moveTo(x, y)
  path.bezierCurveTo(x + dx * .55, y, x + dx * .45, endY, endX, endY)
  stroke(p, path, '#070504', 7)
  stroke(p, path, '#a38156', 3.5)
  stroke(p, path, '#4c3625', 1.4)
  if (progress < .01) return
  const at = (t: number) => {
    const u = 1 - t
    return {
      x: x + dx * (1.65 * u * u * t + 1.35 * u * t * t + t ** 3),
      y: y + dy * (3 * u * t * t + t ** 3),
    }
  }
  const front = at(progress)
  p.save()
  p.beginPath()
  p.rect(x, -10, front.x - x, p.canvas.height + 20)
  p.clip()
  stroke(p, path, '#f8750926', 16)
  stroke(p, path, '#ff810842', 8)
  stroke(p, path, '#ffa415', 4)
  stroke(p, path, '#fff5b1', 1.5)
  p.restore()
  for (let i = 0; i < 3; i++) {
    const t = (phase + i * .349) % 1
    if (t > progress) continue
    const point = at(t)
    halo(p, point.x, point.y, 18, '#ffc347aa')
    circle(p, point.x, point.y, 2.7 - i * .53, '#fffacb')
  }
  if (progress < 1) {
    halo(p, front.x, front.y, 26, '#ffbb33bb')
    circle(p, front.x, front.y, 4, '#fffadd')
  }
}

function geometry(width: number, height: number) {
  const small = width < 500
  const scale = Math.min(1.1, small ? width / 500 : width / 655)
  const x = Math.round(width * (small ? .315 : .5))
  const y = Math.round(height / 2 + (small ? 18 : 0))
  return { width, height, scale, small, x, y }
}

function paint(p: Pen, size: ReturnType<typeof geometry>, scene: Scene, time: number, phase: number, shots: number[], moved: number, aborted: number) {
  const { width, height, scale, small, x, y } = size
  const abortAge = time - aborted
  const dissolve = clamp(abortAge * 1.6)
  const slide = spring((time - moved) * .55)
  const light = 1 - Math.max(slide, dissolve)
  const edge = width - (small ? 72 : 90)
  const space = Math.min((height - (small ? 116 : 78)) / 3, 70)
  const font = small ? 12 : Math.min(15, Math.round(width / 46))
  const names = ['main()', 'loop', 'Choice.flip()']
  p.clearRect(0, 0, width, height)
  p.lineCap = 'round'
  p.textBaseline = 'alphabetic'
  p.font = font + 'px OpenMono, Menlo, monospace'
  p.textAlign = 'left'
  if (small) {
    const labelWidth = names.reduce((n, name) => n + p.measureText(name).width, 0)
    const gap = Math.min(32, (width - labelWidth - 18) / 2)
    let left = (width - labelWidth - gap * 2) / 2
    names.forEach((name, i) => {
      const age = abortAge - (2 - i) * .28 - .25
      p.fillStyle = age >= 0 && age < .3 ? '#ffeea9' : i === 2 && light ? '#f6be68' : '#e0d6ca'
      p.fillText(name, left, 29)
      left += p.measureText(name).width
      if (i < 2) {
        p.fillStyle = '#d7a053'
        p.fillText('›', left + gap / 2 - 4, 29)
        left += gap
      }
    })
    wire(p, 0, y, x, y, light, phase)
  } else {
    const pin = x - 160 * scale
    for (let i = 0; i < 3; i++) {
      const row = y + (i - 1) * 64 * scale
      const active = abortAge > (2 - i) * .28 + .25
      const fire = active ? clamp(1 - (abortAge - (2 - i) * .28 - .25) * 2.8) : 0
      wire(p, pin, row, x, y, Math.max(light, fire), phase + i * .3)
      lens(p, pin, row, 6.5, light > .5 || fire > .2)
      const start = width * .032 + i * 4
      p.fillStyle = fire > 0 || (i === 2 && light) ? '#ffcf83' : '#e0d6ca'
      p.fillText(names[i], start, row + 5, pin - start - 18)
      if (fire) halo(p, pin, row, 38, '#ff9100ab')
      if (i !== 2) {
        const step = new Path2D()
        step.moveTo(start + 4, row + 17)
        step.lineTo(start + 4, row + 64 * scale - 18)
        step.lineTo(start + 9, row + 64 * scale - 18)
        stroke(p, step, '#9d7c56', 1.3)
      }
    }
  }

  for (let i = 0; i < 4; i++) {
    const last = i === 3
    const row = y + (i - 1.5) * space
    const age = time - (last ? moved : shots[i] ?? Infinity)
    const t = spring(age * .55)
    const lit = t > .96
    wire(p, x, y, edge, row, t, phase + i * .43)
    lens(p, edge, row, lit ? 11 : 8, lit)
    if (lit || i === 0 || last) {
      p.fillStyle = lit ? '#ffe6a6' : '#bfac97'
      p.fillText(last ? 'true' : 'false', edge + (small ? 22 : 28), row + 5)
    } else {
      p.fillStyle = '#91775b'
      p.fillRect(edge + (small ? 23 : 29), row, 12, 1)
    }
  }

  socket(p, x, y, scale, light)
  if (slide > 0) {
    const along = slide * slide * (3 - 2 * slide)
    const u = 1 - slide
    const arc = 1.65 * u * u * slide + 1.35 * u * slide * slide + slide ** 3
    prism(p, x + (edge - x) * arc, y + space * 1.5 * along, scale * (1 - .69 * slide), 0, 'k', clamp(time))
  } else if (dissolve < 1) {
    const pulse = scene.action === 'clone' ? .084 * Math.sin(Math.PI * clamp(time * 2.7)) : 0
    const crystal = scene.action === 'freeze' ? spring(time * .55) : Number(scene.frozen)
    p.save()
    p.globalAlpha = 1 - dissolve
    prism(p, x, y, scale * (1 + pulse - dissolve * .48), crystal, 'k', clamp(time * 1.3))
    p.restore()
  }

  if (light < .12) {
    p.textAlign = 'center'
    p.fillStyle = '#ebd6b2'
    p.fillText(scene.socket === 'aborted' ? 'unwound' : 'k moved', x, y + 5)
  }
  if (scene.copy || scene.action === 'runCopy') {
    const appear = scene.action === 'restore' ? spring(time * .58) : 1
    const leave = scene.action === 'runCopy' ? spring(time * .6) : 0
    const cx = x + scale * 104, cy = y + scale * 72
    prism(p, cx + (edge - cx) * leave, cy + (space * 1.5 + y - cy) * leave,
      scale * .55 * appear * (1 - leave), .45, 'k′', clamp(time))
  }
  if (abortAge > 0 && abortAge < 1.46) {
    for (let i = 0; i < 82; i++) {
      const t = clamp(abortAge - (i % 13) * .035)
      const angle = i * 1.78
      const radius = scale * (25 + t * 100)
      p.globalAlpha = 1 - t
      const a = x + Math.cos(angle) * radius - 28 * t
      const b = y + Math.sin(angle) * radius - 25 * t
      if (i % 4 === 0) halo(p, a, b, 16, '#ff8b00ac')
      circle(p, a, b, (1 - t) * (i % 3 + 1), '#ffc45e')
    }
    p.globalAlpha = 1
  }
}

function instrument(canvas: HTMLCanvasElement, gem: HTMLButtonElement) {
  const pen = canvas.getContext('2d')!
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = false
  let scene: Scene
  let frame = 0, last = 0, time = 0, changed = 0
  let size = geometry(0, 0)
  let moved = Infinity, aborted = Infinity
  const shots: number[] = []

  function schedule() {
    if (frame) cancelAnimationFrame(frame)
    frame = last = 0
    if (scene && visible && !document.hidden && size.width && size.height) frame = requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = 0
    const end = changed + 4
    if (reduced.matches) time = end
    else if (last) time += Math.min(.06, (now - last) / 1000)
    last = now
    const ratio = window.devicePixelRatio || 1
    const { width, height } = size
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    // Keep each arm on its own timeline so rapid shots never restart siblings.
    paint(pen, size, scene, time - changed, time * .55, shots.map(t => t - changed), moved - changed, aborted - changed)
    if (time < end && !document.hidden && visible) frame = requestAnimationFrame(render)
  }
  new ResizeObserver(([entry]) => {
    size = geometry(entry.contentRect.width, entry.contentRect.height)
    gem.style.left = size.x + 'px'
    gem.style.top = size.y + 'px'
    gem.style.width = size.scale * 120 + 'px'
    gem.style.height = size.scale * 170 + 'px'
    schedule()
  }).observe(canvas)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  }).observe(canvas)
  document.addEventListener('visibilitychange', schedule)
  reduced.addEventListener('change', schedule)
  document.fonts.ready.then(schedule)
  return (next: Scene) => {
    scene = next
    changed = time
    if (scene.action === 'suspend') {
      shots.length = 0
      moved = aborted = Infinity
    }
    if (scene.action === 'clone') shots.push(time)
    if (scene.action === 'move') moved = time
    if (scene.action === 'abort') aborted = time
    schedule()
  }
}
