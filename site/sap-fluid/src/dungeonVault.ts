import maps from '../../../examples/verify-fork/dungeon.blood?raw'
import type { Fork, Layout, Report } from './runtime'
import { source } from './source'
import { cue, select } from './ui'
import './vaults.css'

type Point = [number, number]
type Brush = string | CanvasGradient
type Pen = CanvasRenderingContext2D

// Project the three halls onto the two axes of the stone. The longer last
// span leaves space for the portcullis between the hall and the exit.
const rooms: Point[] = [[88, 212], [226, 143], [364, 74], [226, 281], [364, 212], [502, 143], [710, 247]]
const width = 800, height = 384
const mix = ([x, y]: Point, [u, v]: Point, t: number): Point => [x + (u - x) * t, y + (v - y) * t]
const fraction = (v: number) => Math.min(1, Math.max(0, v))

function distances(edges: number[][]) {
  const depth = rooms.map(() => Infinity)
  depth[0] = 0
  const queue = [0]
  for (const room of queue) {
    for (const [a, b] of edges) {
      const to = a === room ? b : b === room ? a : -1
      if (to >= 0 && depth[to] === Infinity) {
        depth[to] = depth[room] + 1
        queue.push(to)
      }
    }
  }
  return depth
}

function gradient(c: Pen, x: number, y: number, u: number, v: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, u, v)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}

function path(c: Pen, points: Point[], fill: Brush | null, stroke?: Brush, size = 1) {
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x, y)
  if (fill) {
    c.closePath()
    c.fillStyle = fill
    c.fill()
  }
  if (stroke) {
    c.lineWidth = size
    c.strokeStyle = stroke
    c.stroke()
  }
}

function oval(c: Pen, x: number, y: number, r: number, fill: Brush, stroke?: Brush, aspect = .5) {
  c.beginPath()
  c.ellipse(x, y, r, r * aspect, 0, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.lineWidth = 1.4
    c.strokeStyle = stroke
    c.stroke()
  }
}

function glow(c: Pen, x: number, y: number, r: number, color: string, aspect = .65) {
  c.save()
  c.translate(x, y)
  c.scale(1, aspect)
  const light = c.createRadialGradient(0, 0, 0, 0, 0, r)
  light.addColorStop(0, color)
  light.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = light
  c.fillRect(-r, -r, 2 * r, 2 * r)
  c.restore()
}

function brass(c: Pen, x: number, r: number) {
  return gradient(c, x - r, 0, x + r, 0, '#6a391a', '#ffd99a', '#bc7830', '#603615', '#e4af67')
}

// Each course has a daylit west face, an occluded east face and a worn arris.
function block(c: Pen, x: number, y: number, r: number, h: number, metal = false) {
  const half = r / 2
  for (const sign of [-1, 1]) {
    const side = x + sign * r
    const face = sign < 0 ? ['#605448', '#302f2c', '#161615'] : ['#312e2b', '#191919', '#100f0e']
    path(c, [[side, y], [x, y + half], [x, y + half + h], [side, y + h]],
      metal ? brass(c, x, r) : gradient(c, side, y, x, y + half + h, ...face), '#110e0cc9', .8)
    path(c, [[x, y + half], [x, y + half + h]], null, '#b59c7344')
  }
  const top = metal ? ['#fff2b1', '#b5702e', '#fbd786'] : ['#93816a', '#5b554a', '#373737', '#282727']
  path(c, [[x - r, y], [x, y - half], [x + r, y], [x, y + half]],
    gradient(c, x - r * .65, y - half, x + r * .7, y + half, ...top), '#1c1916')
  path(c, [[x - r, y], [x, y + half], [x + r, y]], null, metal ? '#ffe79b' : '#a69171b8', 1.2)
}

