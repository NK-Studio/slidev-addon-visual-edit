<!--
  글자색을 직접 고르는 창. 브라우저 기본 선택 창은 모양을 바꿀 수 없어 따로 만든다.
  고르는 동안 preview를, 손을 떼면 commit을 보낸다.
-->
<script setup lang="ts">
import type { Hsv } from '../core/color.ts'
import { computed, ref, watch } from 'vue'
import { hexToHsv, hsvToHex, parseHex } from '../core/color.ts'

const props = defineProps<{ color: string }>()
const emit = defineEmits<{ preview: [hex: string], commit: [] }>()

const hsv = ref<Hsv>(hexToHsv(props.color))
const hex = computed(() => hsvToHex(hsv.value))
/** 고르는 중이라 아직 commit을 보내지 않았는지 */
let busy = false

watch(() => props.color, (color) => {
  if (busy || color === hex.value)
    return
  const next = hexToHsv(color)
  // 무채색에는 색상이, 검정에는 채도가 없으므로 고르던 자리를 지킨다
  if (!next.v)
    next.s = hsv.value.s
  if (!next.s || !next.v)
    next.h = hsv.value.h
  hsv.value = next
})

function preview(next: Partial<Hsv>) {
  hsv.value = { ...hsv.value, ...next }
  busy = true
  emit('preview', hex.value)
}

function commit() {
  if (!busy)
    return
  busy = false
  emit('commit')
}

function choose(color: string) {
  preview(hexToHsv(color))
  commit()
}

// ── 채도와 명도 ────────────────────────────────────────
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const picking = ref(false)

function pickAt(e: PointerEvent) {
  const { left, top, width, height } = (e.currentTarget as HTMLElement).getBoundingClientRect()
  preview({ s: clamp((e.clientX - left) / width), v: clamp(1 - (e.clientY - top) / height) })
}

function onAreaDown(e: PointerEvent) {
  if (e.button !== 0)
    return
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  picking.value = true
  pickAt(e)
}

