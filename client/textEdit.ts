import type { SlideElement } from './dom.ts'
import { shallowRef } from 'vue'
import { domRuns, findEl, indexOf } from './dom.ts'
import { enqueue, idle, notify, probe, toast, unsaved } from './store.ts'
import { stash } from './rescue.ts'

interface Session {
  no: number
  index: number
  run: number
  expected: string
  input: HTMLElement
  nodes: ChildNode[]
  /** 글자가 없던 태그라 되돌릴 노드도 없다 */
  empty: boolean
}

const session = shallowRef<Session | null>(null)
export const textSession = session

/** 입력 상자의 글자. 브라우저가 커서를 보이려고 끝에 넣은 줄바꿈은 뺀다. */
function read({ input, expected }: Session) {
  const raw = [...input.childNodes].map(n => n.nodeName === 'BR' ? '\n' : n.textContent).join('')
  return expected.endsWith('\n') ? raw : raw.replace(/\n$/, '')
}

function runAt(runs: { nodes: ChildNode[] }[], x: number, y: number) {
  const node = document.caretRangeFromPoint?.(x, y)?.startContainer
  const at = runs.findIndex(r => r.nodes.some(n => n === node))
  return Math.max(at, 0)
}

function placeCaret(input: HTMLElement, x: number, y: number) {
  const range = document.caretRangeFromPoint?.(x, y)
  const selection = getSelection()!
  if (range && input.contains(range.startContainer)) {
    selection.removeAllRanges()
    selection.addRange(range)
  }
  else {
    selection.selectAllChildren(input)
    selection.collapseToEnd()
  }
}

/** 더블클릭한 글자 묶음을 그 자리에서 고치기 시작한다. */
export async function startText(no: number, target: SlideElement, x: number, y: number) {
  const index = indexOf(target)
  await idle()
  const el = findEl(no, index)
  if (!el || session.value)
    return
  const runs = domRuns(el)
  if (!runs.length && el.childElementCount)
    return
  const run = runAt(runs, x, y)
  const { nodes, text } = runs[run] ?? { nodes: [], text: '' }
  const allowed = await probe(no, index, run, text)
  if (!allowed.ok) {
    notify(allowed.message)
    return
  }
  // 확인하는 사이에 슬라이드가 다시 그려졌으면 그만둔다
  if (!el.isConnected || session.value)
    return

  const input = document.createElement('ve-text')
  input.setAttribute('contenteditable', 'plaintext-only')
  input.setAttribute('spellcheck', 'false')
  input.style.whiteSpace = getComputedStyle(el).whiteSpace === 'nowrap' ? 'pre' : 'pre-wrap'
  input.textContent = text
  if (nodes.length)
    nodes[0].before(input)
  else
    el.append(input)
  nodes.forEach(n => n.remove())
  session.value = { no, index, run, expected: text, input, nodes, empty: !nodes.length }
  input.focus({ preventScroll: true })
  placeCaret(input, x, y)
}

function restore({ input, nodes }: Session) {
  if (input.isConnected)
    input.replaceWith(...nodes)
}

export function cancelText() {
  const s = session.value
  session.value = null
  if (s)
    restore(s)
}

export function commitText() {
  const s = session.value
  if (!s)
    return
  session.value = null
  const value = read(s)
  if (!s.input.isConnected) {
    if (value !== s.expected)
      notify('코드에서 이 슬라이드가 바뀌어 저장하지 않았습니다.', value)
    return
  }
  if (value === s.expected)
    return restore(s)

  // 다시 그려질 때까지 고친 글자를 그대로 보여 준다
  const preview = value.split('\n').flatMap((line, i) => i ? [document.createElement('br'), document.createTextNode(line)] : [document.createTextNode(line)])
  s.input.replaceWith(...preview)
  enqueue(s.no, s.index, { run: s.run, expected: s.expected, value }, () => {
    if (preview[0].isConnected) {
      preview[0].before(...s.nodes)
      preview.forEach(n => n.remove())
    }
  })
}

/** 글자를 고치는 동안의 키 입력. 한글을 조합하는 중에는 입력기에 맡긴다. */
export function onTextKey(e: KeyboardEvent) {
  e.stopImmediatePropagation()
  if (e.isComposing || e.keyCode === 229)
    return
  if (e.key === 'Escape') {
    e.preventDefault()
    cancelText()
  }
  else if (e.key === 'Enter') {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey)
      commitText()
    else
      document.execCommand('insertLineBreak')
  }
}

// 코드에서 슬라이드를 더하거나 설정을 바꾸면 Slidev가 화면을 새로 고친다
addEventListener('pagehide', () => {
  const s = session.value
  const typing = s && read(s) !== s.expected ? [read(s)] : []
  stash([toast.value?.copy, ...[...unsaved].map(e => e.value), ...typing])
})