function dais(c: Pen, x: number, y: number) {
  glow(c, x + 12, y + 54, 126, '#030201fb', .51)
  for (let i = 3; i >= 0; i--) {
    block(c, x, y + 10 + i * 11, 74 - i, 11)
    for (let j = -3; j <= 3; j++) {
      const u = j * 19 + i % 2 * 9, v = y + 47 + i * 10.5 - Math.abs(u) / 2
      path(c, [[x + u, v], [x + u, v + 10]], null, '#080808bb', 1.5)
    }
  }
  block(c, x, y + 8, 76, 3)
  block(c, x, y + 4, 71, 4)
  block(c, x, y, 73, 4)
  // Wedge stones around the circular channel. Their open joints pick up the light.
  for (let i = 0; i < 20; i++) {
    const angle = Math.PI * i / 10
    const point = (a: number, r: number): Point => [x + r * Math.cos(a), y + r * Math.sin(a) / 2]
    const a = angle + .013, b = angle + .30
    path(c, [point(a, 46), point(b, 46), point(b, 36), point(a, 36)], i % 3 ? '#45413a' : '#524c43', '#211f1d')
    path(c, [point(a, 46), point(b, 46)], null, '#a9977e')
  }
  oval(c, x, y, 35, '#171411', '#c1a178')
  oval(c, x, y + 3, 31, '#221c15', '#080808')
}

function pier(c: Pen, x: number, y: number, h: number, r: number) {
  path(c, [[x - r, y], [x + r, y], [x + h * .8 + r, y + h * .28], [x + h * .8, y + h * .28 + r]], '#100e0d77')
  block(c, x, y - 3, r + 3, 5)
  block(c, x, y - h, r, h - 3)
  block(c, x, y - h, r + 1, 2, true)
  block(c, x, y - h - 5, r + 3, 5)
}

function chisel(c: Pen, layout: Layout, door: number[]) {
  const [a, b] = door.map(i => rooms[i])
  const center = mix(a, b, .5)
  c.clearRect(0, 0, width, height)
  c.lineJoin = 'round'
  // The door sits on a suspended bridge, separate from the six-room foundation.
  for (let i = 4; i >= 0; i--) block(c, ...mix(a, b, .5 + (i - 2) * .09), 43, 39)
  for (const i of [2, 1, 5, 0, 4, 3, door[1]]) dais(c, ...rooms[i])
  const edges = [...layout.edges, door]
  for (const [from, to] of edges) {
    const [x, y] = rooms[from], [u, v] = rooms[to]
    for (const [w, color, dy] of [
      [46, '#191613', 7], [45, '#b2a084', 2], [44, '#62594c', 0], [40, '#494238', 0],
      [29, '#be995f', 0], [26, '#181412', 0], [20, '#090706', 1], [16, '#30261d', 3],
    ] as const) {
      path(c, [mix([x, y + dy], [u, v + dy], .09), mix([x, y + dy], [u, v + dy], .91)], null, color, w)
    }
  }
  for (const [i, [x, y]] of rooms.entries()) {
    oval(c, x, y + 2, 28, '#201914')
    // The cut wall is highest at the back. Keep each passage mouth clear.
    for (const s of [-1, 1]) {
      const occupied = edges.some(pair => {
        if (!pair.includes(i)) return false
        const [u, v] = rooms[pair[0] === i ? pair[1] : pair[0]]
        return v < y && Math.sign(u - x) === s
      })
      if (!occupied && i !== door[1]) {
        for (let k = 0; k < 3; k++) block(c, x + (18 + k * 14) * s, y - 30 + k * 7 - 14, 14, 15)
        pier(c, x + s * 56, y - 10, i === 2 ? 33 : 21, 9)
      }
      block(c, x + s * 55, y + 3, 7, 5, true)
    }
    pier(c, x, y - 30, i === 2 ? 29 : 13, 8)
  }
  for (const s of [-1, 1]) pier(c, b[0] + 43 * s, b[1] - 8, 46, 10)
  glow(c, center[0], center[1] - 9, 53, '#060400ad')

  // Fixed mineral flecks, chipped pores and flecks of mica, clipped to the carving.
  let seed = 41
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296)
  c.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 14500; i++) {
    c.fillStyle = i % 3 === 0 ? '#ffedbb35' : '#09060651'
    c.fillRect(random() * width, random() * height, random() ** 3 * 3.5 + .45, random() * 1.8)
  }
  c.fillStyle = gradient(c, 310, 0, 390, height, '#ffda933d', '#ffa34800', '#07060b00', '#05040595')
  c.fillRect(0, 0, width, height)
  c.globalCompositeOperation = 'source-over'
}

