import protocol from '../../../examples/verify-fork/lease.blood?raw'
import type { Fork, Report, Trace } from './runtime'
import { source } from './source'
import { cue } from './ui'
import './leaseLab.css'

type Checkpoint = Extract<ReturnType<Fork['probeCapsule']>, { valid: true }>
type Lease = NonNullable<Trace[number]['lease']>
type Branch = Checkpoint['siblings'][number]

const marks = {
  replay: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4l13 8-13 8Z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5ZM12 14v3',
  storage: 'M3 6c0-5 18-5 18 0s-18 5-18 0v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
  client: 'M2 4h20v13H2ZM8 21h8M12 17v4M6 8l3 2-3 2M12 13h4',
  save: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  open: 'M3 18V5h7l2 3h9v3M3 20l3-8h16l-3 8Z',
  flip: 'm14 2-10 12h7l-1 8 10-12h-7Z',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  write: 'M3 5h5q4 0 4 4v6q0 4 4 4h5m-4-4 4 4-4 4',
  cancel: 'M3 5h5q4 0 4 4v6q0 4-4 4H3m4-4-4 4 4 4',
}

function icon(name: keyof typeof marks) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" class="ls-icon"><path d="${marks[name]}"/></svg>`
}

const hex = (v: number) => v.toString(16).padStart(2, '0')
const decide = (n: number) => `${n} decision${n === 1 ? '' : 's'}`
const clamp = (n: number) => Math.max(0, Math.min(1, n))

