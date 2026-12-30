import snippets from '../../../examples/effects/site_snippets_tests.blood?raw'
import type { Fork } from './runtime'
import { source } from './source'
import { buttons, cue, el } from './ui'
import { regions } from './capsule'

const file = 'site_snippets_tests.blood'
const paths = ['root/left', 'root/right']
const leaves = paths.flatMap(path => [path + '/a', path + '/b'])

function tree() {
  return `<div class="tree">
    <button data-path="root"><small>build_path()</small>path = "root"</button>
    <div class="split">
      ${paths.map((path, i) => `<div>
        <button data-path="${path}"><small>${i ? 'resume(move k, false)' : 'resume(mut k, true)'}</small>
          <span>${i ? 'Move' : 'Copy'} · "${path}"</span></button>
        <div class="split leaves">
          ${leaves.slice(i * 2, i * 2 + 2).map((leaf, j) => `<div>
            <button data-path="${leaf}"><small>${j ? 'false' : 'true'}</small>"${leaf}"</button>
          </div>`).join('')}
        </div>
      </div>`).join('')}
    </div>
  </div>`
}

function cleanup() {
  return `<div class="tree">
    <button data-state="allocated">checked_step(4)<small>items = [4]</small></button>
    <div class="split">
      <div><button data-state="kept">resume(mut k, true)<small>Copy · items = [4]</small></button>
        <div class="log good">Returned 40<code>defer finish([4])</code></div>
      </div>
      <div><button data-state="pruned">abort(move k)<small>Original · items = [4]</small></button>
        <div class="log bad">Unwound<code>1. errdefer record_pruned(4)</code><code>2. defer finish([4])</code>Frame freed</div>
      </div>
    </div>
  </div>`
}

export function mountBranch() {
  for (const prune of [false, true]) {
    const root = el(prune ? 'prune' : 'paths')
    const total = prune ? 3 : 4
    root.innerHTML = `<div></div><div class="panel execution">
      <div class="controls"><button class="primary">Step</button><button>Run all</button>
        <button>Reset</button><span></span></div>
      <div class="readout" role="status"></div>
      ${prune ? cleanup() : tree()}
      <div class="result"></div>
    </div>`
    const focus = source(root.querySelector('div')!, file, snippets, prune ? 27 : 3, prune ? 44 : 25)
    const [step, run, reset] = root.querySelectorAll<HTMLButtonElement>('.controls button')
    const count = root.querySelector('.controls span')!
    const status = root.querySelector('.readout')!
    const result = root.querySelector('.result')!
    const nodes = [...root.querySelectorAll<HTMLButtonElement>('.tree button')]
    const messages = prune ? [
      'Keep one result and discard the suspended original.',
      'Register both cleanups before Choice.flip().',
      'The copy returns 40. Only defer runs.',
      'Abort the original. Both cleanups run in reverse order.',
    ] : [
      'Two calls to Choice.flip() give four possible paths.',
      'Set path to "root" before the first flip.',
      'The handler runs a copy with true, then the original with false.',
      'Each branch flips again. The four strings are independent.',
      'Each return arm wraps one path. The handler joins all four.',
    ]
    let current = 0
    function show(n: number) {
      current = n
      count.textContent = `${n} / ${total}`
      step.disabled = run.disabled = n === total
      reset.disabled = n === 0
      status.textContent = messages[n]
      nodes.forEach((node, i) => {
        const depth = node.dataset.path?.split('/').length ?? i + 1
        node.disabled = depth > 1 && n < depth
        node.classList.toggle('current', depth === Math.max(n, 1))
        node.setAttribute('aria-pressed', 'false')
      })
      if (prune) {
        const lines = [[36], [28, 29, 30], [31, 39, 29], [40, 30, 29, 41]]
        focus(...lines[n])
        result.innerHTML = n === 3 ? '<strong class="good">keep_first → 40</strong>Both copies of items released.' :
          n === 2 ? '<code>first = 40</code>Original suspended in k.' :
          '<code>defer</code>Always runs.<code>errdefer</code>Only on failure or abort.'
      } else {
        focus(...[[16], [8], [9, 19, 20, 21], [10, 19, 20, 21], [18, 22]][n])
        result.innerHTML = n === 4 ? `<strong class="good">Vec&lt;str&gt;:</strong><code>${JSON.stringify(leaves).replaceAll(',', ', ')}</code>` :
          `<code>${n < 2 ? 'path = "root"' : n === 2 ? '2 branches' : '4 leaves'}</code>Select a node to inspect its local value.`
      }
    }
    nodes.forEach(node => {
      node.onclick = () => {
        reset.disabled = false
        nodes.forEach(other => {
          other.classList.remove('current')
          other.setAttribute('aria-pressed', String(other === node))
        })
        const path = node.dataset.path
        if (path) {
          const depth = path.split('/').length
          focus(7 + depth, depth === 1 ? 8 : /\/(left|a)$/.test(path) ? 20 : 21)
          status.textContent = `path = "${path}"`
        } else {
          const i = nodes.indexOf(node)
          focus(...[[28, 29, 30], [39, 29], [40, 29, 30]][i])
          status.textContent = ['items = [4]', 'Copy · items = [4] → finish([4])', 'Original · record_pruned(4) → finish([4])'][i]
        }
        cue()
      }
    })
    step.onclick = () => { show(current + 1); cue() }
    run.onclick = () => { show(total); cue('slideThunk') }
    reset.onclick = () => { show(0); cue() }
    show(0)
  }
}

