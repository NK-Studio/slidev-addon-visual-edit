<!-- 보기 모드와 편집 모드를 바꾸는 버튼. 조작 막대와 편집 막대가 같이 쓴다. -->
<script setup lang="ts">
import { editing } from './store.ts'

const MODES = [
  { on: false, label: '보기', title: '보기 모드: 발표할 때와 같은 화면' },
  { on: true, label: '편집', title: '편집 모드: 두 번 클릭해 글자를 고치고, 끌어서 옮기기' },
]

function choose(on: boolean, e: MouseEvent) {
  editing.value = on
  // 버튼에 초점이 남으면 Slidev 단축키가 멈춘다. 키보드로 눌렀을 때는(detail 0) 초점을 지킨다.
  if (e.detail)
    (e.currentTarget as HTMLElement).blur()
}
</script>

<template>
  <div class="ve-mode" role="group" aria-label="화면 모드">
    <button
      v-for="m in MODES" :key="m.label" type="button" :class="{ edit: m.on }" :title="m.title"
      :aria-label="`${m.label} 모드`" :aria-pressed="editing === m.on" @click="choose(m.on, $event)"
    >
      {{ m.label }}
    </button>
  </div>
</template>

<style scoped>
.ve-mode {
  display: inline-flex;
  align-self: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: color-mix(in srgb, currentColor 12%, transparent);
  font: 13px/1 system-ui, 'Malgun Gothic', sans-serif;
  white-space: nowrap;
}
.ve-mode button {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.ve-mode button[aria-pressed='false'] { opacity: 0.7; }
.ve-mode button[aria-pressed='false']:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
  opacity: 1;
}
.ve-mode button[aria-pressed='true'] {
  background: color-mix(in srgb, currentColor 26%, transparent);
  font-weight: 700;
}
.ve-mode button.edit[aria-pressed='true'] {
  background: #3b9eff;
  color: #001d3a;
}
.ve-mode button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
  opacity: 1;
}
</style>
