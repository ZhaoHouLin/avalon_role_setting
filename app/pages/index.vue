<script setup>
const playerCounts = [5, 6, 7, 8, 9, 10]
</script>

<template>
  <section class="landing">
    <div class="hero-copy">
      <p class="eyebrow"><span class="eyebrow-line"></span> THE RESISTANCE · AVALON</p>
      <h1>命運已經<br><span>悄悄洗牌。</span></h1>
      <p class="hero-description">選擇玩家人數，讓每個人依序私下查看自己的角色。<br>不需要主持人，只需要一支手機。</p>
      <div class="trust-note"><span class="lock-icon" aria-hidden="true">◆</span> 角色提示只會在當事人的卡片上揭曉</div>
    </div>
    <div class="setup-panel">
      <div class="panel-heading"><span class="step-number">01</span><div><h2>今夜有幾位玩家？</h2><p>選擇人數，開始分配角色</p></div></div>
      <div class="player-grid">
        <NuxtLink v-for="count in playerCounts" :key="count" class="player-option" :to="`/${count}`" :aria-label="`${count} 位玩家開始遊戲`">
          <span class="player-count">{{ count }}</span><span class="player-label">位玩家</span><span class="option-arrow" aria-hidden="true">↗</span>
        </NuxtLink>
      </div>
      <p class="panel-footnote">5–10 人局 · 角色隨機洗牌</p>
    </div>
    <div class="hero-orbit orbit-one" aria-hidden="true"></div><div class="hero-orbit orbit-two" aria-hidden="true"></div>
  </section>
</template>
