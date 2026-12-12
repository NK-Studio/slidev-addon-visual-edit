<!-- Slidev 조작 막대의 보기·편집 전환 버튼 -->
<script setup lang="ts">
import { useNav } from '@slidev/client'
import { defineAsyncComponent } from 'vue'

const Button = __DEV__ ? defineAsyncComponent(() => import('./client/NavButton.vue')) : null
const { isPresenter, isPrintMode, isEmbedded } = useNav()
</script>

<template>
  <component :is="Button" v-if="Button && !isPresenter && !isPrintMode && !isEmbedded" />
</template>