export function mountFreeze(fork: Fork, bytes: Uint8Array) {
  const focus = source(el('freeze-code'), file, snippets, 46, 73)
  const stages = el('pipeline')
  const original = fork.probeCapsule(0, bytes)
  if (!original.valid) throw new Error(original.error)
  const [, frames, seal, history] = regions(bytes)
  stages.innerHTML = `<div class="sequence">
    <div>
      <button>1. Suspend</button>
      <p><code>start_path()</code> returns <code>Step.Flip(k)</code> outside the handler.</p>
      <div class="locals"><code>path = "root"</code><code>OwnedMultiCont&lt;bool, Step&gt;</code></div>
    </div>
    <div>
      <button>2. Freeze</button>
      <p><code>to_bytes(k, key)</code> saves a copy. The original stays live.</p>
      <div class="sample"><span>Live Wasm sample · lease.capsule</span><strong>${bytes.length} bytes</strong></div>
      <div class="segments"><span>Header</span><span>Frames</span><span>HMAC-SHA256 seal</span></div>
      <small>${history.start} bytes including the length prefix + ${bytes.length - history.start} bytes of replay history</small>
    </div>
    <div>
      <button aria-pressed="false">3. Flip 1 bit</button>
      <p id="seal" role="status"></p>
    </div>
    <div>
      <button>4. Restore &amp; fork</button>
      <p>Resume the restored path twice, up to its next flip.</p>
      <div class="split">
        <div><code>left · true</code><strong>"root/left"</strong></div>
        <div><code>right · false</code><strong>"root/right"</strong></div>
      </div>
    </div>
  </div>`
  const controls = buttons('pipeline')
  const [suspend, freeze, flip, restore] = controls
  const bar = stages.querySelector('.segments')!
  const message = el('seal')
  const offset = Math.floor((frames.start + seal.start) / 2)
  function show(n: number) {
    const changed = n === 3
    controls.forEach((b, i) => {
      b.parentElement!.classList.toggle('active', i + 1 === n)
      b.parentElement!.classList.toggle('future', i + 1 > n)
    })
    flip.setAttribute('aria-pressed', String(changed))
    flip.textContent = changed ? '3. Undo bit flip' : '3. Flip 1 bit'
    restore.disabled = changed
    bar.classList.toggle('changed', changed)
    bar.classList.toggle('sealed', n > 1)
    if (n === 1) {
      focus([52, 56])
      message.className = ''
      message.textContent = 'Change one frame byte to test the seal.'
      return
    }
    const sample = bytes.slice()
    if (changed) sample[offset] ^= 1
    const check = fork.probeCapsule(0, sample)
    if (n === 2) focus(66)
    if (n === 3) focus(67)
    if (n === 4) focus([67, 70])
    message.className = check.valid ? 'good' : 'bad'
    // The web ABI names ContCodecError.Unauthenticated "Tampered".
    message.textContent = check.valid ? 'HMAC-SHA256 verified. The frame can be restored.' :
      check.error === 'Tampered' ? 'ContCodecError.Unauthenticated · No user code or defer ran.' : check.error
    restore.disabled = !check.valid
  }
  suspend.onclick = () => { show(1); cue() }
  freeze.onclick = () => { show(2); cue('amberFreeze') }
  flip.onclick = () => {
    const undo = flip.getAttribute('aria-pressed') === 'true'
    show(undo ? 2 : 3)
    cue(undo ? 'amberFreeze' : 'tamperCrack')
  }
  restore.onclick = () => { show(4); cue('slideThunk') }
  show(1)
}
