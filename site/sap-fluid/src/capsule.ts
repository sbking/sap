import type { Fork } from './runtime'
import { cue, el, select } from './ui'

// The tag closes the length-prefixed continuation, before the replay history.
// Only parse the envelope after Wasm has authenticated the whole capsule.
export function regions(bytes: Uint8Array) {
  let offset = 0, length = 0
  do {
    length += (bytes[offset] & 127) * 2 ** (7 * offset)
  } while (bytes[offset++] & 128)
  const end = offset + length
  // BLOODK, version, three IDs, operation, kind, frame count.
  const frames = offset + 6 + 1 + 3 * 32 + 4 + 1 + 4
  return [
    { start: 0, name: 'Header' },
    { start: frames, name: 'Frames' },
    { start: end - 32, name: 'Seal' },
    { start: end, name: 'History' },
  ]
}

const hex = (n: number) => n.toString(16).padStart(2, '0')
type Probe = Extract<ReturnType<Fork['probeCapsule']>, { valid: true }>

export function inspector(fork: Fork, initial: Uint8Array, checkpoint: Probe, accept: (bytes: Uint8Array) => void) {
  const host = el('reader')
  host.innerHTML = `<div class="controls">
      <div id="regions" role="group" aria-label="Select a byte region"></div>
      <button id="flip-byte" class="primary">Flip 1 bit</button>
    </div>
    <div id="matrix" role="group" aria-label="Capsule bytes. Move with arrow keys. Press Enter to flip a bit in a copy."></div>
    <div id="inspection" role="status"></div>
    <div class="controls">
      <button id="download">Download lease.capsule</button>
      <button id="upload">Load .capsule file</button>
      <input type="file" accept=".capsule" hidden>
    </div>
    <p>Use trusted files only. The demo key is public. Bit flips test a copy and leave the original intact.</p>`
  const matrix = el('matrix')
  const report = el('inspection')
  const toggle = el('flip-byte')
  const file = host.querySelector('input')!
  let bytes = initial
  let parts = regions(bytes)
  let cursor = 0
  let changed = -1
  let cells: HTMLButtonElement[] = []
  const jumps = parts.map((part, i) => {
    const jump = document.createElement('button')
    jump.textContent = part.name
    jump.onclick = () => inspect(parts[i].start)
    el('regions').append(jump)
    return jump
  })
  function notify(text: string, ok: boolean) {
    report.className = ok ? 'good' : 'bad'
    report.textContent = text
  }
  function inspect(at: number, focus = false) {
    cells[cursor].tabIndex = -1
    cursor = at
    const cell = cells[at]
    cell.tabIndex = 0
    select(jumps, parts.filter(part => at >= part.start).length - 1)
    if (focus) cell.focus({ preventScroll: true })
    const top = cell.offsetTop
    if (top < matrix.scrollTop || top + cell.offsetHeight > matrix.scrollTop + matrix.clientHeight)
      matrix.scrollTop = top
    toggle.textContent = at === changed ? 'Undo bit flip' : 'Flip 1 bit'
  }
  function update(at: number) {
    const value = hex(bytes[at] ^ Number(at === changed))
    const cell = cells[at]
    cell.classList.toggle('changed', at === changed)
    cell.textContent = value
    cell.setAttribute('aria-label', `Byte ${at}, ${value}. Toggle bit zero.`)
  }
  function flip(at: number) {
    const previous = changed
    changed = at === previous ? -1 : at
    if (previous >= 0) update(previous)
    update(at)
    inspect(at)
    const copy = bytes.slice()
    if (changed >= 0) copy[at] ^= 1
    const probe = fork.probeCapsule(0, copy)
    const verdict = probe.valid ? 'HMAC-SHA256 verified' : probe.error
    notify(`Byte ${at} · ${hex(bytes[at])} → ${hex(copy[at])} · ${verdict}`, probe.valid)
    cue(probe.valid ? 'amberFreeze' : 'tamperCrack')
  }
  function populate() {
    parts = regions(bytes)
    cursor = 0
    changed = -1
    cells = Array.from(bytes, (_, i) => {
      const cell = document.createElement('button')
      cell.tabIndex = -1
      cell.onclick = () => flip(i)
      return cell
    })
    matrix.replaceChildren(...cells)
    cells.forEach((_, i) => update(i))
    inspect(parts[1].start)
    notify(`${bytes.length} bytes · HMAC-SHA256 verified`, true)
  }
  matrix.onkeydown = event => {
    const across = getComputedStyle(matrix).gridTemplateColumns.split(' ').length
    const keys: Record<string, number> = { ArrowLeft: cursor - 1, ArrowRight: cursor + 1,
      ArrowUp: cursor - across, ArrowDown: cursor + across, Home: 0, End: bytes.length - 1 }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    inspect(Math.min(bytes.length - 1, Math.max(0, keys[event.key])), true)
  }
  toggle.onclick = () => flip(cursor)
  el('download').onclick = () => {
    const link = document.createElement('a')
    link.download = 'lease.capsule'
    link.href = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/octet-stream' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  el('upload').onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files?.[0]
    file.value = ''
    if (!selected) return
    if (selected.size > 65536) return notify('File rejected · 64 KiB maximum', false)
    try {
      const next = new Uint8Array(await selected.arrayBuffer())
      const probe = fork.probeCapsule(0, next)
      if (!probe.valid) return notify(`File rejected · ${probe.error}`, false)
      if (probe.choice_label !== checkpoint.choice_label ||
          JSON.stringify(probe.prefix_trace) !== JSON.stringify(checkpoint.prefix_trace))
        return notify('Expected the lease frozen before decision 6.', false)
      bytes = next
      populate()
      accept(next)
      notify(`Loaded ${bytes.length} bytes · HMAC-SHA256 verified`, true)
      cue('amberFreeze')
    } catch {
      notify('Could not read this capsule.', false)
    }
  }
  populate()
}
