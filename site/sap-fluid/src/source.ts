// Colour only the bundled excerpts. Text nodes keep punctuation, indentation
// and line breaks intact when the code is selected or copied.
const keywords = new Set([
  'handle', 'with', 'closed', 'linear', 'enum', 'struct', 'resume', 'abort', 'errdefer', 'in',
  'pub', 'priv', 'multishot', 'effect', 'fn', 'impl', 'for', 'needs', 'fails',
  'move', 'mut', 'let', 'match', 'is', 'if', 'else', 'return', 'defer',
  'while', 'try', 'catch', 'fail', 'true', 'false',
])

function highlight(line: string) {
  const row = document.createElement('span')
  const tokens = /^ +|\/\/.*|"(?:[^"\\]|\\.)*"|\b\d\w*|\.[A-Z]\w*|\w+/g
  let offset = 0
  for (const match of line.matchAll(tokens)) {
    const word = match[0]
    const start = match.index
    const next = line[start + word.length]
    const kind =
      word.startsWith(' ') ? 'indent' :
      word.startsWith('//') ? 'comment' :
      word.startsWith('"') ? 'string' :
      /^\d/.test(word) ? 'number' :
      word.startsWith('.') && (!/\w/.test(line[start - 1] ?? '') || /Error$/.test(line.slice(0, start))) ? 'variant' :
      /^(?:\.?[A-Z]|[iuf]\d+$|bool$|str$)/.test(word) ? 'type' :
      keywords.has(word) ? 'keyword' :
      next === '(' || next === '<' || next === '.' ? 'call' : ''
    if (!kind) continue
    const token = document.createElement('span')
    token.className = kind
    token.textContent = word
    row.append(line.slice(offset, start), token)
    offset = start + word.length
  }
  row.append(line.slice(offset))
  return row
}

export function source(host: HTMLElement, file: string, raw: string, start: number, end: number) {
  host.classList.add('source')
  const figure = document.createElement('figure')
  const caption = document.createElement('figcaption')
  const range = document.createElement('span')
  range.textContent = `${start}–${end}`
  caption.append(file, range)
  const pre = document.createElement('pre')
  pre.setAttribute('aria-label', file)
  const code = document.createElement('code')
  const rows = raw.split('\n').slice(start - 1, end).map((line, index) => {
    const row = highlight(line)
    row.dataset.n = String(start + index)
    if (index) code.append('\n')
    code.append(row)
    return row
  })
  pre.append(code)
  figure.append(caption, pre)
  host.append(figure)
  function updateFade() {
    pre.classList.toggle('continues', pre.scrollWidth - pre.clientWidth - pre.scrollLeft > 1)
  }
  pre.addEventListener('scroll', updateFade)
  const overflow = new ResizeObserver(() => {
    if (pre.scrollWidth > pre.clientWidth) pre.tabIndex = 0
    else pre.removeAttribute('tabindex')
    updateFade()
  })
  overflow.observe(pre)
  overflow.observe(code)
  return (...lines: (number | [number, number])[]) => {
    rows.forEach((row, index) => {
      const n = start + index
      row.classList.toggle('highlight', lines.some(range =>
        typeof range === 'number' ? n === range : n >= range[0] && n <= range[1]))
    })
  }
}
