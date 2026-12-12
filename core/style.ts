import { EditError } from './error.ts'
import { scan } from './scan.ts'

const PX = String.raw`-?\d+px`
const VALUES = {
  'translate': new RegExp(`^${PX}(?: ${PX})?$`),
  'scale': /^\d+(?:\.\d{1,3})?$/,
  'width': /^\d+px$/,
  'font-size': /^\d+px$/,
  'color': /^#[\da-f]{6}$/i,
  'font-weight': /^(?:400|700)$/,
}
export type StyleName = keyof typeof VALUES
export type StylePatch = Partial<Record<StyleName, string | null>>

function check(patch: StylePatch) {
  for (const [name, value] of Object.entries(patch)) {
    const rule = Object.hasOwn(VALUES, name) && VALUES[name as StyleName]
    if (!rule || (value !== null && (typeof value !== 'string' || !rule.test(value.replace(/ !important$/, '')))))
      throw new EditError('error', `저장할 수 없는 스타일입니다: ${name}`)
  }
}

interface Attr { name: string, start: number, end: number, valueStart: number, valueEnd: number }

function attributes(content: string, from: number, to: number): Attr[] {
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  const list: Attr[] = []
  re.lastIndex = from
  for (let m = re.exec(content); m && m.index < to; m = re.exec(content)) {
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    const end = m.index + m[0].length
    const valueEnd = end - (m[2] !== undefined || m[3] !== undefined ? 1 : 0)
    list.push({ name: m[1], start: m.index, end, valueStart: valueEnd - value.length, valueEnd })
  }
  return list
}

/** 선언을 ;까지 포함한 조각으로 나눈다. 괄호와 따옴표 안의 ;는 건너뛴다. */
function declarations(css: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let from = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (quote)
      quote = c === quote ? '' : quote
    else if (c === '"' || c === '\'')
      quote = c
    else if (c === '(')
      depth++
    else if (c === ')')
      depth--
    else if (c === ';' && depth <= 0 && !/&#?\w+$/.test(css.slice(from, i)))
      parts.push(css.slice(from, from = i + 1))
  }
  if (from < css.length)
    parts.push(css.slice(from))
  return parts
}

function patchCss(css: string, patch: StylePatch) {
  let parts = declarations(css)
  for (const [name, value] of Object.entries(patch)) {
    const at = parts.findLastIndex(p => p.split(':')[0].trim().toLowerCase() === name)
    if (value === null) {
      parts = parts.filter(p => p.split(':')[0].trim().toLowerCase() !== name)
    }
    else if (at >= 0) {
      parts[at] = parts[at].replace(/(:\s*)[\s\S]*?(\s*;?\s*)$/, (_, a, b) => a + value + b)
    }
    else {
      const text = parts.join('')
      const glue = !text.trim() ? '' : /;\s*$/.test(text) ? (/\s$/.test(text) ? '' : ' ') : '; '
      parts = declarations(`${text.trim() ? text : ''}${glue}${name}: ${value}`)
    }
  }
  return parts.join('')
}

/** index번째 태그의 style에서 편집기가 쓰는 속성만 바꾼다. null은 삭제다. */
export function editStyle(content: string, index: number, patch: StylePatch): string {
  check(patch)
  const tag = scan(content)[index]
  if (!tag)
    throw new EditError('mismatch', '고칠 위치를 찾지 못했습니다.')
  const nameEnd = tag.start + 1 + tag.name.length
  const list = attributes(content, nameEnd, tag.end - 1)
  const style = list.find(a => a.name.toLowerCase() === 'style')
  if (style) {
    const css = patchCss(content.slice(style.valueStart, style.valueEnd), patch)
    if (css.trim())
      return content.slice(0, style.valueStart) + css + content.slice(style.valueEnd)
    const before = content.slice(0, style.start).replace(/\s+$/, '')
    return before + content.slice(style.end)
  }
  const css = patchCss('', patch)
  if (!css)
    return content
  const at = list.at(-1)?.end ?? nameEnd
  return `${content.slice(0, at)} style="${css}"${content.slice(at)}`
}
