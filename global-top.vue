<!-- 편집 모드에서만 편집기를 불러온다. 빌드 결과에는 들어가지 않는다. -->
<script setup lang="ts">
import { useNav } from '@slidev/client'
import { defineAsyncComponent } from 'vue'

const Editor = __DEV__ ? defineAsyncComponent(() => import('./client/Gate.vue')) : null
const { isPresenter, isPrintMode, isEmbedded } = useNav()
</script>

<template>
  <component :is="Editor" v-if="Editor && !isPresenter && !isPrintMode && !isEmbedded" />
</template>
