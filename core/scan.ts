import { createHash } from 'node:crypto'

/** 다른 태그로 끊기지 않고 이어진 글자와 <br>. 양끝 공백은 빠져 있다. */
export interface Run { start: number, end: number }

export interface Tag {
  /** <br>을 뺀 태그 순번. 글자를 고쳐도 바뀌지 않는다. */
  index: number
  name: string
  start: number
  /** 여는 태그의 끝 */
  end: number
  /** 닫는 태그의 시작 */
  innerEnd: number
  selfClosing: boolean
  component: boolean
  /** Markdown 문단 안에 있어 글자가 Markdown으로 해석되는지 */
  inline: boolean
  /** <pre> 안이라 공백이 그대로 보이는지 */
  pre: boolean
  inSvg: boolean
  runs: Run[]
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const RAW = new Set(['script', 'style', 'textarea'])
const BLOCK_NAMES = 'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul'
const RE_BLOCK = new RegExp(`^ {0,3}</?(?:${BLOCK_NAMES})(?:\\s|/?>|$)`, 'i')
const RE_RAW_BLOCK = /^ {0,3}<(?:script|pre|style|textarea)(?:\s|>|$)/i
const RE_RAW_BLOCK_END = /<\/(?:script|pre|style|textarea)>/i
const RE_LONE_TAG = /^ {0,3}<(?:\/[a-z][\w-]*\s*|[a-z][\w-]*(?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?)>\s*$/i
const RE_FENCE = /^\s*(`{3,}|~{3,})/
const RE_TAG_NAME = /[a-z][\w.-]*/iy
const RE_BLANK_RUN = /<br\s*\/?>|[ \t\n\r\f]+/gi
const RE_EDGE_SPACE = /^[ \t\n\r\f]+|[ \t\n\r\f]+$/g
const RE_DRAG = /(?<![</\w])v-drag|<v-?drag/i

type LineKind = 'html' | 'text' | 'code'

/** markdown-it이 각 줄을 HTML 블록, 문단, 코드 중 무엇으로 읽는지 정한다. */
function classifyLines(content: string) {
  const starts: number[] = []
  const kinds: LineKind[] = []
  let pos = 0
  let fence = ''
  let until: RegExp | null = null
  let html = false
  let prev: 'blank' | 'text' | 'code' | 'html' = 'blank'
  for (const line of content.split('\n')) {
    starts.push(pos)
    pos += line.length + 1
    const blank = !line.trim()
    let kind: LineKind = 'text'
    if (fence) {
      kind = 'code'
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).replace(/[`~]/g, '').trim())
        fence = ''
    }
    else if (until) {
      kind = 'html'
      if (until.test(line))
        until = null
    }
    else if (html && !blank) {
      kind = 'html'
    }
    else if (blank) {
      html = false
      prev = prev === 'code' ? 'code' : 'blank'
      kinds.push('text')
      continue
    }
    else if (RE_FENCE.test(line)) {
      fence = line.match(RE_FENCE)![1]
      kind = 'code'
      prev = 'blank'
      kinds.push(kind)
      continue
    }
    else if (/^(?: {4}|\t)/.test(line) && prev !== 'text') {
      kind = 'code'
    }
    else if (RE_RAW_BLOCK.test(line)) {
      kind = 'html'
      if (!RE_RAW_BLOCK_END.test(line))
        until = RE_RAW_BLOCK_END
    }
    else if (/^ {0,3}<!--/.test(line)) {
      kind = 'html'
      if (!line.includes('-->'))
        until = /-->/
    }
    else if (RE_BLOCK.test(line) || (prev !== 'text' && RE_LONE_TAG.test(line))) {
      kind = 'html'
      html = true
    }
    prev = kind
    kinds.push(kind)
  }
  return (offset: number): LineKind => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= offset)
        lo = mid
      else
        hi = mid - 1
    }
    return kinds[lo]
  }
}

/** 여는 태그가 끝나는 위치(> 다음). 끝나지 않으면 -1. */
function openTagEnd(content: string, from: number) {
  let quote = ''
  for (let i = from; i < content.length; i++) {
    const c = content[i]
    if (quote) {
      if (c === quote)
        quote = ''
    }
    else if (c === '"' || c === '\'') {
      quote = c
    }
    else if (c === '>') {
      return i + 1
    }
  }
  return -1
}