// The four rails share the six detents below the scope. Interpolation is only
// presentation time. Each settled readout is a lease from the Wasm trace.
function scope(stage: HTMLElement, prefix: Trace, id: string) {
  const svg = stage.querySelector('svg')!
  const count = prefix.length + 1
  const y = [42, 104, 166, 228]
  let x: number[] = []
  let width = 0
  let moveA: (distance: number) => void, moveB: (distance: number) => void
  let takeA = 0, takeB = 0, stopA = 0, endA = 0, endB = 0
  const find = <T extends SVGElement>(name: string) => svg.querySelector<T>('.ls-' + name)!
  const amber = '#ffbb55', green = '#63e4ae', red = '#ff796f'

  function render() {
    width = stage.clientWidth
    if (!width) return
    const compact = width < 540
    const start = compact ? 68 : 113
    const dx = (width - start - 8) / count
    x = Array.from({ length: count }, (_, i) => start + dx * (i + .5))
    stage.style.setProperty('--ls-start', start + 'px')
    svg.setAttribute('viewBox', `0 0 ${width} 270`)
    const rails = ['Client A', 'Lock', 'Client B', 'Storage'].map((name, i) => {
      const symbol = (['client', 'lock', 'client', 'storage'] as const)[i]
      return `<g transform="translate(0 ${y[i]})">
        <path d="M${start} 0H${width - 8}" stroke="#080705" stroke-width="7"/>
        <path d="M${start} 0H${width - 8}" stroke="#80725f" stroke-width="1.2"/>
        ${x.map(v => `<path d="M${v-3} -3h6v6h-6Z" fill="#141210" stroke="#9b8c78"/>`).join('')}
        ${compact ? '' : `<path d="${marks[symbol]}" transform="translate(11 -11) scale(.9)" class="ls-glyph"/>`}
        <g transform="translate(${compact ? 7 : 40} 0)">
          <text y="-3" class="ls-name">${name}</text>
          <text y="14" class="ls-value"></text>
        </g></g>`
    }).join('')
    const a = prefix[0].lease!.a, b = prefix.at(-1)!.lease!.b
    function chip(name: string, label: string, color: string) {
      const w = compact ? 52 : 68
      return `<g class="ls-${name}" style="color:${color}">
        <rect x="${-w/2}" y="-12" width="${w}" height="24" rx="7" stroke="currentColor" fill="#17120d"/>
        <rect x="${1-w/2}" y="-11" width="${w-2}" height="22" rx="6" fill="currentColor" opacity=".16"/>
        <path d="M${5-w/2} -6v12M${w/2-5} -6v12" stroke="currentColor" opacity=".62"/>
        <text text-anchor="middle" y="4" fill="currentColor">${label}</text></g>`
    }
    const trail = (name: string, color: string) =>
      `<path class="ls-${name}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`
    const frozen = x[5]
    svg.innerHTML = `<defs>
        <linearGradient id="${id}-beam"><stop stop-color="#ffb447" stop-opacity="0"/><stop offset=".5" stop-color="#ffb447" stop-opacity=".21"/><stop offset="1" stop-color="#ffb447" stop-opacity="0"/></linearGradient>
      </defs>
      ${x.map(v => `<path stroke="#463927" stroke-dasharray="2 5" d="M${v} 4v262"/>`).join('')}
      <g class="ls-cursor"><rect x="-35" width="70" height="270" fill="url(#${id}-beam)"/>
        <path d="M0 4v262" stroke="${amber}" stroke-width="1.2"/>
        <path d="M-5 2H5L0 10ZM-5 268H5L0 260Z" fill="${amber}"/></g>
      ${rails}
      <g class="ls-expire">
        <path d="M${x[2]} 49V91" stroke="${red}" stroke-dasharray="3 3"/>
        <circle cx="${x[2]}" cy="104" r="13" stroke="#9f5e50" fill="#24130f"/>
        <circle class="ls-arc" r="13" transform="translate(${x[2]} 104) rotate(-90)" stroke="${red}" stroke-width="3" stroke-dasharray="82" fill="none"/>
        <path class="ls-cross" transform="translate(${x[2]} 104)" d="M-4-4 4 4M-4 4 4-4" stroke="${red}" stroke-width="2"/>
        <text text-anchor="middle" x="${x[2]}" y="133" fill="${red}">TTL</text>
      </g>
      ${trail('a-line', amber)}${trail('b-line', green)}${trail('exit', green)}
      <circle cx="${x[0]}" cy="104" r="4" stroke="${amber}" stroke-width="2" fill="#24190c"/>
      <g class="ls-stall" transform="translate(${x[1]} 42)">
        <circle r="10" stroke="${amber}" fill="#281a0a"/>
        <path d="M-2.5-4v8M2.5-4v8" stroke="${amber}" stroke-width="2.5"/>
      </g>
      <circle class="ls-issued" cx="${x[3]}" cy="104" r="4" stroke="${green}" stroke-width="2" fill="#0d251a"/>
      <g class="ls-commit" transform="translate(${x[4]} 228)">
        <circle r="9" stroke="${green}" fill="#0d251a"/>
        <path d="M-4 0l3 3 5-6" stroke="${green}" stroke-width="2" fill="none"/>
      </g>
      <g class="ls-stop" transform="translate(${frozen} 42)">
        <circle r="17" stroke="${amber}" fill="#37230e"/>
        <path d="${marks.lock}" transform="translate(-10 -10) scale(.84)" stroke="${amber}" fill="none" stroke-width="2"/>
      </g>
      ${chip('a', 'token ' + a, amber)}${chip('b', 'token ' + b, green)}
      <g class="ls-disk"><rect y="-13" x="-31" width="62" height="26" rx="4" fill="#10291f" stroke="currentColor"/>
        <text text-anchor="middle" fill="currentColor" y="4"></text></g>`
    const [acquire, stall, , claim, write, freeze] = x
    const r = Math.min(20, dx * .42)
    const pathA = `M${acquire} 104V62Q${acquire} 42 ${acquire+r} 42`
    const pathB = `M${claim} 104V146Q${claim} 166 ${claim+r} 166`
    const length = (name: string, path: string) => {
      const line = find<SVGPathElement>(name + '-line')
      line.setAttribute('d', path)
      return line.getTotalLength()
    }
    takeA = length('a', pathA)
    stopA = takeA + stall - acquire - r
    endA = length('a', pathA + `H${freeze-r}Q${freeze} 42 ${freeze} ${42+r}V192`)
    takeB = length('b', pathB)
    endB = length('b', pathB + `H${write-r}Q${write} 166 ${write} ${166+r}V208Q${write} 228 ${write+r} 228H${freeze}`)
    moveA = route('a', endA)
    moveB = route('b', endB)
  }

  // Route one token along a rounded elbow. The endpoint of the growing
  // path and the centre of its token always share a single position.
  function route(name: string, length: number) {
    const line = find<SVGPathElement>(name + '-line')
    const token = find(name)
    line.setAttribute('stroke-dasharray', String(length))
    return (at: number) => {
      const p = line.getPointAtLength(at)
      line.setAttribute('stroke-dashoffset', String(length - at))
      token.setAttribute('transform', `translate(${p.x} ${p.y})`)
    }
  }

  function paint(t: number, state: Lease, branch?: Branch, travel = 0) {
    if (!width) return
    const [acquire, , expiry, , , freeze] = x
    const frozen = t >= prefix.length
    const cancel = branch?.choice === 1
    const failed = branch?.verdict === 'Violated'
    const corrupted = failed && travel === 1
    const pos = Math.max(0, t)
    const cursor = acquire + (freeze - acquire) * pos / prefix.length
    const stale = t >= 2
    const show = (name: string, yes: boolean) => find(name).style.visibility = yes ? '' : 'hidden'
    find('cursor').setAttribute('transform', `translate(${cursor} 0)`)
    show('expire', t >= 1)
    show('cross', stale)
    show('stop', frozen && !branch)
    show('stall', t > 4.15)
    show('issued', t > 2)
    show('commit', t >= 4 && width > 400)
    find('arc').setAttribute('stroke-dashoffset', String(clamp(t-1) * 82))
    const ease = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v))
    moveA(takeA * ease(t+1) + (stopA-takeA) * ease(t) + (endA-stopA) * ease(t-4))
    show('b', t > 2 && t < 4)
    show('b-line', t > 2)
    moveB(takeB * ease(t-2) + (endB-takeB) * ease(t-3))
    show('disk', t >= 4)
    const disk = find('disk')
    disk.setAttribute('transform', `translate(${Math.min(width-33, freeze)} 228)`)
    disk.style.color = corrupted ? red : green
    disk.querySelector('rect')!.setAttribute('fill', corrupted ? '#391312' : '#10291f')
    disk.querySelector('text')!.textContent = 'stored ' + state.stored
    show('exit', !!branch)
    show('a', !branch || travel < 1 || cancel)
    if (branch) {
      const stopX = freeze - (cancel ? (freeze - expiry) * .83 : 0) * travel
      const stopY = 192 + (cancel ? 0 : 36) * travel
      find('exit').setAttribute('d', `M${freeze} 192L${stopX} ${stopY}`)
      find('exit').setAttribute('stroke', failed ? red : green)
      find('a').setAttribute('transform', `translate(${stopX} ${stopY})`)
    }
    find('a').style.color = branch ? failed ? red : green : amber
    find('a').querySelector('text')!.textContent = cancel && travel === 1 ? 'cancel' : 'token ' + state.a
    const values = [`token ${state.a}`, `active ${state.active}`, `token ${state.b}`, `stored ${state.stored}`]
    svg.querySelectorAll('.ls-value').forEach((node, i) => {
      node.textContent = values[i]
      node.setAttribute('fill', i === 0 ? amber : i === 3 && corrupted ? red : i > 1 && state.b ? green : '#c7b9a4')
    })
  }
  render()
  return { render, paint }
}