function stream(c: Pen, a: Point, b: Point, t: number, time: number) {
  if (t <= 0) return
  const tip = mix(a, b, t)
  const [x, y] = tip
  c.lineCap = 'round'
  for (const [w, ink, dy] of [
    [39, '#ff890e26', 1], [25, '#ff921b66', 1], [17, '#9f3b06', 3],
    [15, '#ff8a09', 1], [11, '#ffb213', 0], [6, '#ffcf53', -1], [2, '#fff7ad', -4],
  ] as const) path(c, [[a[0], a[1] + dy], [x, y + dy]], null, ink, w)
  // Glints travel with the current, even after the front enters the next room.
  for (let i = 0; i < 14; i++) {
    const along = (i * .381 + time * .0014) % 1
    if (along > t) continue
    const ripple = Math.sin(i * 3.5 + time * .006)
    const [u, v] = mix(a, b, along), [endX, endY] = mix(a, b, Math.min(t, along + .052))
    path(c, [[u, v + ripple * 5], [endX, endY + ripple * 4]], null, i % 3 ? '#fff8b494' : '#d467128a', 1.5)
  }
  if (t < 1) {
    glow(c, x, y, 42, '#ffd237de')
    oval(c, x, y, 10, '#fff3b1')
  }
}

function key(c: Pen, x: number, y: number, lit: boolean) {
  block(c, x, y - 4, 23, 8)
  block(c, x, y - 8, 19, 5, true)
  if (lit) glow(c, x, y - 30, 59, '#ffaf249e', 1)
  c.save()
  c.translate(x, y - 26)
  c.rotate(-.7)
  c.lineCap = 'square'
  for (const [offset, color, unlit, weight] of [[3, '#582809', '#18130f', 7], [0, '#e58e1b', '#73532c', 6], [-1, '#fff39e', '#e7af5b', 3]] as const) {
    const ink = lit ? color : unlit
    path(c, [[7, offset], [-19, offset], [-19, 6 + offset]], null, ink, weight)
    path(c, [[-10, offset], [-10, offset + 5]], null, ink, weight)
    c.beginPath()
    c.arc(13, offset, 8.5, 0, Math.PI * 2)
    c.stroke()
  }
  c.restore()
}

function well(c: Pen, x: number, y: number, exit: boolean, wet: boolean, time: number) {
  const bright = exit ? '#8affcd' : '#fff1a3'
  const dark = exit ? '#087653' : '#e67e00'
  for (let i = 2; i >= 0; i--) oval(c, x, y - 8 + i * 5, 30 - i, brass(c, x, 30), '#391f0f')
  oval(c, x, y - 9, 26, dark, bright)
  oval(c, x, y - 9, 21, wet ? bright : '#073326', bright)
  glow(c, x, y - 22, wet ? 76 : 53, exit ? '#29ffb097' : '#ffae2fce', .9)
  const h = exit ? 58 : 36
  const beam = gradient(c, x, y - h - 20, x, y - 8, bright + '00', bright + '98')
  path(c, [[x - 21, y - 9], [x - 16, y - h - 20], [x + 16, y - h - 20], [x + 21, y - 9]], beam)
  if (exit) {
    for (const s of [-1, 1]) {
      path(c, [[x, y - h], [x + s * 15, y - 32], [x, y - 26]], s < 0 ? '#b3ffdf' : '#28df94')
      path(c, [[x, y - 26], [x + s * 15, y - 32], [x, y - 13]], s < 0 ? '#11a66e' : '#086a4e')
    }
  } else {
    c.fillStyle = bright
    c.fill(new Path2D(`M${x} ${y - 50}c-2 11 -11 16 -11 24a11 11 0 0 0 22 0c0 -8 -9 -13 -11 -24`))
  }
  for (let j = 1; j <= 14; j++) {
    const f = (j * .381 + time * .00065) % 1
    oval(c, x + Math.sin(13 * j) * 26, y - 12 - f * 56, 1.65 - f, bright, undefined, 1)
  }
}