export function scan(content: string): Tag[] {
  const kindAt = classifyLines(content)
  const tags: Tag[] = []
  const stack: Tag[] = []
  let runStart = 0
  let i = 0

  function closeRun(at: number) {
    const parent = stack.at(-1)
    const raw = content.slice(runStart, at)
    if (parent && raw.replace(RE_BLANK_RUN, '')) {
      const lead = raw.length - raw.replace(/^[ \t\n\r\f]+/, '').length
      parent.runs.push({ start: runStart + lead, end: runStart + lead + raw.replace(RE_EDGE_SPACE, '').length })
    }
  }

  while (i < content.length) {
    const c = content[i]
    if (c === '{' && content[i + 1] === '{') {
      const end = content.indexOf('}}', i + 2)
      i = end < 0 ? i + 2 : end + 2
      continue
    }
    if (c === '`' && kindAt(i) === 'text') {
      const ticks = content.slice(i).match(/^`+/)![0]
      const paragraphEnd = content.slice(i).search(/\n[ \t]*\n/)
      const rest = content.slice(i + ticks.length, paragraphEnd < 0 ? undefined : i + paragraphEnd)
      const close = rest.match(new RegExp(`(?<!\`)${ticks}(?!\`)`))
      i += ticks.length + (close ? close.index! + ticks.length : 0)
      continue
    }
    if (c !== '<' || kindAt(i) === 'code') {
      i++
      continue
    }
    if (content.startsWith('<!--', i)) {
      closeRun(i)
      const end = content.indexOf('-->', i + 4)
      i = end < 0 ? content.length : end + 3
      runStart = i
      continue
    }
    const closing = content[i + 1] === '/'
    RE_TAG_NAME.lastIndex = i + (closing ? 2 : 1)
    const name = RE_TAG_NAME.exec(content)?.[0]
    const after = name && content[RE_TAG_NAME.lastIndex]
    // <https://…> 같은 자동 링크와 '1 <a' 같은 글자는 태그가 아니다
    if (!name || !after || !/[\s/>]/.test(after)) {
      i++
      continue
    }
    const end = openTagEnd(content, RE_TAG_NAME.lastIndex)
    if (end < 0) {
      i++
      continue
    }
    const lower = name.toLowerCase()
    if (lower === 'br') {
      i = end
      continue
    }
    closeRun(i)
    if (closing) {
      const at = stack.findLastIndex(t => t.name === name)
      if (at >= 0) {
        for (const t of stack.splice(at))
          t.innerEnd = i
      }
      i = runStart = end
      continue
    }
    if (RAW.has(lower)) {
      const close = content.slice(end).search(new RegExp(`</${lower}\\s*>`, 'i'))
      i = runStart = close < 0 ? content.length : openTagEnd(content, end + close)
      continue
    }
    const parent = stack.at(-1)
    const selfClosing = content[end - 2] === '/'
    const tag: Tag = {
      index: tags.length,
      name,
      start: i,
      end,
      innerEnd: end,
      selfClosing,
      component: /^[A-Z]|-/.test(name),
      inline: kindAt(i) === 'text',
      pre: lower === 'pre' || !!parent?.pre,
      inSvg: !!parent && (parent.inSvg || parent.name === 'svg'),
      runs: [],
    }
    tags.push(tag)
    if (!selfClosing && !VOID.has(lower)) {
      tag.innerEnd = content.length
      stack.push(tag)
    }
    i = runStart = end
  }
  closeRun(content.length)
  return tags
}

export function hash(content: string) {
  return createHash('sha1').update(content).digest('hex').slice(0, 10)
}

/**
 * 화면의 요소와 원본 태그를 잇는 표시. 컴포넌트에는 data-ve-c도 붙는다.
 * 내장 v-drag는 원본 안의 글자 위치로 저장하므로, 쓰는 슬라이드는 건드리지 않는다.
 */
export function marks(content: string): { at: number, text: string }[] {
  if (RE_DRAG.test(content))
    return []
  const id = hash(content)
  return scan(content)
    .filter(t => !t.inSvg && !/^(?:template|slot|v-.*|V[A-Z].*)$/.test(t.name))
    .map(t => ({
      at: t.start + 1 + t.name.length,
      text: ` data-ve="${id}:${t.index}"${t.component ? ' data-ve-c=""' : ''}`,
    }))
}
