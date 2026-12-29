import './styles.css'
import { TravertineScene, ease } from './TravertineScene'

const element = (id: string) => document.getElementById(id)!
const canvas = document.querySelector('canvas')!
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
if (gl?.getExtension('EXT_color_buffer_float')) start(new TravertineScene(canvas, gl))

function start(scene: TravertineScene) {
  const sections = Array.from(document.querySelectorAll('section'))
  const switches = Array.from(document.querySelectorAll<HTMLButtonElement>('.valves button'))
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  let still = preference.matches
  let target = 0,
    progress = 0,
    velocity = 0,
    last = 0,
    request = 0
  let dirty = true,
    lost = false
  document.body.classList.add('live')

  function wake() {
    if (!request && !document.hidden && !lost) request = requestAnimationFrame(draw)
  }
  function scroll() {
    target = Math.min(
      1,
      Math.max(0, scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)),
    )
    wake()
  }
  function layout() {
    const p = progress
    const opacity = [
      1 - ease(0.26, 0.326, p),
      ease(0.326, 0.369, p) * (1 - ease(0.391, 0.439, p)),
      ease(0.439, 0.477, p) * (1 - ease(0.648, 0.715, p)),
      ease(0.738, 0.797, p),
    ]
    document.body.style.setProperty('--shade', String(ease(0.266, 0.365, p) * (1 - ease(0.683, 0.769, p))))
    sections.forEach((s, i) => {
      s.inert = opacity[i] < 0.5
      s.style.opacity = String(opacity[i])
    })
    switches.forEach((button, i) => {
      const [x, y] = scene.projectGate(i)
      button.hidden =
        (i < 2 ? p > 0.29 : p < 0.45 || p > 0.658) ||
        x < 22 ||
        y < 22 ||
        x > innerWidth - 22 ||
        y > innerHeight - 22
      button.style.transform = `translate(${x}px,${y}px)`
    })
  }
  function draw(now: number) {
    request = 0
    const dt = last ? Math.min((now - last) * 0.001, 0.07) : 1 / 60
    last = now
    const previous = progress
    const delta = progress - target
    const decay = Math.exp(-11 * dt)
    const b = velocity + 11 * delta
    progress = target + (delta + b * dt) * decay
    velocity = (velocity - 11 * b * dt) * decay
    if (still || (Math.abs(delta) < 0.00005 && Math.abs(velocity) < 0.0001)) {
      progress = target
      velocity = 0
    }
    scene.draw(dt, progress, still)
    if (progress !== previous || dirty) layout()
    dirty = false
    if (!still) wake()
  }
  function motion() {
    const button = element('motion')
    button.setAttribute('aria-label', still ? 'Play motion' : 'Pause motion')
    button.querySelector('path')!.setAttribute('d', still ? 'M7 4L19 12 7 20Z' : 'M8 5v14M16 5v14')
    dirty = true
    wake()
  }
  preference.addEventListener('change', () => {
    still = preference.matches
    motion()
  })
  element('motion').onclick = () => {
    still = !still
    motion()
  }
  element('scroll').onclick = () =>
    window.scrollTo({
      top: (document.documentElement.scrollHeight - innerHeight) * 0.38,
      behavior: still ? 'instant' : 'smooth',
    })
  function setBranch(active: boolean) {
    scene.sim.branch(active)
    element('branch').setAttribute('aria-pressed', String(active))
    switches.forEach((el, i) => el.setAttribute('aria-pressed', String(scene.sim.routes[i])))
    wake()
  }
  element('branch').onclick = () => setBranch(true)
  element('rewind').onclick = () => setBranch(false)
  switches.forEach((button, i) => {
    button.onclick = () => {
      const route = !scene.sim.routes[i]
      scene.sim.routes[i] = route
      button.setAttribute('aria-pressed', String(route))
      wake()
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!still) scene.ripple(e, progress)
  })
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    if (!still) scene.ripple(e, progress)
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    cancelAnimationFrame(request)
    document.body.classList.remove('live')
    sections.forEach((s) => {
      s.inert = false
      s.style.removeProperty('opacity')
    })
  })
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  document.addEventListener('visibilitychange', () => {
    last = 0
    wake()
  })
  window.addEventListener('scroll', scroll, { passive: true })
  window.addEventListener('resize', () => {
    scene.resize()
    dirty = true
    scroll()
  })
  motion()
  scroll()
  progress = target
}
