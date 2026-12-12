import { EditError } from './error.ts'
import { scan } from './scan.ts'
import type { Run, Tag } from './scan.ts'

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: '\u00A0', copy: '©', reg: '®', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', middot: '·', bull: '•', times: '×', laquo: '«', raquo: '»',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', larr: '←', rarr: '→', uarr: '↑', darr: '↓',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwj: '\u200D', zwnj: '\u200C', shy: '\u00AD', deg: '°',
}
const RE_UNIT = /<br\s*\/?>|&(?:#x[\da-f]+|#\d+|[a-z]\w*);|[ \t\n\r\f]+|./giu
const RE_INLINE_SPECIAL = /[*_`[\]~^{}\\=!|:]/
const READONLY = '이 글자는 코드에서 고쳐 주세요.'

interface Unit { src: string, text: string }

function entity(body: string): string {
  if (body[0] === '#') {
    const n = body[1].toLowerCase() === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1))
    if (n > 0 && n <= 0x10FFFF)
      return String.fromCodePoint(n)
  }
  else if (Object.hasOwn(ENTITIES, body)) {
    return ENTITIES[body]
  }
  throw new EditError('readonly', READONLY)
}

/** 원문을 화면에 보이는 글자 단위로 나눈다. <br>은 줄바꿈, 이어진 공백은 한 칸이다. */
function parse(src: string): Unit[] {
  const units = Array.from(src.matchAll(RE_UNIT), ([s]): Unit => {
    if (s[0] === '<' && s.length > 1)
      return { src: s, text: '\n' }
    if (s[0] === '&' && s.length > 1)
      return { src: s, text: entity(s.slice(1, -1)) }
    return { src: s, text: /^[ \t\n\r\f]/.test(s) ? ' ' : s }
  })
  units.forEach((u, i) => {
    const isSpace = u.text === ' ' && !u.src.startsWith('&')
    const edge = (n?: Unit) => !n || (n.text === '\n' && n.src[0] === '<')
    if (isSpace && (edge(units[i - 1]) || edge(units[i + 1])))
      u.text = ''
  })
  return units
}

const textOf = (units: Unit[]) => units.map(u => u.text).join('')

/** 원문이 화면에 어떻게 보이는지 돌려준다. */
export function display(src: string) {
  return textOf(parse(src))
}

/** 화면에서 읽은 글자를 비교할 수 있는 모양으로 맞춘다. */
function normalize(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t\f]+/g, ' ').replace(/ *\n */g, '\n').replace(/^ | $/g, '')
}

/** 이어진 공백은 HTML에서 한 칸으로 줄어들므로 두 번째부터 &nbsp;로 바꾼다. */
function keepSpaces(text: string) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .split('\n')
    .map(line => line.replace(/^ +| +$/g, '').replace(/ {2,}/g, s => ` ${'\u00A0'.repeat(s.length - 1)}`))
    .join('\n')
}

interface EncodeOptions { inline: boolean, br: string }

/** value의 [from, to)를 원문에 넣을 수 있게 바꾼다. 앞뒤 글자를 보고 판단한다. */
export function encode(value: string, from: number, to: number, { inline, br }: EncodeOptions) {
  let out = ''
  for (let i = from; i < to; i++) {
    const c = value[i]
    const code = `&#${c.charCodeAt(0)};`
    if (c === '\n')
      out += br
    else if (c === '\u00A0')
      out += '&nbsp;'
    else if (c === '<')
      out += '&lt;'
    else if (c === '&')
      out += /^[#\w]/.test(value.slice(i + 1)) ? '&amp;' : c
    else if (c === '$')
      out += code // 한 줄에 $가 둘이면 Slidev가 수식 기능을 켜며 서버를 다시 시작한다
    else if (c === '{' && (value[i + 1] === '{' || value[i - 1] === '{'))
      out += code
    else if (inline && RE_INLINE_SPECIAL.test(c))
      out += code
    else
      out += c
  }
  return out
}

/** index번째 태그의 run번째 글자 묶음을 value로 바꾼다. 달라진 부분의 원문만 바뀐다. */
export function editText(content: string, index: number, run: number, expected: string, value: string): string {
  const tag = scan(content)[index]
  if (!tag)
    throw new EditError('mismatch', '고칠 위치를 찾지 못했습니다.')
  if (tag.pre || tag.component)
    throw new EditError('readonly', READONLY)

  const next = keepSpaces(value)
  if (tag.inline && next.includes('{{'))
    throw new EditError('readonly', '여기에는 {{를 넣을 수 없습니다. 코드에서 고쳐 주세요.')
  const br = content.match(/<br\s*\/?>/i)?.[0] ?? '<br>'

  let range = tag.runs[run]
  if (!range) {
    const empty = !content.slice(tag.end, tag.innerEnd).trim()
    if (run !== 0 || !empty || normalize(expected) || tag.selfClosing)
      throw new EditError('mismatch', '고칠 위치를 찾지 못했습니다.')
    range = { start: tag.end, end: tag.end }
  }
  const src = content.slice(range.start, range.end)
  if (src.includes('{{'))
    throw new EditError('readonly', READONLY)
  const units = parse(src)
  const old = textOf(units)
  if (old !== normalize(expected))
    throw new EditError('mismatch', '화면의 글자와 코드의 글자가 달라 저장하지 않았습니다.')

  const options = { inline: tag.inline, br }

  // 앞뒤로 같은 부분은 원문을 그대로 쓴다
  let head = 0
  let headLength = 0
  while (head < units.length && next.startsWith(units[head].text, headLength)) {
    headLength += units[head].text.length
    head++
  }
  let tail = units.length
  let tailLength = 0
  while (tail > head) {
    const t = units[tail - 1].text
    const at = next.length - tailLength - t.length
    if (at < headLength || !next.startsWith(t, at))
      break
    tailLength += t.length
    tail--
  }
  const join = (list: Unit[]) => list.map(u => u.src).join('')
  const kept = join(units.slice(0, head)) + encode(next, headLength, next.length - tailLength, options) + join(units.slice(tail))

  // 남긴 부분과 새 글자가 붙어 다른 뜻이 되면 전체를 새로 쓴다
  for (const out of [kept, encode(next, 0, next.length, options)]) {
    if (out.includes('{{') || display(out) !== next || hasNewMarkup(src, out))
      continue
    const result = place(content, tag, range, src, out, expected, value)
    if (sameStructure(content, result, tag, run, next))
      return result
  }
  throw new EditError('error', '이 글자를 안전하게 저장할 수 없습니다. 코드에서 고쳐 주세요.')
}

const RE_SPACE = /[ \t\n\r\f]/

/** 글자 묶음의 자리에 out을 넣는다. 이웃한 태그와의 공백, 빈 줄, 줄 처음의 기호를 함께 맞춘다. */
function place(content: string, tag: Tag, range: Run, src: string, out: string, expected: string, value: string) {
  let { start, end } = range
  out = out.replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '')
  // 빈 줄은 Markdown의 HTML 블록을 끝낸다
  if (!/\n[ \t]*\n/.test(src))
    out = out.replace(/\n(?:[ \t]*\n)+/g, '\n')
  out = guardLines(out, src, tag.inline, /(?:^|\n)[ \t]*$/.test(content.slice(0, start)))

  if (out && value.startsWith(' ') && !RE_SPACE.test(content[start - 1] ?? ''))
    out = ` ${out}`
  else if (expected.startsWith(' ') && !value.startsWith(' '))
    while (start > tag.end && RE_SPACE.test(content[start - 1])) start--
  if (out && value.endsWith(' ') && !RE_SPACE.test(content[end] ?? ''))
    out += ' '
  else if (expected.endsWith(' ') && !value.endsWith(' '))
    while (end < tag.innerEnd && RE_SPACE.test(content[end])) end++

  const before = content.slice(0, start)
  const emptied = !out && /^[ \t]*\n/.test(content.slice(end)) && before.match(/\n[ \t]*$/)
  return (emptied ? before.slice(0, emptied.index) : before) + out + content.slice(end)
}

