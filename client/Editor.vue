<!-- 편집 모드의 선택 테두리, 손잡이, 패널 -->
<script setup lang="ts">
import type { StylePatch } from '../core/style.ts'
import type { SlideElement } from './dom.ts'
import { lockShortcuts, useNav } from '@slidev/client'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import ColorPicker from './ColorPicker.vue'
import { applyStyle, canResizeWidth, deckColors, domHash, findEl, getScale, getTranslate, hitAt, indexOf, isMedia, localScale, moveTarget, orRemove, parentOf, toHex } from './dom.ts'
import ModeSwitch from './ModeSwitch.vue'
import { bindNav, canRedo, canUndo, enqueue, notify, redo, selected, undo } from './store.ts'
import { cancelText, commitText, onTextKey, startText, textSession } from './textEdit.ts'

interface Box { left: number, top: number, width: number, height: number }
type Corner = 'nw' | 'ne' | 'sw' | 'se'

const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']
const RESET: StylePatch = { 'translate': null, 'scale': null, 'font-size': null, 'color': null, 'font-weight': null }

const nav = useNav()
const no = nav.currentSlideNo
bindNav(nav)

// ── 선택 요소의 화면 위치 ──────────────────────────────
const hovered = shallowRef<SlideElement | null>(null)
const hoverBox = ref<Box | null>(null)
const box = ref<Box | null>(null)
const info = ref({ label: '', media: false, width: false, parent: false, size: 0, color: '#ffffff', bold: false })
const panel = ref<HTMLElement>()
const panelPos = ref({ left: 0, top: 0 })
const colors = ref<string[]>([])
const picking = ref(false)
const picker = ref<InstanceType<typeof ColorPicker>>()
const pickerButton = ref<HTMLElement>()
const pickerPos = ref({ left: 0, top: 0 })

const current = () => selected.value === null ? null : findEl(no.value, selected.value)

function toBox(el: Element): Box {
  const { left, top, width, height } = el.getBoundingClientRect()
  return { left, top, width, height }
}
const same = (a: object | null, b: object | null) => JSON.stringify(a) === JSON.stringify(b)

let frame = 0
function track() {
  frame = requestAnimationFrame(track)
  if (textSession.value && !textSession.value.input.isConnected)
    commitText()
  const el = current()
  const nextBox = el && toBox(el)
  if (!same(nextBox, box.value))
    box.value = nextBox
  const h = hovered.value?.isConnected && hovered.value !== el ? toBox(hovered.value) : null
  if (!same(h, hoverBox.value))
    hoverBox.value = h
  if (!el || !nextBox)
    return
  const style = getComputedStyle(el)
  const nextInfo = {
    label: el.localName + [...el.classList].slice(0, 2).map(c => `.${c}`).join(''),
    media: isMedia(el),
    width: canResizeWidth(el),
    parent: !!parentOf(el),
    size: Math.round(Number.parseFloat(style.fontSize)),
    color: toHex(style.color) ?? '#ffffff',
    bold: Number(style.fontWeight) >= 600,
  }
  if (!same(nextInfo, info.value))
    info.value = nextInfo
  if (panel.value) {
    const { offsetWidth: w, offsetHeight: h } = panel.value
    const below = nextBox.top + nextBox.height + 10
    const top = below + h < innerHeight - 8 ? below : nextBox.top - h - 10 > 8 ? nextBox.top - h - 10 : innerHeight - h - 8
    const pos = { left: Math.round(Math.max(8, Math.min(nextBox.left, innerWidth - w - 8))), top: Math.round(top) }
    if (!same(pos, panelPos.value))
      panelPos.value = pos
    placePicker(nextBox, pos.top, h)
  }
}

/** 색 고르는 창을 패널 위나 아래에 둔다. 색이 바뀌는 글자를 되도록 가리지 않는다. */
function placePicker(target: Box, panelTop: number, panelHeight: number) {
  const el = picker.value?.$el as HTMLElement | undefined
  if (!el || !pickerButton.value)
    return
  const { offsetWidth: w, offsetHeight: h } = el
  const button = pickerButton.value.getBoundingClientRect()
  const above = panelTop - h - 8
  const below = panelTop + panelHeight + 8
  const order = panelTop < target.top
    ? [above, target.top + target.height + 8, below]
    : [below, target.top - h - 8, above]
  const fits = (top: number) => top >= 8 && top + h <= innerHeight - 8
  const top = order.find(fits) ?? Math.max(8, Math.min(below, innerHeight - h - 8))
  const left = Math.max(8, Math.min(button.left + button.width / 2 - w / 2, innerWidth - w - 8))
  const pos = { left: Math.round(left), top: Math.round(top) }
  if (!same(pos, pickerPos.value))
    pickerPos.value = pos
}

