<script setup>
import { ROLE_SETS } from '~/utils/avalon.js'
const route = useRoute()
const playerCount = computed(() => Number(route.params.players))
const validCount = computed(() => Boolean(ROLE_SETS[playerCount.value]))
if (!validCount.value) throw createError({ statusCode: 404, statusMessage: '找不到這個玩家人數' })
</script>

<template><RoleDealer :key="playerCount" :player-count="playerCount" /></template>