/** 새로 생긴 줄의 첫 글자가 슬라이드 경계, 코드 블록, 목록, 제목이 되지 않게 한다. */
function guardLines(out: string, src: string, inline: boolean, lineStart: boolean) {
  const known = new Set(src.split('\n').map(l => l.trim()))
  const special = inline ? /^[-=#>+*`~]|^\d+[.)](?=\s|$)/ : /^(?:---|```|~~~)/
  return out.split('\n').map((line, i) => {
    const text = line.trimStart()
    if ((i === 0 && !lineStart) || !special.test(text) || known.has(line.trim()))
      return line
    return `${line.slice(0, line.length - text.length)}&#${text.charCodeAt(0)};${text.slice(1)}`
  }).join('\n')
}

/** 원문에 변환 없이 적혀 있던 <나 &가 새 글자와 붙어 태그나 엔티티가 되는지 확인한다. */
function hasNewMarkup(src: string, out: string) {
  const find = (s: string) => s.replace(/<br\s*\/?>|&(?:#x[\da-f]+|#\d+|[a-z]\w*);/gi, ' ').match(/<[a-z/!?]|&[#\w]+/gi) ?? []
  const old = find(src)
  return find(out).some(m => !old.includes(m))
}

/** 글자만 바뀌고 슬라이드와 태그의 구조는 그대로인지 저장하기 전에 확인한다. */
function sameStructure(before: string, after: string, tag: Tag, run: number, next: string) {
  const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0
  const shape = (tags: Tag[]) => tags.map(t => `${t.name} ${t.inline}`).join()
  const tags = scan(after)
  const at = tags[tag.index]?.runs[run]
  return shape(tags) === shape(scan(before))
    && count(after, /^---/gm) === count(before, /^---/gm)
    && count(after, /^\s*(?:```|~~~)/gm) === count(before, /^\s*(?:```|~~~)/gm)
    && count(after, /^[ \t]*$/gm) <= count(before, /^[ \t]*$/gm)
    && (!next || (!!at && display(after.slice(at.start, at.end)) === next))
}
