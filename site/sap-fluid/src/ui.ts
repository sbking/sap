import { arboretumAudio, type ArboretumAudio, type Cue } from './arboretumAudio'

export const el = (id: string) => document.getElementById(id)!
export const input = (id: string) => el(id) as HTMLInputElement
export const buttons = (id: string) => [...el(id).querySelectorAll('button')]

let player: ArboretumAudio | undefined
export function cue(sound: Cue = 'diverterSnap') {
  player?.play(sound)
}

const soundButtons = document.querySelectorAll<HTMLButtonElement>('.sound')
soundButtons.forEach(button => {
  button.onclick = () => {
    // Even with a saved preference, no player exists before explicit opt-in.
    if (!player) {
      player = arboretumAudio()
      if (player.muted) player.setMuted(false)
    } else {
      player.toggleMuted()
    }
    const on = !player.muted
    soundButtons.forEach(b => {
      b.setAttribute('aria-pressed', String(on))
      b.textContent = on ? 'Sound: On' : 'Sound: Off'
    })
    if (on) cue('dropletPlink')
  }
})

export function select(group: HTMLButtonElement[], active: number) {
  group.forEach((button, i) => button.setAttribute('aria-pressed', String(i === active)))
}

export function choices(id: string, update: (i: number) => void, initial = 0) {
  const group = buttons(id)
  function choose(i: number) {
    select(group, i)
    update(i)
  }
  group.forEach((button, i) => {
    button.onclick = () => choose(i)
  })
  choose(initial)
}

export function tabs() {
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')]
  tabs.forEach((tab, i) => {
    tab.onclick = () => {
      tabs.forEach(t => {
        t.tabIndex = t === tab ? 0 : -1
        t.setAttribute('aria-selected', String(t === tab))
        el(t.getAttribute('aria-controls')!).hidden = t !== tab
      })
      cue('slideThunk')
    }
    tab.onkeydown = e => {
      const index = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
      if (index === undefined) return
      e.preventDefault()
      const target = tabs[(index + tabs.length) % tabs.length]
      target.focus()
      target.click()
    }
  })
}
