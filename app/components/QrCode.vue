<script setup>
import { renderSVG } from 'uqr'

const props = defineProps({ text: { type: String, required: true }, label: { type: String, default: 'QR code' } })
// The markup comes from the local encoder and holds only paths, never the text itself.
const svg = computed(() => renderSVG(props.text, { border: 2, ecc: 'M' }))
</script>

<template>
  <div class="qr-code" role="img" :aria-label="label" v-html="svg"></div>
</template>