function proof(report: Report, frozen: Lease) {
  const { completed, dedup_hits } = report.stats
  const rows = report.reach!
  const max = Math.max(...rows.map(r => r.hits))
  // The ABI provides aggregate counts, not a state graph. One strand per
  // completion, with separate returning strands for equivalent-state hits.
  const fan = (n: number, folded: boolean) => Array.from({ length: n }, (_, i) => {
    const angle = ((i+.5) / n - .5) * 2.58
    const px = 104 + Math.cos(angle) * 144
    const py = 114 + Math.sin(angle) * 103
    const end = folded ? 'Q335 114 294 114' : `C334 ${py} 327 114 423 114`
    return `<path d="M25 114C88 114 82 ${py} ${px} ${py}${end}" />
      <circle cx="${px}" cy="${py}" r="${n > 70 ? 1.3 : 2.1}"/>`
  }).join('')
  return `<div class="ls-title"><strong>${icon('shield')}${report.verdict}</strong>
      <span>${completed} completed · ${dedup_hits} folded</span></div>
    <div class="ls-plot">
      <svg aria-hidden="true" viewBox="0 0 540 228" class="ls-fan">
        <g class="ls-folds">${fan(dedup_hits, true)}</g>
        <g class="ls-strands">${fan(completed, false)}</g>
        <circle cx="25" cy="114" r="6" fill="#f6be68"/>
        <g transform="translate(455 114)">
          <circle r="76" stroke="#6797ae" stroke-dasharray="1 6" fill="none"/>
          <circle r="65" fill="#0b1519" stroke="#527581"/>
          <path d="M0-54Q22-42 45-39V-7Q44 34 0 55Q-44 34-45-7V-39Q-22-42 0-54Z" stroke="#94c9ef" stroke-width="2" fill="#163748"/>
          <path d="M0-49Q19-39 40-35V-7Q39 31 0 49Z" fill="#2d5569"/>
          <path d="M0-43Q18-33 35-31V-6Q35 25 0 43Q-35 25-35-6V-31Q-18-33 0-43Z" stroke="#7cb6e4" fill="#0c2229"/>
          <path d="${marks.storage}" transform="translate(-20 -24) scale(1.7)" stroke="#79e6b2" fill="none" stroke-width="1.5"/>
        </g>
      </svg>
    </div>
    <p class="ls-summary">Storage rejects token ${frozen.a} when it already holds token ${frozen.stored}.
      ${dedup_hits ? 'Equivalent states are explored once.' : 'Each completed schedule is counted separately.'}</p>
    <div class="ls-observations">
      <div><span>Observation</span><span>True</span><span>False</span></div>
      ${rows.map(row => `<div>
        <span>${row.name}</span><b>${row.true_hits}</b><span>${row.false_hits}</span>
        <i aria-hidden="true"><i style="width:${100 * row.true_hits / max}%"></i><i style="width:${100 * row.false_hits / max}%"></i></i></div>`).join('')}
    </div>`
}

