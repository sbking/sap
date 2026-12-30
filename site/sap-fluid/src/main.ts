import './styles.css'
import './workbench.css'
import { TravertineScene, ease } from './TravertineScene'
import { buttons, cue, el, tabs } from './ui'
import { loadRuntime } from './runtime'
import { mountBranch, mountFreeze } from './effects'
import { mountLease } from './lease'
import { mountWorkflow } from './workflow'

mountBranch()
tabs()
mountWorkflow()
loadRuntime().then(({ fork, bytes }) => {
  mountFreeze(fork, bytes)
  mountLease(fork, bytes)
}, () => {
  document.querySelectorAll('.pending').forEach(node => {
    node.textContent = 'Could not open sap_fork.wasm or lease.capsule. Reload to try again.'
  })
})

const canvas = document.querySelector('canvas')!
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
if (gl?.getExtension('EXT_color_buffer_float')) start(new TravertineScene(canvas, gl))

function start(scene: TravertineScene) {
  const track = el('sap')
  const article = document.querySelector('article')!
  const stage = track.querySelector<HTMLElement>('.stage')!
  const world = stage.querySelector<HTMLElement>('.world')!
  const sections = [el('opening'), el('lineage')]
  const switches = buttons('valves')
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  const coarse = matchMedia('(pointer: coarse)')
  let still = preference.matches
  let target = 0, progress = 0, velocity = 0, last = 0, request = 0
  let dirty = true, lost = false, visible = true
  let stageHeight = 0, lift = 0, narrow = false
  const excess = sections.map(() => 0)
  const tools = stage.querySelector<HTMLElement>('.tools')!
  const marker = el('blood')
  track.prepend(marker)
  track.classList.add('live')

  function wake() {
    if (!request && visible && !document.hidden && !lost) request = requestAnimationFrame(draw)
  }
  function scroll() {
    if (lost) return
    const rect = track.getBoundingClientRect()
    target = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - stageHeight)))
    visible = article.getBoundingClientRect().top > 0 && rect.top < innerHeight
    if (!visible) {
      if (progress !== target) {
        progress = target
        layout()
      }
      last = 0
      velocity = 0
      dirty = true
    }
    wake()
  }
  function measure() {
    if (lost) return
    stageHeight = stage.clientHeight
    narrow = stage.clientWidth / stageHeight <= 1.12
    sections.forEach((s, i) => {
      excess[i] = Math.max(0, s.offsetHeight + (narrow ? stageHeight * 0.08 + 60 : 48) - stageHeight)
    })
    // Reserve a little more of the original portrait shot for the longer opening.
    lift = narrow ? Math.max(0, sections[0].offsetHeight + 28 - stageHeight * 0.43) : 0
    scene.resize()
    marker.style.top = (track.offsetHeight - stageHeight) * 0.56 + 'px'
    dirty = true
    scroll()
  }
  function layout() {
    const p = progress
    const opacity = [
      1 - ease(0.21, 0.306, p),
      ease(0.439, 0.477, p) * (1 - ease(0.648, 0.708, p)),
    ]
    const offset = Math.min(stageHeight * 0.24, lift) * opacity[0]
    world.style.transform = offset ? 'translateY(' + offset + 'px)' : ''
    const showTools = Math.max(...opacity)
    tools.style.opacity = String(showTools)
    tools.inert = showTools < 0.5
    // Oversized text scrolls through each shot even in landscape or at high zoom.
    const fractions = [ease(0, 0.2, p), ease(0.48, 0.64, p)]
    sections.forEach((s, i) => {
      s.inert = opacity[i] < 0.5
      s.style.opacity = String(opacity[i])
      s.style.transform = excess[i] ? 'translateY(' + (excess[i] * ((narrow ? 0 : 0.5) - fractions[i])) + 'px)' : ''
    })
    switches.forEach((button, i) => {
      const [x, y] = scene.projectGate(i)
      button.hidden =
        (i < 2 ? p > 0.29 : p < 0.45 || p > 0.658) ||
        x < 22 || y + offset < 22 || x > innerWidth - 22 || y + offset > stageHeight - 22
      button.style.transform = `translate(${x}px,${y}px)`
    })
  }
  function draw(now: number) {
    request = 0
    if (!visible) return
    const dt = last ? Math.min((now - last) * 0.001, 0.07) : 1 / 60
    last = now
    const previous = progress
    const delta = progress - target
    // Touch already carries OS inertia. Smooth only discrete desktop input.
    if (still || coarse.matches || (Math.abs(delta) < 0.00005 && Math.abs(velocity) < 0.0001)) {
      progress = target
      velocity = 0
    } else {
      const frequency = 22
      const decay = Math.exp(-frequency * dt)
      const b = velocity + frequency * delta
      progress = target + (delta + b * dt) * decay
      velocity = (velocity - frequency * b * dt) * decay
    }
    scene.draw(dt, progress, still)
    if (progress !== previous || dirty) layout()
    dirty = false
    if (!still) wake()
  }
  function motion() {
    const button = el('motion')
    button.setAttribute('aria-label', still ? 'Play motion' : 'Pause motion')
    button.querySelector('path')!.setAttribute('d', still ? 'M7 4L19 12 7 20Z' : 'M8 5v14M16 5v14')
    dirty = true
    wake()
  }
  preference.addEventListener('change', () => {
    still = preference.matches
    motion()
  })
  el('motion').onclick = () => {
    still = !still
    motion()
  }
  switches.forEach((button, i) => {
    button.onclick = () => {
      const route = !scene.sim.routes[i]
      scene.sim.routes[i] = route
      button.setAttribute('aria-pressed', String(route))
      cue()
      wake()
    }
  })
  function ripple(e: PointerEvent) {
    if (still || lost) return false
    // The original ray caster uses viewport coordinates. Map back into the sticky canvas.
    const top = canvas.getBoundingClientRect().top
    return scene.ripple(top ? new PointerEvent(e.type, {
      clientX: e.clientX, clientY: e.clientY - top, movementX: e.movementX,
      movementY: e.movementY, buttons: e.buttons,
    }) : e, progress)
  }
  canvas.addEventListener('pointermove', ripple)
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId)
    if (ripple(e)) cue('dropletPlink')
  })
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    lost = true
    cancelAnimationFrame(request)
    track.classList.remove('live')
    tools.inert = false
    tools.removeAttribute('style')
    stage.insertBefore(marker, sections[1])
    marker.removeAttribute('style')
    sections.forEach(s => {
      s.inert = false
      s.removeAttribute('style')
    })
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  document.addEventListener('visibilitychange', () => {
    last = 0
    wake()
  })
  window.addEventListener('scroll', scroll, { passive: true })
  window.addEventListener('resize', measure)
  const observer = new ResizeObserver(measure)
  for (const s of [stage, ...sections]) observer.observe(s)
  motion()
  measure()
  progress = target
}