function gate(c: Pen, [x, y]: Point, open: number) {
  // The portcullis travels in a pair of mortised bronze tracks.
  const rail = (t: number, dy: number): Point => [x + t, y - t * .5 + dy]
  pier(c, ...rail(28, 0), 48, 9)
  for (let t = -20; t <= 20; t += 8) {
    const end = 3 - open * 41
    path(c, [rail(t, -43), rail(t, end)], null, '#43230a', 5)
    path(c, [rail(t - .8, -44), rail(t - .8, end)], null, '#efb65c', 2.4)
  }
  for (const dy of [-46, -5 - open * 37]) {
    path(c, [rail(-28, dy), rail(28, dy)], null, '#442710', 10)
    path(c, [rail(-28, dy - 1), rail(28, dy - 1)], null, brass(c, x, 29), 7)
    path(c, [rail(-28, dy - 4), rail(28, dy - 4)], null, '#ffe6a4', 1.7)
  }
  pier(c, ...rail(-28, 0), 48, 9)
  for (const t of [-28, 28]) block(c, ...rail(t, -58), 8, 5, true)
  if (open < .8) {
    const v = y - 23 - open * 31
    oval(c, x, v, 10, '#673714', '#ffce80', 1)
    oval(c, x, v - 2, 3, '#ffe498', undefined, 1)
    path(c, [[x, v], [x, v + 5]], null, '#ffe498', 3)
  }
}

function label(c: Pen, x: number, y: number, text: string, color: string, compact: boolean) {
  const r = compact ? 22 : 15
  oval(c, x, y, r, '#14110f', color, 1)
  c.font = `bold ${r * 1.32}px Georgia, serif`
  c.fillStyle = color
  c.textAlign = 'center'
  c.fillText(text, x, y + r * .45)
}

