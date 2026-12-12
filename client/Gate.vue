<script setup lang="ts">
import Editor from './Editor.vue'
import { unstash } from './rescue.ts'
import { editing, notify } from './store.ts'
import Toast from './Toast.vue'

const lost = unstash()
if (lost)
  notify('화면이 새로 고쳐져 저장되지 않았을 수 있는 글자가 있습니다.', lost)
</script>

<template>
  <Editor v-if="editing" />
  <Toast />
</template>
