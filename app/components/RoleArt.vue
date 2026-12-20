<script setup>
const props = defineProps({ roleId: { type: String, required: true }, alt: { type: String, required: true } })
const { app } = useRuntimeConfig()
// These roles show a placeholder until a picture is dropped in as public/roles/<id>.png;
// the PNG is tried first and the placeholder SVG is the fallback, so no code changes are needed.
const PICTURE_FIRST = ['lancelot-good', 'lancelot-evil', 'minion']
const missing = ref(false)
watch(() => props.roleId, () => { missing.value = false })
const artUrl = computed(() => `${app.baseURL}roles/${props.roleId}.${PICTURE_FIRST.includes(props.roleId) && !missing.value ? 'png' : 'svg'}`)
function fallBack() {
  if (PICTURE_FIRST.includes(props.roleId)) missing.value = true
}
</script>

<template>
  <img class="role-art" :src="artUrl" :alt="alt" width="240" height="260" loading="eager" decoding="async" @error="fallBack">
</template>