// Cache just the static carving. Only the advancing liquid and gate need a
// frame loop. Time stops when the tab or the example is out of view.
function floorplan(canvas: HTMLCanvasElement, status: HTMLElement) {
  const c = canvas.getContext('2d')!
  const stone = document.createElement('canvas')
  const base = stone.getContext('2d')!
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let layout: Layout, door: number[], locked: number[], unlocked: number[]
  let duration = 0, elapsed = 0, travel = 0, previous = 0, frame = 0
  let active = false, open = false, compact = false, sampled = false, dirty = true
  const step = 235

  function paint(time: number) {
    frame = 0
    if (!active || !layout || document.hidden) return
    if (dirty) {
      chisel(base, layout, door)
      dirty = false
    }
    const dt = previous ? Math.min(time - previous, 64) : 0
    previous = time
    elapsed = reduced.matches ? duration : Math.min(duration, elapsed + dt)
    const change = reduced.matches ? 1 : dt / 830
    travel = fraction(travel + (open ? change : -change))
    const lift = fraction(travel / .44)
    const flow = fraction((travel - .32) / .56)
    const clock = elapsed + travel * 830
    const [from, exit] = door
    const midpoint = mix(rooms[from], rooms[exit], .5)
    const reached = open && flow === 1 ? unlocked.map(Number.isFinite) : locked.map(d => d * step <= elapsed)
    const acquired = reached[layout.key]
    const complete = acquired && reached.every(Boolean) && !Number.isFinite(locked[exit]) && Number.isFinite(locked[layout.key])
    const result = complete ? (sampled ? 'Route complete' : 'Proved') : acquired ? 'Key acquired' : 'Filling'
    const message = `${reached.filter(Boolean).length}/${rooms.length} rooms reached · ${result}`
    if (status.textContent !== message) {
      status.textContent = message
      status.dataset.complete = String(complete)
    }

    c.clearRect(0, 0, width, height)
    c.drawImage(stone, 0, 0, width, height)
    for (const [a, b] of layout.edges) {
      const [start, end] = locked[a] < locked[b] ? [a, b] : [b, a]
      stream(c, rooms[start], rooms[end], fraction(elapsed / step - locked[start]), clock)
    }
    const stop = fraction((elapsed / step - locked[from]) / .7)
    stream(c, rooms[from], midpoint, stop, clock)
    if (stop === 1) {
      glow(c, midpoint[0] - 7, midpoint[1], 48, '#ff9105bd')
      oval(c, midpoint[0] - 9, midpoint[1] - 3, 15, '#ffcc4c', '#ffed89')
      stream(c, midpoint, rooms[exit], flow, clock)
    }
    for (const [i, [x, y]] of rooms.entries()) {
      const fill = fraction(i === exit ? (travel - .78) / .22 : (elapsed / step - locked[i]) * 2.5)
      if (fill > 0) {
        glow(c, x, y, 73 * fill, '#ff9502d1')
        oval(c, x, y + 2, 28 * fill, gradient(c, x, y - 11, x, y + 15, '#a74604', '#ff9904', '#ffdc6c'), '#fff08b')
        oval(c, x, y + 2, 22 * fill, '#ffb117', '#ffdc6a')
      }
      if (i === 0 || i === exit) well(c, x, y, i === exit, reached[i], clock)
      else if (i === layout.key) key(c, x, y, acquired)
      else {
        oval(c, x, y, compact ? 20 : 15, '#241810', '#e0b26a', .86)
        c.textAlign = 'center'
        c.fillStyle = '#fff2cf'
        c.font = compact ? 'bold 28px Georgia, serif' : 'bold 18px Georgia, serif'
        c.fillText(String(i), x, y + (compact ? 9 : 6))
      }
    }
    gate(c, midpoint, lift * lift * (3 - 2 * lift))
    for (const i of [0, layout.key, exit]) {
      const [x, y] = rooms[i]
      label(c, x, y + 39, i === 0 ? 'S' : i === exit ? 'E' : 'K', i === exit ? '#92f3c2' : '#ffdc94', compact)
    }
    label(c, midpoint[0], midpoint[1] - 85, 'D', open ? '#92f3c2' : '#ffdc94', compact)
    if (elapsed < duration || travel !== Number(open)) frame = requestAnimationFrame(paint)
    else status.removeAttribute('aria-busy')
  }

  function wake() {
    cancelAnimationFrame(frame)
    previous = 0
    if (active && !document.hidden) frame = requestAnimationFrame(paint)
  }
  const resize = new ResizeObserver(() => {
    const size = canvas.clientWidth
    if (!size) return
    compact = size < 510
    const scale = Math.min(3, Math.max(1.5, size * devicePixelRatio / width))
    for (const pen of [c, base]) {
      pen.canvas.width = Math.round(width * scale)
      pen.canvas.height = Math.round(height * scale)
      pen.setTransform(scale, 0, 0, scale, 0, 0)
    }
    dirty = true
    wake()
  })
  const visibility = new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting
    document.removeEventListener('visibilitychange', wake)
    if (active) document.addEventListener('visibilitychange', wake)
    if (!canvas.isConnected) {
      visibility.disconnect()
      resize.disconnect()
    }
    wake()
  })
  visibility.observe(canvas)
  resize.observe(canvas)
  return {
    carve(map: Layout, edge: number[], sample: boolean, restoreOpen: boolean) {
      layout = map
      door = edge
      sampled = sample
      open = restoreOpen
      locked = distances(layout.edges)
      unlocked = distances([...layout.edges, door])
      duration = (Math.max(...locked.filter(Number.isFinite)) + .72) * step
      elapsed = open ? duration : 0
      travel = Number(open)
      status.setAttribute('aria-busy', 'true')
      status.textContent = open ? 'Restoring route' : 'Filling from room 0'
      status.dataset.complete = 'false'
      canvas.setAttribute('aria-label', `Layout ${map.id}. Start in room 0. Key in room ${map.key}. Passages ${map.edges.map(pair => pair.join(' to ')).join(', ')}. Door ${edge.join(' to exit ')}.`)
      dirty = true
      wake()
    },
    toggle(value: boolean) {
      open = value
      status.setAttribute('aria-busy', 'true')
      // A fast click can finish the first sweep before starting the second.
      elapsed = duration
      wake()
    },
  }
}

