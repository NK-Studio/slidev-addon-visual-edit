import type { StylePatch } from '../core/style.ts'

export type SlideElement = HTMLElement | SVGSVGElement

const MEDIA = 'img, svg, video, iframe, canvas, [data-ve-c]'

export function slideRoot(no: number) {
  return document.querySelector<HTMLElement>(`#slide-content [data-slidev-no="${no}"]`)
}

/** 화면에 그려진 슬라이드 내용의 해시. 편집할 수 없는 슬라이드면 undefined. */
export function domHash(no: number) {
  return slideRoot(no)?.querySelector('[data-ve]')?.getAttribute('data-ve')?.split(':')[0]
}

export function findEl(no: number, index: number) {
  return slideRoot(no)?.querySelector<SlideElement>(`[data-ve$=":${index}"]`) ?? null
}

export function indexOf(el: Element) {
  return Number(el.getAttribute('data-ve')!.split(':')[1])
}

export const isMedia = (el: Element) => el.matches(MEDIA)

const BLANK = /^[ \t\n\r\f]*$/

/** 다른 태그로 끊기지 않고 이어진 글자와 <br>. core/scan.ts의 runs와 순서가 같다. */
export function domRuns(el: Element): { nodes: ChildNode[], text: string }[] {
  const groups: ChildNode[][] = [[]]
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeName === 'BR')
      groups.at(-1)!.push(node)
    else
      groups.push([])
  }
  return groups
    .filter(nodes => nodes.some(n => n.nodeType === Node.TEXT_NODE && !BLANK.test((n as Text).data)))
    .map(nodes => ({ nodes, text: runText(el, nodes) }))
}

function runText(el: Element, nodes: ChildNode[]) {
  const boxes = /flex|grid/.test(getComputedStyle(el).display)
  const besideInline = (n: ChildNode | null) => {
    while (n && n.nodeType === Node.COMMENT_NODE)
      n = null
    return !boxes && n instanceof Element && getComputedStyle(n).display.startsWith('inline')
  }
  let text = nodes
    .map(n => n.nodeName === 'BR' ? '\n' : (n as Text).data.replace(/[ \t\n\r\f]+/g, ' '))
    .join('')
    .replace(/ *\n */g, '\n')
  if (!besideInline(nodes[0].previousSibling))
    text = text.replace(/^ /, '')
  if (!besideInline(nodes.at(-1)!.nextSibling))
    text = text.replace(/ $/, '')
  return text
}

export type Hit = { kind: 'element', el: SlideElement } | { kind: 'blank' } | { kind: 'code' }

/**
 * 화면의 한 점에서 편집할 요소를 찾는다. 위를 덮은 빈 상자는 지나친다.
 * 클릭을 받지 않게 만든 장식 이미지(pointer-events: none)는 다른 것이 없을 때만 고른다.
 */
export function hitAt(x: number, y: number): Hit {
  const first = () => {
    for (const el of document.elementsFromPoint(x, y)) {
      const found = el.closest('#slide-content [data-slidev-no]') ? hit(el) : null
      if (found && found.kind !== 'blank')
        return found
    }
  }
  const direct = first()
  if (direct)
    return direct
  const root = document.documentElement
  root.classList.add('ve-probe')
  const behind = first()
  root.classList.remove('ve-probe')
  return behind ?? { kind: 'blank' }
}

/** 클릭한 요소가 편집할 요소인지, 빈 곳인지, 코드로만 고칠 수 있는 부분인지 정한다. */
function hit(target: Element): Hit {
  const el = target.closest<SlideElement>('[data-ve]')
  if (el && (el === target || isMedia(el))) {
    if (isMedia(el) || domRuns(el).length || !el.childElementCount)
      return { kind: 'element', el }
    return { kind: 'blank' }
  }
  const own = domRuns(target).length > 0 || target.closest('img, svg, video, iframe, canvas')
  return { kind: own ? 'code' : 'blank' }
}

/** 글 안의 인라인 요소는 옮길 수 없으므로 가장 가까운 바깥 블록을 옮긴다. */
export function moveTarget(el: SlideElement): SlideElement | null {
  let at: SlideElement | null = el
  while (at && !isReplaced(at) && /^(?:inline|contents)$/.test(getComputedStyle(at).display))
    at = parentOf(at)
  return at
}

const isReplaced = (el: Element) => el.matches('img, svg, video, iframe, canvas')

export function parentOf(el: SlideElement) {
  return el.parentElement?.closest<SlideElement>('[data-ve]') ?? null
}

