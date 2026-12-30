import migration from '../../../examples/durable-workflow/main.blood?raw'
import { source } from './source'
import { buttons, cue, el } from './ui'

export function mountWorkflow() {
  const timeline = el('timeline')
  timeline.innerHTML = `<div class="sequence" id="checkpoints">
    <div>
      <button>1. Start &amp; pause</button>
      <p><code>durable.wait</code> saves approval <strong>#1</strong> in <code>migration.db</code>. The process can exit.</p>
    </div>
    <div>
      <button>2. Reopen &amp; approve</button>
      <p>Resume <strong>#1</strong> with <code>"approved"</code>. The program reaches <code>durable.fork</code> at strategy <strong>#2</strong>.</p>
    </div>
    <div>
      <button>3. Fork two plans</button>
      <div class="split">
        <div><strong>#3 Blocking</strong>Blocks writes during the build.<small>Abandoned</small></div>
        <div><strong>#4 Concurrent</strong>Keeps writes open.<small class="good">Promoted</small></div>
      </div>
    </div>
    <div>
      <button>4. Promote #4 &amp; verify guards</button>
      <p>Keep the concurrent build. Both outcomes stay in the history.</p>
      <div id="guards" hidden>
        <button>Replay approval #1<span>AlreadyConsumed</span></button>
        <button>Open with wrong key<span>Tampered</span></button>
      </div>
    </div>
  </div>`
  const code = el('workflow-code')
  const program = source(code, 'main.blood', migration, 6, 19)
  const excerpts = [[26, 29], [36, 39], [42, 43], [36, 44], [55, 61], [71, 77]].map(([a, b]) => {
    const focus = source(code, 'main.blood', migration, a, b)
    return { focus, figure: code.lastElementChild as HTMLElement }
  })
  const stages = [...timeline.querySelectorAll<HTMLButtonElement>('.sequence > div > button')]
  const guards = buttons('guards')
  function show(i: number) {
    const stage = Math.min(i, 3)
    stages.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(index === stage))
      button.parentElement!.classList.toggle('active', index === stage)
      button.parentElement!.classList.toggle('future', index > stage)
    })
    timeline.classList.toggle('promoted', stage === 3)
    el('guards').hidden = stage !== 3
    guards.forEach((guard, index) => guard.setAttribute('aria-pressed', String(index + 4 === i)))
    program(...[[9], [10, 11], [11, 12, 13, 15, 16], [15, 16]][stage])
    excerpts.forEach(({ figure }, index) => figure.hidden = index !== i)
    excerpts[i].focus(...[[28], [38], [42, 43], [44], [56, 59], [72, 75]][i])
  }
  ;[...stages, ...guards].forEach((button, i) => button.onclick = () => {
    show(i)
    cue(i >= 4 ? 'tamperCrack' : 'diverterSnap')
  })
  show(0)
}