function blueprint(layout: Layout, door: number[]) {
  const points = [[8, 8], [29, 8], [50, 8], [8, 29], [29, 29], [50, 29], [73, 29]]
  const segment = ([a, b]: number[]) => `M${points[a]}L${points[b]}`
  return `<svg viewBox="0 0 81 37" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
    <path d="${layout.edges.map(segment).join('')}"/>
    <path stroke-dasharray="3 3" d="${segment(door)}"/>
    ${points.map(([x, y], i) => {
      const start = i === 0, key = i === layout.key, exit = i === door[1]
      const ink = key ? '#ffca6e' : exit ? '#7ae8ac' : 'currentColor'
      return start ? `<circle cx="${x}" cy="${y}" r="5" fill="#171b1d"/>` :
        `<rect x="${x - 3.75}" y="${y - 3.75}" width="7.5" height="7.5" stroke="${ink}" fill="${key || exit ? ink : '#171b1d'}" transform="rotate(${key ? 45 : 0} ${x} ${y})"/>`
    }).join('')}
  </svg>`
}

const lockIcon = (open: boolean) => `<svg width="19" height="21" viewBox="0 0 20 22" aria-hidden="true" stroke="currentColor" stroke-width="1.8" fill="none">
  <path d="${open ? 'M5 10V6a5 5 0 0 1 10 0' : 'M5 10V7a5 5 0 0 1 10 0v3'}"/><rect x="2" y="10" width="16" height="10" rx="1"/><path d="M10 13v4"/>
</svg>`

