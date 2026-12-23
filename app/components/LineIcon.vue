<script setup>
// Small line drawings in one weight, coloured by the text around them (gold by default in the stylesheet).
// Drawn here, not taken from an icon set.
defineProps({ name: { type: String, required: true } })
const PATHS = {
  'arrow-up-right': 'M7 17 17 7M9 7h8v8',
  'arrow-right': 'M4 12h15M13 6l6 6-6 6',
  'arrow-left': 'M20 12H5M11 6l-6 6 6 6',
  refresh: 'M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4',
  crown: 'M4 18h16M5 15 4 7l5 4 3-6 3 6 5-4-1 8z'
}
</script>

<template>
  <svg class="line-icon" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path :d="PATHS[name]" /></svg>
</template>
