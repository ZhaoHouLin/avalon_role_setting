<script setup>
import { ART_FALLBACK, roleArtFile } from '~/utils/role-art.js'

const props = defineProps({
  roleId: { type: String, required: true },
  alt: { type: String, required: true },
  // The seat the role was dealt to; only the loyal servants' picture depends on it.
  seat: { type: Number, default: 0 }
})
const { app } = useRuntimeConfig()
const missing = ref(false)
watch(() => props.roleId, () => { missing.value = false })
const artUrl = computed(() => `${app.baseURL}roles/${missing.value ? ART_FALLBACK[props.roleId] : roleArtFile(props.roleId, props.seat)}`)
// A portrait not dropped in yet (the minion's) falls back to its placeholder.
function fallBack() { if (ART_FALLBACK[props.roleId]) missing.value = true }
</script>

<template>
  <img class="role-art" :src="artUrl" :alt="alt" width="240" height="260" loading="eager" decoding="async" @error="fallBack">
</template>