export function mountDungeonVault(host: HTMLElement, codeHost: HTMLElement, fork: Fork): void {
  host.innerHTML = `<div class="dv-vault">
    <div class="dv-modes" role="group" aria-label="Dungeon search">
      <button>Prove all 32 layouts (BFS)</button><button>Sampled (24 trials)</button>
    </div>
    <div class="dv-seeds" hidden>
      <label for="dv-seed">Seed</label>
      <div class="dv-stepper"><button aria-label="Previous seed">−</button>
        <input id="dv-seed" inputmode="numeric" value="2" autocomplete="off" aria-describedby="dv-error">
        <button aria-label="Next seed">+</button>
      </div>
      <button class="dv-random">Random seed</button>
      <div id="dv-error" role="alert"></div>
    </div>
    <div class="dv-summary" role="status"></div>
    <div class="dv-view">
      <div class="dv-stage">
        <canvas role="img" width="800" height="384"></canvas>
        <div class="dv-id"></div><div class="dv-state"></div>
      </div>
      <div class="dv-actions"><output class="dv-count" aria-live="polite"></output><button class="dv-gate"></button></div>
      <p class="dv-legend"><b>S</b> Start · <b>K</b> Key · <b>D</b> Locked door · <b>E</b> Exit. Must reach K while D is locked, then reach all 7 rooms.</p>
      <div class="dv-plans" role="group" aria-label="Floorplans"></div>
    </div>
  </div>`
  codeHost.replaceChildren()
  const check = source(codeHost, 'dungeon.blood', maps, 31, 35)
  const generate = source(codeHost, 'dungeon.blood', maps, 37, 58)
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!
  const modes = [...host.querySelectorAll<HTMLButtonElement>('.dv-modes button')]
  const [minus, plus, random] = host.querySelectorAll<HTMLButtonElement>('.dv-seeds button')
  const seed = get<HTMLInputElement>('#dv-seed')
  const gate = get<HTMLButtonElement>('.dv-gate')
  const plans = get('.dv-plans')
  const view = get('.dv-view')
  const summary = get('.dv-summary')
  const floor = floorplan(get('canvas'), get('.dv-count'))
  let open = false, pinnedOpen = false

  function setDoor(value: boolean) {
    open = value
    get('.dv-state').innerHTML = lockIcon(open) + (open ? 'Unlocked' : 'Locked')
    gate.innerHTML = lockIcon(!open) + (open ? 'Lock door' : 'Unlock door')
    check(open ? 34 : 32, open ? 34 : 33)
  }
  gate.onclick = () => {
    cue('slideThunk')
    setDoor(!open)
    pinnedOpen = open
    floor.toggle(open)
  }

  function show(report: Report) {
    const all = report.layouts!, door = report.door!
    const sampled = report.seed !== undefined
    summary.innerHTML = `<strong>${report.verdict} · ${report.accepted} ${sampled ? 'accepted' : 'layouts'}</strong>
      <span>${sampled ? all.length + ' distinct' : report.stats.dedup_hits + ' folded'} · ${report.rejected} rejected</span>`
    plans.replaceChildren()
    view.hidden = !all.length
    if (!all.length) {
      summary.append('No accepted layouts for this seed.')
      return
    }
    let pinned = sampled ? Math.max(0, all.findIndex(map => map.id === report.last_layout)) : 0
    let current = -1
    pinnedOpen = false
    const title = (i: number) => `${sampled ? 'Sample' : 'Layout'} ${i + 1} / ${all.length}`
    const tiles = all.map((map, i) => {
      const button = document.createElement('button')
      button.setAttribute('aria-label', `${title(i)}, id ${map.id}, key in room ${map.key} (K)${sampled ? ', draws ' + map.hits : ''}`)
      button.innerHTML = blueprint(map, door) + (sampled && map.hits > 1 ? `<span>×${map.hits}</span>` : '')
      button.onpointerenter = e => { if (e.pointerType === 'mouse') preview(i) }
      button.onfocus = () => { if (button.matches(':focus-visible')) preview(i) }
      button.onblur = e => { if (!plans.contains(e.relatedTarget as Node | null)) preview(pinned) }
      button.onclick = () => {
        cue('dropletPlink')
        pinned = i
        pinnedOpen = false
        select(tiles, pinned)
        preview(i, true)
      }
      button.onkeydown = e => {
        const columns = getComputedStyle(plans).gridTemplateColumns.split(' ').length
        const target = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - columns,
          ArrowDown: i + columns, Home: 0, End: all.length - 1 }[e.key]
        if (target === undefined) return
        e.preventDefault()
        tiles[target]?.focus()
      }
      return button
    })
    function preview(i: number, replay = false) {
      if (i === current && !replay) return
      current = i
      const map = all[i]
      tiles.forEach((tile, j) => {
        tile.tabIndex = i === j ? 0 : -1
        tile.toggleAttribute('data-preview', i === j)
      })
      const draws = map.hits === 1 ? '1 draw' : map.hits + ' draws'
      get('.dv-id').innerHTML = `<strong>${title(i)}</strong><small>id ${map.id}</small><br>Key in room ${map.key} (K)${sampled ? ' · ' + draws : ''}`
      setDoor(i === pinned && pinnedOpen)
      floor.carve(map, door, sampled, open)
    }
    plans.append(...tiles)
    plans.onpointerleave = () => preview(pinned)
    select(tiles, pinned)
    preview(pinned)
  }

  const max = 0xffff_ffff_ffff_ffffn
  function sample() {
    const value = /^\d{1,20}$/.test(seed.value) ? BigInt(seed.value) : -1n
    const invalid = value < 0n || value > max
    seed.setAttribute('aria-invalid', String(invalid))
    minus.disabled = invalid || value === 0n
    plus.disabled = invalid || value === max
    get('#dv-error').textContent = invalid ? `Enter an integer from 0 to ${max}.` : ''
    if (invalid) {
      view.hidden = true
      plans.replaceChildren()
      summary.replaceChildren()
      check(0)
      return
    }
    show(fork.runScenario(2, 1, 0, value))
  }
  seed.oninput = sample
  function draw(value: bigint) {
    cue('dropletPlink')
    seed.value = String(value)
    sample()
  }
  minus.onclick = () => draw(BigInt(seed.value) - 1n)
  plus.onclick = () => draw(BigInt(seed.value) + 1n)
  // The freestanding module consumes a uint64. Entropy comes from the host.
  random.onclick = () => draw(crypto.getRandomValues(new BigUint64Array(1))[0])
  function mode(i: number) {
    select(modes, i)
    get('.dv-seeds').hidden = i !== 1
    generate(i ? 53 : 54)
    if (i) sample()
    else show(fork.runScenario(2))
  }
  modes.forEach((button, i) => {
    button.onclick = () => { cue('diverterSnap'); mode(i) }
  })
  mode(0)
}