/** 슬라이드 좌표 1px이 화면에서 몇 px인지. 바깥 요소의 크기 조절도 포함한다. */
export function localScale(el: SlideElement) {
  let parent = el.parentElement
  while (parent && !parent.offsetWidth)
    parent = parent.parentElement
  return parent ? parent.getBoundingClientRect().width / parent.offsetWidth : 1
}

export function getTranslate(el: SlideElement): [number, number] {
  const value = getComputedStyle(el).translate
  if (!value || value === 'none')
    return [0, 0]
  const size = el instanceof HTMLElement ? [el.offsetWidth, el.offsetHeight] : [0, 0]
  const [x, y = 0] = value.split(' ').map((v, i) => v.endsWith('%') ? Number.parseFloat(v) / 100 * size[i] : Number.parseFloat(v))
  return [x, y]
}

export function getScale(el: SlideElement) {
  return Number.parseFloat(getComputedStyle(el).scale) || 1
}

/** 너비를 바꾸면 줄바꿈이 달라지는 글 상자인지 */
export function canResizeWidth(el: SlideElement) {
  const { display, whiteSpace } = getComputedStyle(el)
  return !isMedia(el) && display !== 'inline' && !/^(?:nowrap|pre)$/.test(whiteSpace) && domRuns(el).length > 0
}

/**
 * 스타일을 화면에 적용하고, 저장할 값을 돌려준다.
 * style.css의 !important에 밀릴 때만 !important를 붙인다.
 */
export function applyStyle(el: SlideElement, patch: StylePatch): StylePatch {
  const style = el.style
  const transition = [style.getPropertyValue('transition'), style.getPropertyPriority('transition')]
  style.setProperty('transition', 'none', 'important')
  const computed = (name: string) => getComputedStyle(el).getPropertyValue(name)
  const out: StylePatch = {}
  for (const [name, value] of Object.entries(patch) as [keyof StylePatch, string | null][]) {
    if (value === null) {
      style.removeProperty(name)
      out[name] = null
      continue
    }
    style.setProperty(name, value)
    const normal = computed(name)
    style.setProperty(name, value, 'important')
    if (computed(name) === normal) {
      style.setProperty(name, value)
      out[name] = value
    }
    else {
      out[name] = `${value} !important`
    }
  }
  style.removeProperty('transition')
  if (transition[0])
    style.setProperty('transition', transition[0], transition[1])
  return out
}

/** 값을 지웠을 때 기본값(none)이 되면 0이나 1을 적지 않고 지운다. */
export function orRemove(el: SlideElement, name: 'translate' | 'scale', value: string, isDefault: boolean): string | null {
  if (!isDefault)
    return value
  const saved = [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]
  el.style.removeProperty(name)
  const none = /^(?:none|)$/.test(getComputedStyle(el).getPropertyValue(name))
  if (saved[0])
    el.style.setProperty(name, saved[0], saved[1])
  return none ? null : value
}

export function toHex(color: string) {
  const m = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
  return m && m[4] !== '0' ? `#${m.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('')}` : null
}

/** 자료의 색 버튼에 보일 색: :root에 정의한 색 변수 중 글자색으로 쓰는 것과 --slide-* */
export function deckColors(): string[] {
  const defined = new Map<string, string>()
  const used = new Set<string>()
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        for (const [, name] of rule.style.getPropertyValue('color').matchAll(/var\(\s*(--[\w-]+)/g))
          used.add(name)
        if (/:root\b/.test(rule.selectorText)) {
          for (const name of rule.style) {
            if (name.startsWith('--'))
              defined.set(name, rule.style.getPropertyValue(name).trim())
          }
        }
      }
      const inner = rule instanceof CSSImportRule ? rule.styleSheet : 'cssRules' in rule ? rule as CSSGroupingRule : null
      if (inner) {
        try {
          visit(inner.cssRules)
        }
        catch {} // 다른 출처의 스타일시트는 읽을 수 없다
      }
    }
  }
  for (const sheet of document.styleSheets) {
    // Slidev, 테마, 라이브러리의 색은 뺀다. 개발 화면에서는 Vite가 파일 경로를 적어 둔다.
    const file = (sheet.ownerNode as HTMLElement | null)?.dataset.viteDevId
    if (file && !file.includes('/node_modules/'))
      visit(sheet.cssRules)
  }

  const colors = new Set<string>()
  const probe = document.body.appendChild(document.createElement('i'))
  for (const [name, value] of defined) {
    if (!used.has(name) && !name.startsWith('--slide-'))
      continue
    probe.style.color = ''
    probe.style.color = value
    const hex = probe.style.color && toHex(getComputedStyle(probe).color)
    if (hex)
      colors.add(hex)
  }
  probe.remove()
  return [...new Set([...colors, '#ffffff', '#a0a0a0'])]
}