function specimen(id: string) {
  const cut = 'M38 89 61 43 117 22 186 31 219 72 193 131 127 149 58 123Z'
  return `<svg class="ls-amber" aria-hidden="true" viewBox="0 0 256 170">
    <defs>
      <radialGradient id="${id}-resin" cx=".46" cy=".61" r=".6">
        <stop stop-color="#ffed9a"/><stop offset=".34" stop-color="#ffac1c"/>
        <stop offset=".65" stop-color="#c25c05"/><stop offset=".85" stop-color="#7e2e05"/>
        <stop offset="1" stop-color="#f09e20"/>
      </radialGradient>
      <linearGradient id="${id}-glint" x2=".4" y2="1">
        <stop stop-color="#fff9bb"/><stop offset=".4" stop-color="#ff9f14" stop-opacity=".25"/>
        <stop offset="1" stop-color="#ffbd25"/>
      </linearGradient>
    </defs>
    <g stroke="#9a7643" fill="none">
      <ellipse cx="128" cy="85" rx="113" ry="76" stroke-dasharray="1 5"/>
      <path d="M1 85h32m190 0h32M128 2v13m0 141v12"/>
    </g>
    <g class="ls-stone">
      <path d="${cut}" fill="url(#${id}-resin)" stroke="#ffd27b" stroke-width="2"/>
      <path d="M38 89 61 43 117 22 87 56ZM87 56 117 22 186 31 161 45ZM219 72 193 131 179 106ZM58 123 73 106 127 149Z" fill="url(#${id}-glint)"/>
      <path d="M38 89 87 56 73 106ZM117 22 161 45 186 31ZM186 31 219 72 179 106ZM127 149 179 106 193 131Z" fill="#6d1f02" opacity=".6"/>
      <path d="M87 56 161 45 197 71 179 106 121 130 73 106Z" fill="#ffb525" opacity=".24"/>
      <path d="M61 43 87 56 161 45 186 31 197 71 219 72M38 89 73 106 121 130 179 106 193 131M127 149 121 130M73 106 87 56 117 22M161 45 197 71 179 106" stroke="#ffe482" stroke-opacity=".68" fill="none"/>
      <path d="M50 74 63 45 108 27 76 44ZM170 36 184 34 199 52ZM149 139 191 129 202 99 190 125Z" fill="#fff3a4"/>
      <path d="M87 75Q118 42 167 56L140 58 120 64Z" fill="#fff4a4" opacity=".45"/>
      <g fill="#ffe58f">${Array.from({ length: 54 }, (_, i) =>
        `<circle cx="${63 + i * 43 % 127}" cy="${55 + i * i * 7 % 61}" r="${i%4*.33+.32}"/>`).join('')}</g>
      <g stroke="#652702" stroke-width="3.2" fill="none" transform="translate(128 86) rotate(-8)">
        <path d="M-24-9h7q9 0 17 9t17 9h8M-24 9h7q9 0 17-9t17-9h8"/>
        <path d="M-30-9h6M-30 9h6M23-9h6M23 9h6"/>
      </g>
    </g>
    <g class="ls-crack" fill="none" stroke-linejoin="bevel">
      <path d="M148 19 131 58 144 59 112 89 127 95 95 144M114 90 91 86 84 69 46 65M130 74 167 78 173 99 206 110" stroke="#cc1812" stroke-width="5"/>
      <path d="M148 19 131 58 144 59 112 89 127 95 95 144M114 90 91 86 84 69 46 65M130 74 167 78 173 99 206 110" stroke="#fff4df" stroke-width="1.5"/>
      <path d="M111 114 86 115 65 132M167 78 204 56M91 86 65 97M173 99 156 118 168 145" stroke="#ffb096"/>
      <path d="M21 80 33 72 29 65ZM90 159 82 144 71 151ZM160 11 155 21 174 19ZM230 103 217 116 227 122Z" fill="#ff7052"/>
    </g>
  </svg>`
}

// ForkCapsule starts with a Pack length-prefixed byte vector. cont_pack
// puts its tag at the end of that vector, BEFORE the outer replay history.
function regions(bytes: Uint8Array) {
  let offset = 0, length = 0
  do {
    length += (bytes[offset] & 127) * 2 ** (7 * offset)
  } while (bytes[offset++] & 128)
  const end = offset + length
  // BLOODK, version, three 32-byte IDs, op, kind, frame count.
  const frames = offset + 6 + 1 + 3 * 32 + 4 + 1 + 4
  return [
    { start: 0, name: 'Header', title: 'Header and schema' },
    { start: frames, name: 'Frames', title: 'Frozen continuation frames' },
    { start: end - 32, name: 'Seal', title: 'HMAC-SHA256 seal' },
    { start: end, name: 'History', title: 'Replay history' },
  ]
}

