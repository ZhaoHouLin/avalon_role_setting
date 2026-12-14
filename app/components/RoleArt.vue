<script setup>
const props = defineProps({ roleId: { type: String, required: true }, alt: { type: String, required: true } })
const { app } = useRuntimeConfig()
const artUrl = computed(() => `${app.baseURL}roles/${props.roleId}.svg`)
</script>

<template>
  <img class="role-art" :src="artUrl" :alt="alt" width="240" height="260" loading="eager" decoding="async">
</template>
