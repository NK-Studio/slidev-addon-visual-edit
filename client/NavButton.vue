<script setup lang="ts">
import ModeSwitch from './ModeSwitch.vue'
import { isLocal } from './store.ts'

const local = isLocal()
</script>

<template>
  <ModeSwitch v-if="local" class="ve-nav-mode" />
</template>

<style scoped>
.ve-nav-mode { margin: 0 6px; }
</style>
