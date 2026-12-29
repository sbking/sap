import { el } from './ui'

// Only tokenise the excerpts for colour. The text and line numbers come directly
// from the Blood examples bundled by Vite.
function highlight(line: string) {
  const escaped = line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return escaped.replace(/(\/\/.*)|("(?:[^"\\]|\\.)*"|\b\d+\w*)|(\b\w+(?=\(|&lt;))|\b(?:pub|priv|fn|move|mut|let|match|if|else|return|needs|fails|multishot|effect|defer|try|catch|fail|impl|for|while|true|false)\b/g,
    (word, comment, literal, call) => {
      const kind = comment ? 'comment' : literal ? 'literal' : call ? 'call' : 'key'
      return `<span class="${kind}">${word}</span>`
    })
}

export function source(id: string, file: string, raw: string, start: number, end: number) {
  const lines = raw.split('\n').slice(start - 1, end)
  const pad = Math.min(...lines.filter(Boolean).map(line => line.search(/\S/)))
  const figure = document.createElement('figure')
  figure.innerHTML = `<figcaption>${file}<span>${start}–${end}</span></figcaption>
    <pre><code>${lines.map((line, index) =>
      `<span class="line" data-n="${start + index}">${highlight(line.slice(pad))}</span>`).join('\n')}</code></pre>`
  el(id).append(figure)
  return (from: number, to = from) => {
    figure.querySelectorAll<HTMLElement>('.line').forEach(line => {
      const n = Number(line.dataset.n)
      line.classList.toggle('highlight', n >= from && n <= to)
    })
  }
}
