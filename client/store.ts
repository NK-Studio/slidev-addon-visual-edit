import type { StylePatch } from '../core/style.ts'
import { computed, ref, shallowRef } from 'vue'
import { domHash, slideRoot } from './dom.ts'

export type Edit = { style: StylePatch } | { run: number, expected: string, value: string }

interface Entry { no: number, before: string, after: string }
type Result = { ok: true, no: number, hash: string, before: string, after: string } | { ok: false, code: string, message: string }
interface Nav { currentSlideNo: { value: number }, go: (no: number) => Promise<void> }

export const editing = ref(false)
/** 현재 슬라이드에서 선택한 태그의 순번 */
export const selected = ref<number | null>(null)
export const toast = shallowRef<{ text: string, copy?: string } | null>(null)

/**
 * 알림을 띄운다. 저장하지 못한 글자(copy)가 있는 알림은 사용자가 닫거나 복사할 때까지 남긴다.
 * @param copy 저장하지 못해 사용자가 되찾아야 하는 글자
 */
export function notify(text: string, copy?: string) {
  const kept = toast.value?.copy
  if (kept === undefined || copy !== undefined)
    toast.value = { text, copy: kept === undefined ? copy : `${kept}\n\n${copy}` }
}

/** 저장 요청을 보냈지만 아직 결과를 모르는 글자 */
export const unsaved = new Set<{ value: string }>()

const undoStack = shallowRef<Entry[]>([])
const redoStack = shallowRef<Entry[]>([])
const pending = ref(0)
export const canUndo = computed(() => undoStack.value.length > 0 || pending.value > 0)
export const canRedo = computed(() => redoStack.value.length > 0)

/** 편집은 이 컴퓨터에서 연 개발 화면에서만 할 수 있다. 서버도 같은 기준으로 확인한다. */
export function isLocal() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
}

let nav: Nav
export function bindNav(value: Nav) {
  nav = value
}

async function post(action: string, body: object): Promise<Result> {
  try {
    const res = await fetch(`/__visual-edit/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return await res.json()
  }
  catch {
    return { ok: false, code: 'error', message: '개발 서버에 연결할 수 없어 저장하지 못했습니다.' }
  }
}

/** 저장한 내용으로 슬라이드가 다시 그려질 때까지 기다린다. */
async function rendered(no: number, hash: string) {
  const until = performance.now() + 5000
  while (slideRoot(no) && domHash(no) !== hash) {
    if (performance.now() > until) {
      notify('저장했지만 화면이 갱신되지 않았습니다. 새로 고침해 주세요.')
      return
    }
    await new Promise(r => setTimeout(r, 20))
  }
}

function forget(no: number) {
  undoStack.value = undoStack.value.filter(e => e.no !== no)
  redoStack.value = redoStack.value.filter(e => e.no !== no)
}

// 저장은 한 번에 하나씩, 앞선 저장이 화면에 반영된 뒤에 보낸다.
let chain: Promise<unknown> = Promise.resolve()
const savedHash = new Map<number, string>()

function schedule(job: () => Promise<void>) {
  pending.value++
  chain = chain.then(job).catch(e => console.error('[visual-edit]', e)).finally(() => {
    if (--pending.value === 0)
      savedHash.clear()
  })
  return chain
}

export const idle = () => chain

/** 편집할 수 있는 글자인지 저장하지 않고 확인한다. */
export async function probe(no: number, index: number, run: number, text: string) {
  return post('edit', { no, base: domHash(no), index, run, expected: text, value: text })
}

/** @param revert 저장하지 못했을 때 화면을 되돌린다 */
export function enqueue(no: number, index: number, edit: Edit, revert: () => void) {
  const shown = domHash(no)
  const text = 'value' in edit ? edit : null
  if (text)
    unsaved.add(text)
  return schedule(async () => {
    const result = await post('edit', { no, base: savedHash.get(no) ?? shown, index, ...edit })
    if (text)
      unsaved.delete(text)
    if (!result.ok) {
      revert()
      if (result.code === 'conflict')
        forget(no)
      notify(result.message, text?.value)
      return
    }
    if (result.before === result.after)
      return
    savedHash.set(no, result.hash)
    undoStack.value = [...undoStack.value, { no, before: result.before, after: result.after }]
    redoStack.value = []
    await rendered(no, result.hash)
  })
}

function step(source: typeof undoStack, target: typeof undoStack, now: 'before' | 'after', next: 'before' | 'after') {
  return schedule(async () => {
    const entry = source.value.at(-1)
    if (!entry)
      return
    const fail = (message: string, code: string) => {
      if (code === 'conflict')
        forget(entry.no)
      notify(code === 'conflict' ? '코드에서 이 슬라이드가 바뀌어 되돌릴 수 없습니다.' : message)
    }
    const found = await post('find', { no: entry.no, content: entry[now] })
    if (!found.ok)
      return fail(found.message, found.code)
    if (nav.currentSlideNo.value !== found.no)
      await nav.go(found.no)
    const result = await post('restore', { no: found.no, from: entry[now], to: entry[next] })
    if (!result.ok)
      return fail(result.message, result.code)
    savedHash.set(found.no, result.hash)
    source.value = source.value.slice(0, -1)
    target.value = [...target.value, { ...entry, no: found.no }]
    await rendered(found.no, result.hash)
  })
}

export const undo = () => step(undoStack, redoStack, 'after', 'before')
export const redo = () => step(redoStack, undoStack, 'before', 'after')