function capsulePlate(root: HTMLElement, fork: Fork, original: Uint8Array, checkpoint: Checkpoint,
  accept: (next: Uint8Array, saved: Checkpoint) => void, id: string) {
  let bytes = original
  root.innerHTML = `<div class="ls-capsule-title"><strong>lease.capsule</strong><span class="ls-size"></span></div>
    <div class="ls-feedback"><div class="ls-notice" role="status"></div>
      <button class="ls-restore" type="button" hidden>Restore</button></div>
    <div class="ls-view">
      <div class="ls-sample">
        <button type="button" class="ls-rock" aria-label="Flip a bit in a copy of the frozen capsule">${specimen(id)}</button>
        <button type="button" class="ls-tamper">${icon('flip')}Flip 1 bit (tamper test)</button>
      </div>
      <div class="ls-reader">
        <div class="ls-regions" role="group" aria-label="Jump to byte region"></div>
        <div class="ls-matrix" role="group" aria-label="Capsule bytes. Use arrow keys to move and Enter to flip bit zero in a copy."></div>
        <div class="ls-byte"></div>
      </div>
    </div>
    <div class="ls-files"><button type="button" class="ls-download"></button>
      <button type="button" class="ls-load">${icon('open')}Load .capsule file</button>
      <input type="file" hidden accept=".capsule">
    </div>
    <div class="ls-disclosure">Drop a trusted lease.capsule here. The demo key is public.</div>`
  const matrix = root.querySelector<HTMLElement>('.ls-matrix')!
  const notice = root.querySelector<HTMLElement>('.ls-notice')!
  const restore = root.querySelector<HTMLButtonElement>('.ls-restore')!
  const download = root.querySelector<HTMLButtonElement>('.ls-download')!
  const picker = root.querySelector('input')!
  const readout = root.querySelector('.ls-byte')!
  const jumps = root.querySelector<HTMLElement>('.ls-regions')!
  let cells: HTMLButtonElement[] = []
  let cursor = 0
  let changed: number | undefined
  let parts = regions(bytes)
  const region = (at: number) => parts.filter(part => at >= part.start).length - 1

  function select(at: number, moveFocus = false, reveal = true) {
    cells[cursor].tabIndex = -1
    cursor = at
    const cell = cells[at]
    cell.tabIndex = 0
    const index = region(at)
    readout.textContent = `Byte ${at} · ${parts[index].title} · ${cell.textContent}`
    jumps.querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)))
    if (moveFocus) cell.focus({ preventScroll: true })
    if (!reveal) return
    const top = cell.offsetTop
    if (top < matrix.scrollTop || top + cell.offsetHeight > matrix.scrollTop + matrix.clientHeight) {
      matrix.scrollTop = top - cell.offsetHeight
    }
  }

  function message(text: string, ok: boolean) {
    notice.classList.toggle('ls-error', !ok)
    notice.textContent = text
  }

  function paintByte(at: number, copy?: Uint8Array) {
    const value = hex((copy || bytes)[at])
    const cell = cells[at]
    cell.textContent = value
    cell.setAttribute('aria-label', `Byte ${at}, ${value}, ${parts[region(at)].title}. Flip bit 0 in a copy.`)
    cell.classList.toggle('ls-flipped', !!copy)
  }

  function flip(at: number) {
    const copy = bytes.slice()
    copy[at] ^= 1
    const probe = fork.probeCapsule(0, copy)
    if (changed !== undefined) paintByte(changed)
    changed = at
    restore.hidden = false
    paintByte(at, copy)
    select(at)
    root.classList.toggle('ls-shattered', !probe.valid)
    const verdict = probe.valid ? 'Accepted' : probe.error
    message(`Copy · byte ${at} · ${hex(bytes[at])} → ${hex(copy[at])} · bit 0 · HMAC-SHA256 · ${verdict}`, probe.valid)
    if (!probe.valid) cue('tamperCrack')
  }

  function populate() {
    cursor = 0
    changed = undefined
    restore.hidden = true
    parts = regions(bytes)
    root.classList.remove('ls-shattered')
    root.querySelector('.ls-size')!.textContent = bytes.length + ' B'
    download.innerHTML = icon('save') + `Download lease.capsule (${bytes.length} B)`
    jumps.innerHTML = parts.map(({ name, title, start }, i) =>
      `<button type="button" data-region="${i}" title="${title}, byte ${start}">${name}</button>`).join('')
    jumps.querySelectorAll('button').forEach((button, i) => button.onclick = () => select(parts[i].start, true))
    cells = Array.from(bytes, (_, at) => {
      const cell = document.createElement('button')
      cell.type = 'button'
      cell.dataset.region = String(region(at))
      cell.tabIndex = -1
      cell.dataset.at = String(at)
      return cell
    })
    cells.forEach((_, i) => paintByte(i))
    matrix.replaceChildren(...cells)
    matrix.scrollTop = 0
    select(0)
  }
  populate()
  message('HMAC-SHA256 verified', true)
  restore.onclick = () => {
    if (changed !== undefined) paintByte(changed)
    changed = undefined
    root.classList.remove('ls-shattered')
    restore.hidden = true
    select(cursor, true)
    message('Original restored · HMAC-SHA256 verified', true)
    cue('amberFreeze')
  }
  matrix.addEventListener('focusin', e => {
    // Don't shift a partially visible cell between pointerdown and click.
    if (e.target instanceof HTMLButtonElement) select(Number(e.target.dataset.at), false, false)
  })
  matrix.onclick = e => {
    if (e.target instanceof HTMLButtonElement) flip(Number(e.target.dataset.at))
  }
  matrix.onkeydown = e => {
    const across = Math.round(matrix.clientWidth / cells[0].getBoundingClientRect().width)
    const next: Record<string, number> = { ArrowLeft: cursor-1, ArrowRight: cursor+1,
      ArrowUp: cursor-across, ArrowDown: cursor+across, Home: 0, End: bytes.length-1,
      PageUp: cursor-across*3, PageDown: cursor+across*3 }
    if (!(e.key in next)) return
    e.preventDefault()
    select(Math.min(bytes.length-1, Math.max(0, next[e.key])), true)
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('.ls-tamper, .ls-rock')) {
    button.onclick = () => flip(Math.floor(bytes.length / 2))
  }
  download.onclick = () => {
    const link = document.createElement('a')
    link.download = 'lease.capsule'
    link.href = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/octet-stream' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  let attempt = 0
  async function load(file?: File) {
    if (!file) return
    const current = ++attempt
    if (file.size > 65536) return message('InvalidCapsule · 64 KiB maximum · file rejected', false)
    try {
      const next = new Uint8Array(await file.arrayBuffer())
      if (current !== attempt) return
      const probe = fork.probeCapsule(0, next)
      if (!probe.valid) return message(probe.error + ' · file rejected', false)
      // Only the illustrated checkpoint has the right actors and branch indices.
      if (probe.choice_label !== checkpoint.choice_label ||
          JSON.stringify(probe.prefix_trace) !== JSON.stringify(checkpoint.prefix_trace)) {
        return message(`Expected the frozen lease before step ${checkpoint.prefix_trace.length+1}. File rejected.`, false)
      }
      bytes = next
      populate()
      accept(next, probe)
      message(`Loaded ${next.length} B · HMAC-SHA256 verified`, true)
      cue('amberFreeze')
    } catch {
      if (current === attempt) message('Could not read or verify this capsule. File rejected.', false)
    }
  }
  root.querySelector<HTMLButtonElement>('.ls-load')!.onclick = () => picker.click()
  picker.onchange = () => { void load(picker.files?.[0]); picker.value = '' }
  root.ondragover = e => { e.preventDefault(); root.classList.add('ls-drag') }
  root.ondragleave = e => {
    if (!root.contains(e.relatedTarget as Node | null)) root.classList.remove('ls-drag')
  }
  root.ondrop = e => {
    e.preventDefault()
    root.classList.remove('ls-drag')
    void load(e.dataTransfer?.files[0])
  }
}