function onAreaUp() {
  picking.value = false
  commit()
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

function onAreaKey(e: KeyboardEvent) {
  const arrow = ARROWS[e.key]
  if (!arrow || e.ctrlKey || e.metaKey || e.altKey)
    return
  e.preventDefault()
  const step = e.shiftKey ? 0.1 : 0.01
  preview({ s: clamp(hsv.value.s + arrow[0] * step), v: clamp(hsv.value.v + arrow[1] * step) })
}

// ── 색상 ──────────────────────────────────────────────
// 키를 누르고 있으면 change가 계속 오므로 키를 뗄 때 한 번만 확정한다
let keyDown = false

function onHueKeyup() {
  keyDown = false
  commit()
}

// ── 코드 입력과 스포이트 ───────────────────────────────
function onHex(e: Event) {
  const input = e.target as HTMLInputElement
  const color = parseHex(input.value)
  if (color && color !== hex.value)
    choose(color)
  input.value = hex.value
}

const EyeDropper = (window as any).EyeDropper as (new () => { open: () => Promise<{ sRGBHex: string }> }) | undefined

async function dropper() {
  let color: string | null
  try {
    color = parseHex((await new EyeDropper!().open()).sRGBHex)
  }
  catch {
    return // Esc로 취소했다
  }
  if (color)
    choose(color)
}
</script>

<template>
  <div class="ve-picker" role="dialog" aria-label="다른 색 고르기">
    <div
      class="ve-area" :class="{ picking }" tabindex="0" role="slider" aria-label="채도와 명도"
      :aria-valuenow="Math.round(hsv.s * 100)" :aria-valuetext="`채도 ${Math.round(hsv.s * 100)}%, 명도 ${Math.round(hsv.v * 100)}%`"
      :style="{ '--hue': `hsl(${hsv.h} 100% 50%)` }"
      @pointerdown="onAreaDown" @pointermove="picking && pickAt($event)" @pointerup="onAreaUp" @lostpointercapture="onAreaUp"
      @keydown="onAreaKey" @keyup="commit" @blur="commit"
    >
      <i class="ve-thumb" :style="{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }" />
    </div>

    <div class="ve-hue" :style="{ '--hue': `hsl(${hsv.h} 100% 50%)` }">
      <input
        type="range" min="0" max="359" aria-label="색상" :value="Math.round(hsv.h)"
        @input="preview({ h: Number(($event.target as HTMLInputElement).value) })" @change="keyDown || commit()"
        @keydown="keyDown = true" @keyup="onHueKeyup" @blur="onHueKeyup"
      >
    </div>

    <div class="ve-row">
      <label class="ve-hex" title="색상 코드">
        <i :style="{ background: hex }" />
        <input
          type="text" maxlength="9" spellcheck="false" autocomplete="off" aria-label="색상 코드" :value="hex"
          @focus="($event.target as HTMLInputElement).select()" @change="onHex" @keydown.enter="($event.target as HTMLElement).blur()"
        >
      </label>
      <button v-if="EyeDropper" type="button" title="화면에서 색 뽑기" aria-label="화면에서 색 뽑기" @click="dropper">
        <svg viewBox="0 0 24 24"><path d="m2 22 1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z" /></svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ve-picker {
  position: fixed;
  display: grid;
  gap: 12px;
  box-sizing: border-box;
  width: 232px;
  padding: 12px;
  border: 1px solid #444;
  border-radius: 10px;
  background: #1c1c1e;
  box-shadow: 0 8px 28px rgb(0 0 0 / 0.6);
  user-select: none;
  -webkit-user-select: none;
}
.ve-area {
  position: relative;
  height: 136px;
  border-radius: 6px;
  background:
    linear-gradient(to top, #000, transparent),
    linear-gradient(to right, #fff, transparent),
    var(--hue);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
  cursor: crosshair;
  touch-action: none;
}
.ve-area:focus { outline: none; }
.ve-thumb {
  position: absolute;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  margin: -8px;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5), 0 1px 4px rgb(0 0 0 / 0.5);
  pointer-events: none;
}
.ve-area:focus-visible .ve-thumb { outline: 2px solid var(--ve-accent); outline-offset: 2px; }
.ve-area.picking { cursor: none; }
.ve-hue {
  height: 12px;
  border-radius: 6px;
  background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
}
/* 손잡이 중심이 막대의 양 끝까지 가도록 손잡이 반지름만큼 넓힌다 */
.ve-hue input {
  display: block;
  width: calc(100% + 16px);
  height: 12px;
  margin: 0 -8px;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  appearance: none;
  cursor: pointer;
}
.ve-hue input::-webkit-slider-runnable-track { height: 12px; background: none; }
.ve-hue input::-webkit-slider-thumb {
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  margin-top: -2px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--hue);
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5), 0 1px 4px rgb(0 0 0 / 0.5);
  appearance: none;
}
.ve-hue input::-moz-range-track { height: 12px; background: none; }
.ve-hue input::-moz-range-thumb {
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: var(--hue);
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5), 0 1px 4px rgb(0 0 0 / 0.5);
}
.ve-hue input:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--ve-accent); outline-offset: 2px; }
.ve-hue input:focus-visible::-moz-range-thumb { outline: 2px solid var(--ve-accent); outline-offset: 2px; }
.ve-row { display: flex; gap: 8px; }
.ve-hex {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  height: 28px;
  padding: 0 8px;
  border: 1px solid #555;
  border-radius: 5px;
  background: #111;
  cursor: text;
}
.ve-hex:focus-within { border-color: var(--ve-accent); box-shadow: 0 0 0 1px var(--ve-accent); }
.ve-hex i {
  flex: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.25);
}
.ve-hex input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  color: inherit;
  font: 12px/1 ui-monospace, Consolas, monospace;
}
.ve-row button {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: #2c2c2e;
  color: inherit;
  cursor: pointer;
}
.ve-row button:hover { background: #38383b; }
.ve-row button:focus-visible { outline: 2px solid var(--ve-accent); }
.ve-row svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
