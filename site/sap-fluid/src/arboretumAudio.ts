// Tactile foley for the Mechanical Arboretum: five small physical events and the room they share.
//
// Each cue is rendered once into PCM from contact forces, damped modes and filtered grains, then
// played through Web Audio. The offline renderer (render.ts) mixes the same PCM through the same
// room response, so its WAV files are what a visitor hears.

export const RATE = 48000

export type Cue = "diverterSnap" | "dropletPlink" | "amberFreeze" | "tamperCrack" | "slideThunk"
export const CUES: readonly Cue[] = ["diverterSnap", "dropletPlink", "amberFreeze", "tamperCrack", "slideThunk"]

export interface Stereo { l: Float32Array; r: Float32Array }
/** One physical part of a cue, kept apart so its level and decay can be measured alone. */
export interface Layer extends Stereo {
  name: string
  /** Its peak in dB against the cue's main hit. */
  level: number
}

const frames = (ms: number) => Math.round(ms * RATE / 1000)
const db = (v: number) => Math.pow(10, v / 20)

/* ---------------------------------------------------------------- chance */

/** Seeded noise and jitter. Take 0 is the nominal hit; later takes vary by a few percent. */
class Chance {
  #s: number
  readonly #spread: number
  constructor(seed: number, spread: number) { this.#s = seed >>> 0; this.#spread = spread }
  /** Uniform in [0, 1). */
  next(): number {
    let t = this.#s = (this.#s + 0x6d2b79f5) >>> 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  noise(): number { return this.next() * 2 - 1 }
  between(a: number, b: number): number { return a + (b - a) * this.next() }
  /** Up to `most` either way on a varied take, and nothing on take 0. */
  sway(most: number): number { return this.noise() * (this.#spread && most) }
  /** `v` moved by at most this take's spread. */
  near(v: number): number { return v * (1 + this.noise() * this.#spread) }
}

/* ---------------------------------------------------------------- parts */

const blank = (ms: number): Stereo => ({ l: new Float32Array(frames(ms)), r: new Float32Array(frames(ms)) })

/** Equal-power gains, unity at the centre. */
const sides = (pan: number): [number, number] => {
  const a = (pan + 1) * Math.PI / 4
  return [Math.SQRT2 * Math.cos(a), Math.SQRT2 * Math.sin(a)]
}

/**
 * The force of two bodies meeting: a smooth pulse of unit area. A longer contact is a softer one,
 * because the pulse cannot excite modes much above its own width. `grit` roughens the surface.
 */
function contact(c: Chance, ms: number, grit: number): Float64Array {
  const n = Math.max(3, frames(ms)), f = new Float64Array(n)
  let area = 0
  for (let i = 0; i < n; i++) area += f[i] = (1 - Math.cos(2 * Math.PI * i / n)) * (1 + grit * c.noise())
  for (let i = 0; i < n; i++) f[i]! /= area
  return f
}

interface Mode {
  hz: number
  /** Milliseconds to fall 60 dB. */
  t60: number
  amp: number
  /** Where the pitch settles, and the time constant of the glide in ms. */
  to?: number
  glide?: number
  /** Depth of a 70 Hz shiver that dies with the sound, as a liquid surface does. */
  shiver?: number
  pan?: number
}

/**
 * Drive damped resonators with a force. What we hear is how fast the body moves, not how far it was
 * pushed, so a slow push makes no thump of its own.
 */
function ring(out: Stereo, at: number, force: Float64Array, modes: readonly Mode[]): void {
  const start = frames(at), n = out.l.length
  for (const m of modes) {
    const keep = Math.pow(10, -3000 / (m.t60 * RATE)), glide = (m.glide ?? 1) * RATE / 1000
    const [gl, gr] = sides(m.pan ?? 0)
    let re = 0, im = 0, w = 2 * Math.PI * m.hz / RATE, c = Math.cos(w) * keep, s = Math.sin(w) * keep
    for (let i = 0; start + i < n; i++) {
      if (m.to !== undefined || m.shiver) {
        let hz = m.to === undefined ? m.hz : m.to * Math.pow(m.hz / m.to, Math.exp(-i / glide))
        if (m.shiver) hz *= 1 + m.shiver * Math.exp(-i / (RATE * 0.03)) * Math.sin(2 * Math.PI * 70 * i / RATE)
        w = 2 * Math.PI * hz / RATE
        c = Math.cos(w) * keep
        s = Math.sin(w) * keep
      }
      const x = c * re - s * im + (force[i] ?? 0)
      const was = im
      im = s * re + c * im
      re = x
      const v = m.amp * (im - was) / w
      out.l[start + i]! += v * gl
      out.r[start + i]! += v * gr
    }
  }
}

type Shape = "low" | "band" | "high"

/** A state-variable filter that stays stable while its cutoff moves. */
function filter(shape: Shape, hz: number | ((ms: number) => number), q: number): (x: number, i: number) => number {
  let a = 0, b = 0, g = 0
  if (typeof hz === "number") g = Math.tan(Math.PI * hz / RATE)
  return (x, i) => {
    if (typeof hz !== "number") g = Math.tan(Math.PI * hz(i * 1000 / RATE) / RATE)
    const k = 1 / q, d = 1 / (1 + g * (g + k))
    const v1 = d * (a + g * (x - b)), v2 = b + g * v1
    a = 2 * v1 - a
    b = 2 * v2 - b
    return shape === "low" ? v2 : shape === "band" ? k * v1 : x - k * v1 - v2
  }
}

interface Grain { hz: number; q: number; attack: number; t60: number; amp: number; pan?: number }

/** One tiny scrape or fracture: noise that is loud for an instant, heard through a narrow gap. Its peak is `amp`. */
function grain(out: Stereo, c: Chance, at: number, g: Grain): void {
  const start = frames(at), attack = Math.max(1, g.attack * RATE / 1000), k = 6.9078 * 1000 / (g.t60 * RATE)
  const f1 = filter("band", g.hz, g.q), f2 = filter("band", g.hz, g.q)
  const [gl, gr] = sides(g.pan ?? 0), x: number[] = []
  let top = 0
  for (let i = 0; start + i < out.l.length; i++) {
    const env = Math.min(1, i / attack) * Math.exp(-i * k)
    if (i > attack && env < 1e-6) break
    const v = f2(f1(c.noise() * env, i), i)
    x.push(v)
    top = Math.max(top, Math.abs(v))
  }
  // So short a burst of noise lands anywhere in a 6 dB range. Pin it, or the order of the ticks is luck.
  x.forEach((v, i) => {
    out.l[start + i]! += v * gl * g.amp / top
    out.r[start + i]! += v * gr * g.amp / top
  })
}

const each = (s: Stereo, f: (x: Float32Array) => void): void => { f(s.l); f(s.r) }

function through(s: Stereo, shape: Shape, hz: number, q = Math.SQRT1_2): void {
  each(s, x => { const f = filter(shape, hz, q); for (let i = 0; i < x.length; i++) x[i] = f(x[i]!, i) })
}

/** Lean on the material: soft saturation adds the overtones small speakers need to carry a low thud. */
function lean(s: Stereo, amount: number): void {
  const p = peak(s) || 1
  each(s, x => { for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! / p * amount) / amount })
}

const peak = (s: Stereo): number => {
  let p = 0
  each(s, x => { for (const v of x) p = Math.max(p, Math.abs(v)) })
  return p
}

function scale(s: Stereo, g: number): void { each(s, x => { for (let i = 0; i < x.length; i++) x[i]! *= g }) }

const part = (name: string, s: Stereo, level: number): Layer => ({ name, level, ...s })

/* ---------------------------------------------------------------- cues */

/** A brass flapper throws, meets its stop, and settles once. */
function diverterSnap(c: Chance): Layer[] {
  const ms = 110
  const strike = blank(ms)
  grain(strike, c, 0, { hz: c.near(4300), q: 1.5, attack: 0.12, t60: 4, amp: 1, pan: -0.06 })
  const brass = blank(ms)
  ring(brass, 0, contact(c, c.near(0.22), 0.5), [
    { hz: c.near(1370), t60: 24, amp: 0.8, pan: -0.2 },
    { hz: c.near(2290), t60: 19, amp: 0.9, pan: 0.18 },
    { hz: c.near(3180), t60: 15, amp: 1, pan: -0.12 },
    { hz: c.near(4470), t60: 11, amp: 0.8, pan: 0.22 },
    { hz: c.near(5790), t60: 8, amp: 0.6, pan: -0.25 },
  ])
  const body = blank(ms)
  ring(body, 0.2, contact(c, c.near(1.1), 0.4), [
    { hz: c.near(380), to: 165, glide: 9, t60: 50, amp: 1 },
    { hz: c.near(655), to: 430, glide: 7, t60: 30, amp: 0.5, pan: 0.1 },
    { hz: c.near(1010), t60: 17, amp: 0.4, pan: -0.1 },
  ])
  lean(body, 1.2)
  const settle = blank(ms), at = c.near(16)
  grain(settle, c, at, { hz: c.near(3500), q: 1.4, attack: 0.2, t60: 3.2, amp: 0.5, pan: 0.12 })
  ring(settle, at, contact(c, 0.5, 0.4), [
    { hz: c.near(240), to: 180, glide: 8, t60: 24, amp: 0.6 },
    { hz: c.near(1560), t60: 13, amp: 0.4, pan: 0.2 },
  ])
  return [part("strike", strike, -1), part("brass", brass, -8), part("body", body, 0), part("settle", settle, -8)]
}

/** A heavy amber drop closes over a bubble inside a glass pipe. */
function dropletPlink(c: Chance): Layer[] {
  const ms = 130
  const lip = blank(ms)
  grain(lip, c, 0, { hz: c.near(1150), q: 0.9, attack: 0.9, t60: 7, amp: 1, pan: -0.05 })
  const bubble = blank(ms) // Liquid is smooth, so its contacts carry no grit.
  ring(bubble, 1.2, contact(c, c.near(2.6), 0), [
    { hz: c.near(450), to: 760, glide: 13, t60: 72, amp: 1, shiver: 0.05 },
    { hz: c.near(505), to: 822, glide: 15, t60: 50, amp: 0.45, shiver: 0.07, pan: -0.15 },
    { hz: c.near(930), to: 1410, glide: 12, t60: 32, amp: 0.45, pan: 0.12 },
  ])
  // A second, smaller bubble pinches off behind the first.
  const satellite = blank(ms)
  ring(satellite, c.near(15), contact(c, 1.8, 0), [{ hz: c.near(690), to: 1080, glide: 9, t60: 34, amp: 1, shiver: 0.06, pan: 0.2 }])
  const gulp = blank(ms)
  ring(gulp, 0.6, contact(c, 3.4, 0), [{ hz: c.near(205), to: 285, glide: 16, t60: 52, amp: 1 }])
  const pipe = blank(ms)
  ring(pipe, 0.8, contact(c, 0.5, 0.6), [
    { hz: c.near(1870), t60: 18, amp: 1, pan: -0.3 },
    { hz: c.near(2710), t60: 12, amp: 0.3, pan: 0.3 },
  ])
  through(lip, "low", 1500)
  through(pipe, "low", 2600)
  return [part("lip", lip, -17), part("bubble", bubble, 0), part("satellite", satellite, -9), part("gulp", gulp, -11), part("pipe", pipe, -20)]
}

/** No disc is quite round, so each of its modes is a close pair. Their slow turn is the shimmer. */
const SPLIT = 1.0035

/** A brass collar presses shut, and the resin inside it sets to glass. */
function amberFreeze(c: Chance): Layer[] {
  const ms = 340
  const seal = blank(ms), seat = c.near(8.5)
  grain(seal, c, 0, { hz: c.near(2900), q: 1.3, attack: 0.15, t60: 3.4, amp: 0.5, pan: -0.05 })
  ring(seal, 0, contact(c, c.near(0.45), 0.15), [
    { hz: c.near(610), to: 540, glide: 5, t60: 15, amp: 1 },
    { hz: c.near(1730), t60: 11, amp: 0.6, pan: -0.15 },
    { hz: c.near(2870), t60: 9, amp: 0.5, pan: 0.15 },
  ])
  grain(seal, c, seat, { hz: c.near(3700), q: 1.6, attack: 0.1, t60: 2.4, amp: 0.3, pan: 0.1 })
  ring(seal, seat, contact(c, 0.3, 0.15), [{ hz: c.near(1240), t60: 8, amp: 0.35, pan: 0.1 }])
  // The modes of a thick glass disc. Each stands more than a critical band from the next, because
  // nearer ones beat against each other and growl. As the resin stiffens they rise into pitch, the
  // low ones first.
  const glass = blank(ms), root = c.near(640), rise = frames(9)
  const modes = [[1, -5, 240, 0], [1.694, -0.5, 258, -0.2], [2.306, 0, 262, 0.24], [2.89, -8, 215, -0.35], [3.66, -4.5, 212, 0.36], [4.625, -9, 180, -0.42], [5.61, -12, 150, 0.45]] as const
  modes.forEach(([ratio, level, t60, pan], i) => {
    const hz = root * ratio * (1 + c.sway(0.004)), late = 4 + 2.4 * i, note = blank(ms)
    ring(note, late, contact(c, 0.2, 0), [
      { hz: hz * 0.982, to: hz, glide: 13, t60, amp: 1, pan: pan - 0.12 },
      { hz: hz * 0.982 * SPLIT, to: hz * SPLIT, glide: 13, t60: t60 * 0.92, amp: 0.45, pan: pan + 0.3 },
    ])
    each(note, x => { for (let k = 0; k < rise; k++) x[frames(late) + k]! *= 0.5 - 0.5 * Math.cos(Math.PI * k / rise) })
    scale(note, db(level + c.sway(1.5)) / peak(note))
    each(note, x => { const y = x === note.l ? glass.l : glass.r; x.forEach((v, k) => { y[k]! += v }) })
  })
  return [part("seal", seal, -2), part("glass", glass, 0)]
}

/** A brass pin strikes; a hairline runs through the cube, and two flakes let go. */
function tamperCrack(c: Chance): Layer[] {
  const ms = 130
  const pin = blank(ms)
  ring(pin, 0, contact(c, c.near(0.7), 0.5), [
    { hz: c.near(430), to: 250, glide: 6, t60: 28, amp: 1 },
    { hz: c.near(1240), t60: 14, amp: 0.7, pan: -0.15 },
  ])
  const fracture = blank(ms)
  grain(fracture, c, 0, { hz: c.near(4700), q: 0.9, attack: 0.04, t60: 2.2, amp: 1 })
  for (let i = 0, t = 1; i < 11 && t < 14; i++, t += c.between(0.4, 0.9 + 0.17 * i)) {
    const hz = 3000 * Math.pow(3, c.next())
    grain(fracture, c, t, { hz, q: c.between(1.6, 4), attack: 0.04, t60: c.between(0.9, 2.4), amp: c.between(0.35, 1) * Math.exp(-t / 11), pan: c.between(-0.55, 0.55) })
  }
  const stress = blank(ms)
  ring(stress, 0.6, contact(c, 0.14, 0.6), [
    { hz: c.near(2930), to: 2870, glide: 12, t60: 78, amp: 1, pan: -0.15 },
    { hz: c.near(3015), to: 2960, glide: 12, t60: 66, amp: 0.7, pan: 0.2 },
    { hz: c.near(4610), t60: 44, amp: 0.7, pan: 0.3 },
    { hz: c.near(6890), t60: 26, amp: 0.6, pan: -0.3 },
  ])
  const flakes = blank(ms)
  grain(flakes, c, 22, { hz: c.near(5200), q: 2.6, attack: 0.05, t60: 2.6, amp: 1, pan: 0.4 })
  grain(flakes, c, 41, { hz: c.near(6700), q: 3, attack: 0.05, t60: 2.2, amp: 0.6, pan: -0.45 })
  return [part("pin", pin, -10), part("fracture", fracture, 0), part("stress", stress, -12), part("flakes", flakes, -13)]
}

/** A glass-and-brass slide runs home; the cabinet takes the weight, then the latch drops. */
function slideThunk(c: Chance): Layer[] {
  const ms = 140
  const thud = blank(ms)
  ring(thud, 0, contact(c, c.near(2.4), 0.3), [{ hz: c.near(190), to: 78, glide: 12, t60: 60, amp: 1 }])
  lean(thud, 2)
  const cabinet = blank(ms)
  ring(cabinet, 0.3, contact(c, c.near(1.3), 0.5), [
    { hz: c.near(236), t60: 42, amp: 1, pan: -0.15 },
    { hz: c.near(391), t60: 31, amp: 0.8, pan: 0.2 },
    { hz: c.near(622), t60: 21, amp: 0.6, pan: -0.2 },
    { hz: c.near(1050), t60: 13, amp: 0.45, pan: 0.15 },
  ])
  const edge = blank(ms)
  grain(edge, c, 0, { hz: c.near(2500), q: 1.1, attack: 0.25, t60: 4, amp: 1, pan: 0.1 })
  const latch = blank(ms), at = c.near(18)
  grain(latch, c, at, { hz: c.near(3600), q: 1.5, attack: 0.1, t60: 3.4, amp: 0.5, pan: 0.15 })
  ring(latch, at, contact(c, 0.3, 0.5), [
    { hz: c.near(560), to: 410, glide: 5, t60: 19, amp: 0.5 },
    { hz: c.near(1980), t60: 15, amp: 0.4, pan: 0.25 },
    { hz: c.near(3340), t60: 11, amp: 0.4, pan: -0.1 },
  ])
  through(latch, "low", 7000)
  return [part("thud", thud, 0), part("cabinet", cabinet, -4.5), part("edge", edge, -13), part("latch", latch, -7)]
}

interface Recipe {
  make: (c: Chance) => Layer[]
  /** Peak of the dry cue in dBFS, set so the five sit together (README.md has the table). */
  peak: number
  /** Everything below this is rumble. */
  floor: number
  /** Milliseconds before the same cue may sound again. */
  cooldown: number
}

/** How far a take, and then each hit of it, may drift in pitch and hardness. Together they stay within 4%. */
const DRIFT = 0.02

const RECIPES: Record<Cue, Recipe> = {
  diverterSnap: { make: diverterSnap, peak: -3, floor: 105, cooldown: 45 },
  dropletPlink: { make: dropletPlink, peak: -5, floor: 120, cooldown: 60 },
  amberFreeze: { make: amberFreeze, peak: -8, floor: 300, cooldown: 240 },
  tamperCrack: { make: tamperCrack, peak: -2, floor: 150, cooldown: 130 },
  slideThunk: { make: slideThunk, peak: -2.5, floor: 38, cooldown: 120 },
}

/** The parts of one dry hit at their final level. They add up to `renderDry`. */
export function renderLayers(cue: Cue, take = 0): Layer[] {
  const r = RECIPES[cue], layers = r.make(new Chance(CUES.indexOf(cue) * 7919 + take * 104729 + 17, take === 0 ? 0 : DRIFT))
  for (const s of layers) {
    through(s, "high", r.floor)
    scale(s, db(s.level) / (peak(s) || 1))
    // End on an exact zero.
    each(s, x => { const n = frames(12); for (let i = 0; i < n; i++) x[x.length - 1 - i]! *= 0.5 - 0.5 * Math.cos(Math.PI * i / n) })
  }
  const g = db(r.peak) / (peak(sum(layers)) || 1)
  for (const s of layers) scale(s, g)
  return layers
}

function sum(parts: readonly Stereo[]): Stereo {
  const n = parts[0]!.l.length, l = new Float32Array(n), r = new Float32Array(n)
  for (const p of parts) for (let i = 0; i < n; i++) { l[i]! += p.l[i]!; r[i]! += p.r[i]! }
  return { l, r }
}

export const renderDry = (cue: Cue, take = 0): Stereo => sum(renderLayers(cue, take))

/* ---------------------------------------------------------------- room */

/** The room's average power gain from 150 Hz to 2 kHz, where the cues have their weight, in dB. */
export const ROOM_WET = -18

/**
 * The bench the machine stands on: six early reflections a side between 4 and 28 ms, duller the
 * further they travel, over a short dark tail.
 */
export function roomResponse(rate: number = RATE): Stereo {
  const n = Math.ceil(rate * 0.2), c = new Chance(41, 0)
  const side = (taps: readonly (readonly [number, number])[]): Float32Array => {
    const x = new Float32Array(n)
    taps.forEach(([ms, gain], tap) => {
      const at = ms * rate / 1000, i0 = Math.floor(at), k = 1 - Math.exp(-2 * Math.PI * (4800 - 450 * tap) / rate)
      let a = 0, b = 0
      for (let i = i0; i < Math.min(n, i0 + rate / 100); i++) {
        a += k * ((i === i0 ? 1 - (at - i0) : i === i0 + 1 ? at - i0 : 0) - a)
        b += k * (a - b)
        x[i]! += gain * b
      }
    })
    let low = 0, dark = 0, slow = 0
    const kl = 1 - Math.exp(-2 * Math.PI * 2600 / rate), kh = 1 - Math.exp(-2 * Math.PI * 320 / rate), kd = 1 - Math.exp(-2 * Math.PI * 1400 / rate)
    for (let i = Math.floor(rate * 0.012); i < n; i++) {
      const t = i / rate, rise = Math.min(1, (t - 0.012) / 0.016), v = c.noise()
      low += kl * (v - low)
      dark += kd * (low - dark)
      const y = (low * Math.pow(10, -3 * t / 0.1) + dark * Math.pow(10, -3 * t / 0.165)) * rise
      slow += kh * (y - slow)
      x[i]! += 0.1 * (y - slow) * Math.min(1, (n - 1 - i) / (rate * 0.02))
    }
    let power = 0
    for (let k = 0; k < 48; k++) {
      const w = 2 * Math.PI * 150 * Math.pow(2000 / 150, k / 47) / rate
      // Goertzel: the response at this one frequency.
      const turn = 2 * Math.cos(w)
      let a = 0, b = 0
      for (let i = 0; i < n; i++) { const v = x[i]! + turn * a - b; b = a; a = v }
      power += (a * a + b * b - turn * a * b) / 48
    }
    const g = db(ROOM_WET) / Math.sqrt(power)
    for (let i = 0; i < n; i++) x[i]! *= g
    return x
  }
  return {
    l: side([[4.3, 1], [8.9, -0.72], [13.7, 0.6], [18.3, 0.46], [23.9, -0.36], [27.6, 0.3]]),
    r: side([[5.2, 0.94], [7.7, 0.7], [14.8, -0.58], [17.1, 0.47], [22.6, 0.38], [28, -0.28]]),
  }
}

/* ---------------------------------------------------------------- Web Audio */

/** How many versions of each cue are dealt in turn. */
export const TAKES = 5
const takes = new Map<string, AudioBuffer>()

function buffer(s: Stereo, sampleRate: number): AudioBuffer {
  const b = new AudioBuffer({ numberOfChannels: 2, length: s.l.length, sampleRate })
  b.getChannelData(0).set(s.l)
  b.getChannelData(1).set(s.r)
  return b
}

function takeBuffer(cue: Cue, take: number): AudioBuffer {
  const key = `${cue}:${take}`
  let b = takes.get(key)
  if (!b) takes.set(key, b = buffer(renderDry(cue, take), RATE))
  return b
}

/** Render the takes while the page is idle, one at a time, so no hit waits for its own synthesis. */
function prepare(): void {
  const idle = window.requestIdleCallback?.bind(window) ?? ((fn: () => void) => window.setTimeout(fn, 60))
  const left = Array.from({ length: TAKES }, (_, take) => CUES.map(cue => [cue, take] as const)).flat()
  const next = () => { const job = left.shift(); if (job) { takeBuffer(...job); idle(next) } }
  idle(next)
}

/** The shared bus: what goes in comes out dry, plus the room. */
export function roomBus(ac: BaseAudioContext, out: AudioNode): GainNode {
  const input = ac.createGain(), room = ac.createConvolver()
  room.normalize = false
  room.buffer = buffer(roomResponse(ac.sampleRate), ac.sampleRate)
  input.connect(out)
  input.connect(room).connect(out)
  return input
}

export interface Hit {
  /** -1 (left) to 1 (right), held to 0.6 so nothing leaves the machine. */
  pan?: number
  /** 0 to 1. */
  gain?: number
}

/** Play one take into any context, live or offline. */
export function strike(ac: BaseAudioContext, bus: AudioNode, cue: Cue, take = 0, rate = 1, hit: Hit = {}): void {
  const src = ac.createBufferSource(), level = ac.createGain(), pan = ac.createStereoPanner()
  src.buffer = takeBuffer(cue, take)
  src.playbackRate.value = rate
  level.gain.value = Math.max(0, Math.min(1, hit.gain ?? 1))
  pan.pan.value = Math.max(-0.6, Math.min(0.6, hit.pan ?? 0))
  src.connect(level).connect(pan).connect(bus)
  src.onended = () => { src.disconnect(); level.disconnect(); pan.disconnect() }
  src.start()
}

const MUTE_KEY = "sap:sound-muted"
/** A hit that waited longer than this for the audio device is stale. */
const STALE_MS = 90

export interface ArboretumAudio {
  /** Sound a cue. Returns whether it was accepted. */
  play(cue: Cue, hit?: Hit): boolean
  /** Call inside a click or key press to open the audio device ahead of the first cue. */
  unlock(): void
  readonly muted: boolean
  setMuted(muted: boolean): void
  toggleMuted(): boolean
  subscribe(fn: () => void): () => void
}

/**
 * The page's one player. It stays silent and opens nothing until the visitor has clicked or
 * pressed a key, while the tab is hidden, and while muted. A visitor who prefers reduced motion
 * starts muted and can still turn sound on.
 */
export function arboretumAudio(volume = 0.32): ArboretumAudio {
  let ac: AudioContext | undefined, master: GainNode | undefined, bus: GainNode | undefined
  const last = new Map<Cue, number>(), bags = new Map<Cue, number[]>(), subs = new Set<() => void>()
  let muted = false
  try {
    const kept = localStorage.getItem(MUTE_KEY)
    muted = kept === null ? matchMedia("(prefers-reduced-motion: reduce)").matches : kept === "1"
  } catch {}
  if (!muted) prepare()

  function open(): AudioContext | undefined {
    if (ac) return ac
    // Browsers refuse, and log, a context opened before any gesture.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return undefined
    try { ac = new AudioContext({ latencyHint: "interactive" }) } catch { return undefined }
    master = ac.createGain()
    master.gain.value = muted ? 0 : volume
    master.connect(ac.destination)
    bus = roomBus(ac, master)
    return ac
  }

  /** Deal every take once before any repeats, and never the same one twice running. */
  function deal(cue: Cue): number {
    let bag = bags.get(cue)
    if (!bag) bags.set(cue, bag = [])
    if (bag.length <= 1) {
      const held = bag[0]
      const fresh = Array.from({ length: TAKES }, (_, i) => i).filter(i => i !== held)
      for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j]!, fresh[i]!] }
      bag.unshift(...fresh)
    }
    return bag.pop()!
  }

  const api: ArboretumAudio = {
    play(cue, hit = {}) {
      const now = performance.now()
      if (muted || document.hidden || now - (last.get(cue) ?? -1e9) < RECIPES[cue].cooldown) return false
      const live = open()
      if (!live || !bus) return false
      last.set(cue, now)
      const to = bus, sound = () => strike(live, to, cue, deal(cue), 1 + (Math.random() * 2 - 1) * DRIFT, hit)
      if (live.state === "running") sound()
      else void live.resume().then(() => { if (!muted && performance.now() - now < STALE_MS) sound() }, () => {})
      return true
    },
    unlock() {
      const live = open()
      if (live && live.state !== "running") void live.resume().catch(() => {})
    },
    get muted() { return muted },
    setMuted(next) {
      muted = next
      if (!next) prepare()
      try { localStorage.setItem(MUTE_KEY, next ? "1" : "0") } catch {}
      if (ac && master) {
        master.gain.cancelScheduledValues(ac.currentTime)
        master.gain.setTargetAtTime(next ? 0 : volume, ac.currentTime, 0.008)
      }
      for (const fn of subs) fn()
    },
    toggleMuted() { api.setMuted(!muted); return muted },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn) } },
  }
  return api
}