let instance = 0
export function mountLeaseLab(host: HTMLElement, codeHost: HTMLElement, fork: Fork, originalCapsule: Uint8Array): void {
  const initial = fork.probeCapsule(0, originalCapsule)
  if (!initial.valid) throw new Error(initial.error)
  let bytes = originalCapsule
  let prefix = initial.prefix_trace
  const last = prefix.length
  const frozen = prefix[last - 1].lease!
  const schedules = fork.runScenario(0, 1, 1).stats.completed
  const id = 'ls-' + ++instance
  codeHost.id ||= id + '-code'
  codeHost.replaceChildren()
  codeHost.classList.add('ls-code')
  const focus = source(codeHost.id, 'lease.blood', protocol, 79, 97)
  host.innerHTML = `<div class="ls-lab">
    <div class="ls-head">
      <div class="ls-mode" role="group" aria-label="Lease protocol">
        <button type="button" class="ls-unfenced">Unfenced <small>(find race)</small></button>
        <button type="button" class="ls-fenced">Fenced <small>(prove all ${schedules} schedules)</small></button>
        <button type="button" class="ls-fold"></button>
      </div>
      <div class="ls-stats"></div>
    </div>
    <div class="ls-proof" aria-live="polite" hidden></div>
    <div class="ls-race">
      <div class="ls-title">
        <strong aria-live="polite"></strong><button type="button" class="ls-replay"></button>
      </div>
      <div class="ls-stage ls-plot">
        <svg class="ls-scope" role="img"></svg>
        <div class="ls-scrub" role="group" aria-label="Race steps"></div>
      </div>
      <div class="ls-summary" role="status"></div>
      <div class="ls-fork">
        ${initial.choice_label.split('|').slice(0,2).map((action, i) =>
          `<div><button type="button" class="ls-lever">${icon(i ? 'cancel' : 'write')}Try ${action}<i></i></button>
            <div class="ls-result" role="status"></div></div>`).join('')}
      </div>
      <div class="ls-plate" role="group" aria-label="Capsule inspector"></div>
    </div>
  </div>`
  const get = <T extends HTMLElement = HTMLElement>(name: string) => host.querySelector<T>('.ls-' + name)!
  const race = get('race'), fencedView = get('proof')
  const unfenced = get<HTMLButtonElement>('unfenced'), fenced = get<HTMLButtonElement>('fenced')
  const fold = get<HTMLButtonElement>('fold'), replay = get<HTMLButtonElement>('replay')
  const heading = race.querySelector('strong')!
  const summary = race.querySelector('.ls-summary')!
  const diagram = race.querySelector('.ls-scope')!
  const timeline = get('scrub'), stage = get('stage')
  const levers = [...race.querySelectorAll<HTMLButtonElement>('.ls-lever')]
  const results = [...race.querySelectorAll<HTMLElement>('.ls-result')]
  const drawing = scope(stage, prefix, id)
  const labels = [...prefix.map(row => row.action), `Frozen before step ${last + 1}`]
  timeline.innerHTML = labels.map((text, i) =>
    `<button type="button" aria-label="Step ${i+1}, ${text}"><b>${String(i+1).padStart(2,'0')}</b><span>${i === last ? 'Freeze' : text}</span></button>`).join('')
  const steps = [...timeline.querySelectorAll('button')]
  let invariant = ''
  let folded = true
  let selection = last
  let playing = false
  let position = last
  let sibling: Branch | undefined
  let travel = 1
  let frame = 0, previous = 0
  let inView = false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')

  const current = () => prefix[Math.min(selection, last - 1)].lease!
  function paint() {
    const state = travel === 1 && sibling ? sibling.trace.at(-1)!.lease! : current()
    drawing.paint(reduced.matches ? selection : position, state, sibling, travel)
  }

  function buttonLabel() {
    replay.innerHTML = playing ? icon('pause') + 'Pause race' :
      selection < last ? icon('play') + 'Resume race' : icon('replay') + 'Replay race'
  }

  function display(i: number) {
    selection = i
    const { a, b, stored } = current()
    const descriptions = [
      `Client A takes the lock and receives token ${a}.`,
      `Client A stalls. Its lease starts to expire.`,
      `The lock is free. Client A still holds token ${a}.`,
      `Client B takes the lock with token ${b}.`,
      `Client B writes token ${b}. Storage now holds ${stored}.`,
      `A still holds token ${a}. Storage already holds token ${stored}.`,
    ]
    heading.innerHTML = (i === last ? icon('lock') : `${i+1} / ${last+1}` + ' · ') + labels[i]
    summary.textContent = descriptions[i]
    diagram.setAttribute('aria-label', prefix[Math.min(i, last-1)].state)
    steps.forEach((button, n) => {
      button.setAttribute('aria-pressed', String(i === n))
      button.tabIndex = i === n ? 0 : -1
    })
    levers.forEach(button => { button.disabled = i !== last; button.setAttribute('aria-pressed', 'false') })
    stage.classList.remove('ls-hit', 'ls-safe')
    steps[i].title = labels[i] + ' · ' + prefix[Math.min(i, last-1)].state
    const line: Record<string, number> = { acquire: 86, stall: 88, 'TTL expires': 89, write: 94 }
    focus(i === last ? 79 : line[labels[i].slice(2)])
    buttonLabel()
  }

  function wake() {
    if (!frame && !document.hidden && inView && !race.hidden && (playing || travel < 1)) {
      frame = requestAnimationFrame(tick)
    }
  }
  function stopFrame() {
    cancelAnimationFrame(frame)
    frame = previous = 0
  }
  function tick(now: number) {
    frame = 0
    const dt = previous ? Math.min(now - previous, 80) : 0
    previous = now
    if (playing) {
      position = Math.min(last, position + dt / 960)
      const i = Math.max(0, Math.floor(position))
      if (i === last) { playing = false; cue('amberFreeze') }
      if (selection !== i) display(i)
    } else if (travel < 1) travel = reduced.matches ? 1 : clamp(travel + dt / 370)
    paint()
    wake()
  }
  const visibility = () => {
    if (document.hidden || !inView) stopFrame()
    else wake()
  }
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; visibility() }).observe(stage)
  document.addEventListener('visibilitychange', visibility)
  new ResizeObserver(() => { drawing.render(); paint() }).observe(stage)

  function seek(i: number) {
    stopFrame()
    playing = false
    sibling = undefined
    travel = 1
    position = i
    results.forEach(node => node.replaceChildren())
    display(i)
    paint()
  }
  replay.onclick = () => {
    if (playing) { playing = false; stopFrame() }
    else {
      if (selection === last) { seek(0); position = -1 }
      playing = true
      wake()
    }
    buttonLabel()
    cue('slideThunk')
  }
  function scrub(i: number) {
    seek(i)
    cue(i === last ? 'amberFreeze' : 'dropletPlink')
  }
  steps.forEach((button, i) => {
    let dragged = false
    button.onclick = e => { if (!dragged || e.detail === 0) scrub(i) }
    button.onkeydown = e => {
      const next = { ArrowLeft: i-1, ArrowRight: i+1, Home: 0, End: last }[e.key]
      if (next === undefined) return
      e.preventDefault()
      const at = Math.min(last, Math.max(0, next))
      scrub(at)
      steps[at].focus()
    }
    button.onpointerdown = e => {
      if (e.button !== 0) return
      button.setPointerCapture(e.pointerId)
      const rect = timeline.getBoundingClientRect()
      dragged = false
      button.onpointermove = move => {
        if (!button.hasPointerCapture(move.pointerId)) return
        if (!dragged && Math.abs(move.clientX - e.clientX) < 5) return
        dragged = true
        const at = Math.floor(clamp((move.clientX-rect.left)/rect.width) * steps.length)
        if (Math.min(last, at) !== selection) scrub(Math.min(last, at))
      }
      button.onlostpointercapture = () => {
        button.onpointermove = null
        if (dragged) steps[selection].focus({ preventScroll: true })
      }
    }
  })

  levers.forEach((button, choice) => button.onclick = () => {
    const probe = fork.probeCapsule(0, bytes, choice)
    if (!probe.valid) { results[choice].textContent = probe.error; return }
    sibling = probe.siblings[0]
    const final = sibling.trace.at(-1)!.lease!
    const failed = sibling.verdict === 'Violated'
    const status = failed ? `VIOLATED: ${invariant}` : sibling.verdict
    const meaning = choice ? `A cancelled; newer token ${final.stored} stayed safe.` :
      `Stale token ${final.stored} overwrote newer token ${frozen.stored}.`
    for (const [i, lever] of levers.entries()) lever.setAttribute('aria-pressed', String(i === choice))
    const result = results[choice]
    result.innerHTML = `<strong>${status}</strong><span>${meaning}</span>
      <span>${decide(sibling.stats.decisions)} · stored ${final.stored}</span>`
    heading.textContent = sibling.trace[last].action
    diagram.setAttribute('aria-label', sibling.trace.at(-1)!.state)
    summary.textContent = choice ? 'A cancels. B releases the lock.' :
      `Storage changes from ${frozen.stored} to ${final.stored}.`
    stage.classList.toggle('ls-hit', failed)
    stage.classList.toggle('ls-safe', !failed)
    focus(choice ? 90 : 96)
    stopFrame()
    travel = reduced.matches || !inView ? 1 : 0
    paint()
    wake()
    cue('diverterSnap')
  })

  function run(isFenced: boolean) {
    stopFrame()
    playing = false
    race.hidden = isFenced
    fencedView.hidden = !isFenced
    const folding = !isFenced || folded
    unfenced.setAttribute('aria-pressed', String(!isFenced))
    fenced.setAttribute('aria-pressed', String(isFenced))
    fold.disabled = !isFenced
    fold.setAttribute('aria-pressed', String(folding))
    fold.textContent = 'State folding: ' + (folding ? 'On' : 'Off')
    const start = performance.now()
    const report = fork.runScenario(0, Number(isFenced), Number(!folding))
    const elapsed = performance.now() - start
    const { branches, completed, dedup_hits, decisions } = report.stats
    const stats = { branches, completed, dedup_hits, decisions }
    get('stats').innerHTML = Object.entries(stats).map(([name, n]) => `<span>${name} <b>${n}</b></span>`).join('') +
      `<span class="ls-time" title="WebAssembly execution time">Wasm <b>${elapsed.toFixed(2)} ms</b></span>`
    if (isFenced) {
      focus(93, 96)
      fencedView.innerHTML = proof(report, frozen)
    } else {
      invariant = report.reach!.find(row => row.false_hits)!.name
      seek(last)
    }
  }
  unfenced.onclick = () => { run(false); cue('diverterSnap') }
  fenced.onclick = () => { run(true); cue('diverterSnap') }
  fold.onclick = () => { folded = !folded; run(true); cue('diverterSnap') }
  capsulePlate(get('plate'), fork, bytes, initial, (next, saved) => {
    bytes = next
    prefix = saved.prefix_trace
    seek(last)
  }, id)
  run(false)
}
