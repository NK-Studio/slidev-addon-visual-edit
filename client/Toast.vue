<!-- 편집 알림. 편집을 끝낸 뒤 저장에 실패해도 보이도록 편집기와 따로 둔다. -->
<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { toast } from './store.ts'

let timer: ReturnType<typeof setTimeout> | undefined
watch(toast, (t) => {
  clearTimeout(timer)
  if (t && t.copy === undefined)
    timer = setTimeout(() => toast.value = null, 5000)
}, { immediate: true })
onUnmounted(() => clearTimeout(timer))

async function copyText() {
  await navigator.clipboard.writeText(toast.value!.copy!)
  toast.value = { text: '복사했습니다.' }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="toast" class="ve">
      <div class="ve-bar ve-toast" role="status">
        <span>{{ toast.text }}</span>
        <button v-if="toast.copy !== undefined" type="button" :title="toast.copy" @click="copyText">
          입력한 글자 복사
        </button>
        <button type="button" aria-label="닫기" @click="toast = null">
          ×
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="./bar.css"></style>

<style scoped>
.ve-toast {
  left: 50%;
  bottom: 56px;
  max-width: calc(100vw - 32px);
  transform: translateX(-50%);
  white-space: normal;
}
</style>