const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` })

// ── 스타일 저장 ────────────────────────────────────────
/** 화면을 저장 전으로 되돌리는 함수를 만든다. 다시 그려진 뒤라면 되돌릴 것이 없다. */
function snapshot(el: SlideElement) {
  const before = el.getAttribute('style')
  return () => {
    if (before === null)
      el.removeAttribute('style')
    else
      el.setAttribute('style', before)
  }
}

function save(index: number, patch: StylePatch, revert: () => void) {
  enqueue(no.value, index, { style: patch }, revert)
}

function setStyle(patch: StylePatch) {
  const el = current()
  if (!el)
    return
  flushEdits()
  const revert = snapshot(el)
  save(selected.value!, applyStyle(el, patch), revert)
}

function reset() {
  const el = current()
  // 이미지와 컴포넌트의 width는 편집기가 쓴 값이 아니다
  if (el)
    setStyle(isMedia(el) ? RESET : { ...RESET, width: null })
}

// ── 색 고르기: 고르는 동안은 화면에만 보이고, 손을 떼면 저장한다 ──
let tint: { index: number, no: number, from: string, color: string, patch: StylePatch, revert: () => void } | null = null

function previewColor(color: string) {
  const el = current()
  if (!el)
    return
  if (!tint) {
    flushNudge()
    tint = { index: selected.value!, no: no.value, from: info.value.color, color, patch: {}, revert: snapshot(el) }
  }
  tint.color = color
  tint.patch = applyStyle(el, { color })
}

function commitColor() {
  if (!tint)
    return
  const t = tint
  tint = null
  if (t.color === t.from)
    t.revert()
  else
    enqueue(t.no, t.index, { style: t.patch }, t.revert)
}

function closePicker() {
  commitColor()
  picking.value = false
}

/** 아직 저장하지 않은 방향키 이동과 색을 저장한다 */
function flushEdits() {
  flushNudge()
  commitColor()
}

const position = (el: SlideElement, [x, y]: number[]) => orRemove(el, 'translate', `${x}px ${y}px`, !x && !y)

// ── 끌기: 이동과 크기 ───────────────────────────────────
interface Drag {
  index: number
  x: number
  y: number
  moved: boolean
  revert: () => void
  /** 지금 화면에 있는 요소에 적용하고 저장할 값을 돌려준다 */
  update: (el: SlideElement, dx: number, dy: number) => StylePatch
  patch: StylePatch | null
  /** 움직이지 않고 놓았을 때 */
  click?: () => void
}
let drag: Drag | null = null
const dragging = ref(false)

function beginDrag(e: PointerEvent, el: SlideElement, update: Drag['update'], click?: () => void) {
  flushEdits()
  drag = { index: indexOf(el), x: e.clientX, y: e.clientY, moved: false, revert: snapshot(el), update, patch: null, click }
}

function onMove(e: PointerEvent) {
  if (!drag) {
    const found = inSlide(e.target) && !textSession.value ? hitAt(e.clientX, e.clientY) : null
    hovered.value = found?.kind === 'element' ? found.el : null
    return
  }
  e.preventDefault()
  e.stopImmediatePropagation()
  const dx = e.clientX - drag.x
  const dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 4)
    return
  if (!drag.moved) {
    drag.moved = dragging.value = true
    hovered.value = null
    selected.value = drag.index
  }
  const el = findEl(no.value, drag.index)
  if (el)
    drag.patch = drag.update(el, dx, dy)
}

function endDrag(cancelled = false) {
  const d = drag
  drag = null
  dragging.value = false
  if (!d)
    return
  if (cancelled)
    d.revert()
  else if (d.patch)
    save(d.index, d.patch, d.revert)
  else
    d.click?.()
}

function beginMove(e: PointerEvent, from: SlideElement, click?: () => void) {
  const el = moveTarget(from)
  if (!el)
    return click?.()
  const [x, y] = getTranslate(el)
  const scale = localScale(el)
  beginDrag(e, el, (at, dx, dy) =>
    applyStyle(at, { translate: position(at, [Math.round(x + dx / scale), Math.round(y + dy / scale)]) }), click)
}

function beginScale(e: PointerEvent, corner: Corner) {
  const el = current()
  if (!el)
    return
  const start = toBox(el)
  const [x, y] = getTranslate(el)
  const before = getScale(el)
  const unit = localScale(el)
  const right = corner.endsWith('e')
  const bottom = corner.startsWith('s')
  // 잡은 모서리의 반대쪽은 제자리에 있어야 한다
  const anchor = (b: Box) => [right ? b.left : b.left + b.width, bottom ? b.top : b.top + b.height]
  const [ax, ay] = anchor(start)
  const w = right ? start.width : -start.width
  const h = bottom ? start.height : -start.height
  beginDrag(e, el, (at, dx, dy) => {
    const ratio = ((w + dx) * w + (h + dy) * h) / (w * w + h * h)
    const value = Math.max(0.05, Math.round(before * ratio * 1000) / 1000)
    const patch = applyStyle(at, { scale: orRemove(at, 'scale', `${value}`, value === 1), translate: position(at, [x, y]) })
    const [bx, by] = anchor(toBox(at))
    return { ...patch, ...applyStyle(at, { translate: position(at, [Math.round(x + (ax - bx) / unit), Math.round(y + (ay - by) / unit)]) }) }
  })
}

function beginWidth(e: PointerEvent) {
  const el = current()
  if (!el)
    return
  const width = Number.parseFloat(getComputedStyle(el).width)
  const unit = localScale(el) * getScale(el)
  beginDrag(e, el, (at, dx) => applyStyle(at, { width: `${Math.max(20, Math.round(width + dx / unit))}px` }))
}

// ── 방향키 이동: 연달아 누르면 한 번에 저장한다 ──────────
let nudge: { index: number, no: number, patch: StylePatch, revert: () => void, timer: ReturnType<typeof setTimeout> } | null = null

function flushNudge() {
  if (!nudge)
    return
  clearTimeout(nudge.timer)
  const n = nudge
  nudge = null
  enqueue(n.no, n.index, { style: n.patch }, n.revert)
}

function nudgeBy(dx: number, dy: number) {
  const el = current() && moveTarget(current()!)
  if (!el)
    return
  const index = indexOf(el)
  if (nudge && nudge.index !== index)
    flushNudge()
  const revert = nudge?.revert ?? snapshot(el)
  if (nudge)
    clearTimeout(nudge.timer)
  const [x, y] = getTranslate(el)
  const patch = applyStyle(el, { translate: position(el, [Math.round(x + dx), Math.round(y + dy)]) })
  selected.value = index
  nudge = { index, no: no.value, patch, revert, timer: setTimeout(flushNudge, 400) }
}

// ── 슬라이드 위의 입력 가로채기 ─────────────────────────
const inSlide = (t: EventTarget | null) => t instanceof Element && !!t.closest('#slide-content')
const inStage = (t: EventTarget | null) => t instanceof Element && (inSlide(t) || t.id === 'slide-container')
const inText = (t: EventTarget | null) => t instanceof Node && !!textSession.value?.input.contains(t)

function block(e: Event) {
  if (inStage(e.target) && !inText(e.target)) {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
}

function notifyCode() {
  const source = nav.currentSlideRoute.value.meta.slide?.content ?? ''
  notify(!domHash(no.value) && /v-?drag/i.test(source)
    ? '이 슬라이드는 v-drag를 써서 편집할 수 없습니다.'
    : '이 부분은 코드에서 고쳐 주세요.')
}

function onDown(e: PointerEvent) {
  if (picking.value && !(e.target instanceof Element && e.target.closest('.ve-panel')))
    closePicker()
  if (inText(e.target))
    return
  if (textSession.value)
    commitText()
  if (!inStage(e.target))
    return
  block(e)
  if (e.button !== 0)
    return
  const target = e.target as Element
  const found = inSlide(target) ? hitAt(e.clientX, e.clientY) : { kind: 'blank' as const }
  const chosen = current()
  const pick = () => {
    if (found.kind === 'element') {
      selected.value = indexOf(found.el)
    }
    else {
      selected.value = null
      if (found.kind === 'code')
        notifyCode()
    }
  }
  // '상위 요소'로 고른 상자는 안쪽을 잡아도 상자째 움직인다
  if (chosen?.contains(target))
    beginMove(e, chosen, pick)
  else if (found.kind === 'element')
    beginMove(e, found.el, pick), pick()
  else
    pick()
}

function onDouble(e: MouseEvent) {
  if (!inStage(e.target) || inText(e.target))
    return
  block(e)
  const found = inSlide(e.target) ? hitAt(e.clientX, e.clientY) : null
  if (found?.kind === 'element' && !isMedia(found.el)) {
    flushEdits()
    selected.value = indexOf(found.el)
    startText(no.value, found.el, e.clientX, e.clientY)
  }
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function onKey(e: KeyboardEvent) {
  if (textSession.value)
    return onTextKey(e)
  const take = () => {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  if (picking.value && e.key === 'Escape') {
    take()
    // 고르던 중이면 그 색은 버린다
    tint?.revert()
    tint = null
    picking.value = false
    pickerButton.value?.focus()
    return
  }
  const target = e.target as HTMLElement
  if (target.matches('input:not([type="range"]), textarea, select') || target.isContentEditable)
    return
  const key = e.key.toLowerCase()
  if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
    take()
    flushEdits()
    key === 'y' || e.shiftKey ? redo() : undo()
  }
  else if (drag && e.key === 'Escape') {
    take()
    endDrag(true)
  }
  else if (selected.value !== null && e.key === 'Escape') {
    take()
    selected.value = null
  }
  else if (selected.value !== null && ARROWS[e.key] && !target.closest('.ve-picker') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    take()
    const [dx, dy] = ARROWS[e.key]
    const step = e.shiftKey ? 10 : 1
    nudgeBy(dx * step, dy * step)
  }
}

function selectParent() {
  const el = current() && parentOf(current()!)
  if (el)
    selected.value = indexOf(el)
}

function step(run: () => void) {
  if (textSession.value)
    commitText()
  flushEdits()
  run()
}

function onSize(e: Event) {
  const size = Math.round(Number((e.target as HTMLInputElement).value))
  if (size >= 1 && size <= 500 && size !== info.value.size)
    setStyle({ 'font-size': `${size}px` })
  else
    (e.target as HTMLInputElement).value = `${info.value.size}`
}

// ── 시작과 끝 ──────────────────────────────────────────
const LISTENERS: [string, (e: any) => void][] = [
  ['pointerdown', onDown],
  ['pointermove', onMove],
  ['pointerup', () => endDrag()],
  ['pointercancel', () => endDrag(true)],
  ['dblclick', onDouble],
  ['keydown', onKey],
  ...['mousedown', 'mouseup', 'click', 'auxclick', 'touchstart', 'touchend'].map(n => [n, block] as [string, (e: any) => void]),
]

function finish() {
  endDrag(true)
  commitText()
  flushNudge()
  closePicker()
  selected.value = null
}

const locked = computed(() => selected.value !== null || !!textSession.value)
let unlock: (() => void) | undefined
watch(locked, (on) => {
  unlock?.()
  unlock = on ? lockShortcuts() : undefined
}, { immediate: true })

watch(selected, closePicker)

// 슬라이드가 바뀌기 전에 고치던 내용을 저장한다
watch(no, finish, { flush: 'sync' })

onMounted(() => {
  document.documentElement.classList.add('ve-on')
  LISTENERS.forEach(([n, f]) => addEventListener(n, f, { capture: true, passive: false }))
  colors.value = deckColors()
  track()
})

onUnmounted(() => {
  finish()
  cancelText()
  cancelAnimationFrame(frame)
  LISTENERS.forEach(([n, f]) => removeEventListener(n, f, { capture: true }))
  document.documentElement.classList.remove('ve-on')
  unlock?.()
  unlock = undefined
})
</script>

<template>
  <Teleport to="body">
    <div class="ve">
      <div v-if="hoverBox && !dragging && !textSession" class="ve-hover" :style="px(hoverBox)" />

      <div v-if="box" class="ve-box" :class="{ text: textSession }" :style="px(box)">
        <template v-if="!textSession">
          <template v-if="info.media">
            <i v-for="c in CORNERS" :key="c" class="ve-handle" :class="c" :data-corner="c" @pointerdown.prevent="beginScale($event, c)" />
          </template>
          <i v-else-if="info.width" class="ve-handle e" data-width @pointerdown.prevent="beginWidth" />
        </template>
      </div>

      <div class="ve-bar ve-top" role="toolbar" aria-label="편집">
        <button type="button" title="실행 취소 (Ctrl+Z)" :disabled="!canUndo" @click="step(undo)">
          <svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
        </button>
        <button type="button" title="다시 실행 (Ctrl+Shift+Z)" :disabled="!canRedo" @click="step(redo)">
          <svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg>
        </button>
        <ModeSwitch />
      </div>

      <div
        v-if="box && !dragging && !textSession" ref="panel" class="ve-bar ve-panel" role="toolbar" aria-label="선택한 요소"
        :style="{ left: `${panelPos.left}px`, top: `${panelPos.top}px` }"
      >
        <span class="ve-label">{{ info.label }}</span>
        <template v-if="!info.media">
          <label title="글자 크기">
            크기 <input type="number" min="1" max="500" :value="info.size" @change="onSize" @keydown.enter="($event.target as HTMLElement).blur()"> px
          </label>
          <i class="ve-sep" />
          <button
            v-for="c in colors" :key="c" type="button" class="ve-swatch" :class="{ on: c === info.color }"
            :style="{ background: c }" :title="`글자색 ${c}`" :aria-label="`글자색 ${c}`" @click="setStyle({ color: c })"
          />
          <button
            ref="pickerButton" type="button" class="ve-swatch ve-custom" :class="{ on: !colors.includes(info.color) }"
            :style="{ '--color': info.color }" title="다른 색 고르기" aria-label="다른 색 고르기"
            aria-haspopup="dialog" :aria-expanded="picking" @click="picking ? closePicker() : picking = true"
          />
          <i class="ve-sep" />
          <button type="button" class="ve-bold" :class="{ on: info.bold }" title="굵게" :aria-pressed="info.bold" @click="setStyle({ 'font-weight': info.bold ? '400' : '700' })">
            B
          </button>
          <i class="ve-sep" />
        </template>
        <button type="button" :disabled="!info.parent" title="이 요소를 감싸는 요소 선택" @click="selectParent">
          상위 요소
        </button>
        <button type="button" title="위치와 스타일 수정을 지우고 원래 배치로 되돌리기" @click="reset">
          원래대로
        </button>
        <ColorPicker
          v-if="picking && !info.media" ref="picker" :color="info.color"
          :style="{ left: `${pickerPos.left}px`, top: `${pickerPos.top}px` }" @preview="previewColor" @commit="commitColor"
        />
      </div>
    </div>
  </Teleport>
</template>

<style>
.ve-on #slide-content iframe {
  pointer-events: none !important;
}
.ve-probe #slide-content [data-ve]:not(.slidev-vclick-hidden, .slidev-vclick-hidden *) {
  pointer-events: auto !important;
}
.ve-on ve-text {
  outline: none;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
}
.ve-on ve-text:empty::before {
  content: '\200B';
}
</style>

<style scoped src="./bar.css"></style>

<style scoped>
.ve-hover,
.ve-box {
  position: fixed;
  box-sizing: border-box;
}
.ve-hover {
  outline: 1px dashed color-mix(in srgb, var(--ve-accent) 70%, transparent);
}
.ve-box {
  outline: 2px solid var(--ve-accent);
}
.ve-box.text {
  outline-offset: 3px;
}
.ve-handle {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px;
  border: 2px solid var(--ve-accent);
  border-radius: 50%;
  background: #fff;
  pointer-events: auto;
  touch-action: none;
}
.nw { left: 0; top: 0; cursor: nwse-resize; }
.ne { left: 100%; top: 0; cursor: nesw-resize; }
.sw { left: 0; top: 100%; cursor: nesw-resize; }
.se { left: 100%; top: 100%; cursor: nwse-resize; }
.e { left: 100%; top: 50%; cursor: ew-resize; }
.ve-top { top: 12px; right: 12px; }
.ve-bar button:disabled { opacity: 0.35; cursor: default; background: transparent; }
.ve-bar button.ve-bold.on { background: var(--ve-accent); color: #001d3a; }
.ve-bar svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ve-sep {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: #444;
}
.ve-bar button.ve-swatch {
  flex: none;
  min-width: 0;
  width: 20px;
  height: 20px;
  margin: 0 1px;
  padding: 0;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.25);
}
.ve-bar button.ve-swatch.on { outline: 2px solid var(--ve-accent); outline-offset: 2px; }
.ve-bar button.ve-swatch:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
/* 가운데는 지금 색, 둘레는 직접 고를 수 있다는 표시 */
.ve-bar button.ve-custom {
  background:
    radial-gradient(circle closest-side, var(--color) 54%, #1c1c1e 60% 70%, transparent 76%),
    conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  box-shadow: none;
}
.ve-bold { font-weight: 700 !important; }
.ve-label {
  max-width: 160px;
  overflow: hidden;
  color: #aaa;
  text-overflow: ellipsis;
}
.ve-bar input[type='number'] {
  width: 52px;
  height: 26px;
  padding: 0 4px;
  border: 1px solid #555;
  border-radius: 5px;
  background: #111;
  color: inherit;
  color-scheme: dark;
  font: inherit;
}
</style>
