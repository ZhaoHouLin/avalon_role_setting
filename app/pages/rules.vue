<script setup>
// Public rules only: nothing here knows of any room, seat or role that anybody holds.
import { RULES, SIDE_WORDS } from '~/utils/rules-text.js'

useHead({ title: '阿瓦隆｜規則說明' })
</script>

<template>
  <section class="rules-wrap">
    <div class="rules-scroll">
      <div class="rules-heading">
        <NuxtLink class="back-link" to="/"><LineIcon name="arrow-left" /> 回首頁</NuxtLink>
        <h1 class="rules-title">規則說明</h1>
      </div>

      <section class="play-panel rules-section" aria-labelledby="rules-flow">
        <h2 id="rules-flow" class="play-title">遊戲流程</h2>
        <ol class="rules-flow">
          <li v-for="(step, index) in RULES.flow" :key="step.title">
            <span class="rules-step-no">{{ index + 1 }}</span>
            <div>
              <h3>{{ step.title }}</h3>
              <p v-for="line in step.lines" :key="line">{{ line }}</p>
            </div>
          </li>
        </ol>
      </section>

      <section class="play-panel rules-section" aria-labelledby="rules-counts">
        <h2 id="rules-counts" class="play-title">人數和任務人數</h2>
        <div class="rules-table-box">
          <table class="rules-table">
            <thead>
              <tr><th scope="col">人數</th><th scope="col">正義／邪惡</th><th v-for="n in 5" :key="n" scope="col">第 {{ n }} 次</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in RULES.counts" :key="row.players">
                <th scope="row">{{ row.players }} 人</th>
                <td>{{ row.good }}／{{ row.evil }}</td>
                <td v-for="(size, index) in row.sizes" :key="index" :class="{ two: row.twoFails[index] }">{{ size }}<span v-if="row.twoFails[index]" class="rules-star">＊</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="play-meta">＊ 7 人以上的第 4 次任務，要兩張失敗才算失敗</p>
      </section>

      <section class="play-panel rules-section" aria-labelledby="rules-roles">
        <h2 id="rules-roles" class="play-title">角色</h2>
        <p class="play-meta">梅林、刺客一定有；其他位置自動補「亞瑟的忠臣」和「莫德雷德的爪牙」</p>
        <ul class="rules-roles">
          <li v-for="role in RULES.roles" :key="role.id" :class="role.allegiance">
            <ClientOnly>
              <RoleArt :role-id="role.id" :seat="1" alt="" class="rules-art" />
              <template #fallback><span class="rules-art" aria-hidden="true"></span></template>
            </ClientOnly>
            <div>
              <h3>{{ role.name }} <span class="rules-side" :class="role.allegiance">{{ SIDE_WORDS[role.allegiance] }}</span></h3>
              <template v-if="role.variants">
                <div v-for="v in role.variants" :key="v.id" class="rules-variant">
                  <p class="rules-variant-name">{{ v.name }}</p>
                  <p>{{ v.description }}</p>
                  <p class="rules-sees"><b>開局看得到</b>{{ v.seesText }}</p>
                </div>
              </template>
              <template v-else>
                <p>{{ role.description }}</p>
                <p class="rules-sees"><b>開局看得到</b>{{ role.seesText }}</p>
              </template>
            </div>
          </li>
        </ul>
      </section>

      <section class="play-panel rules-section" aria-labelledby="rules-lady">
        <h2 id="rules-lady" class="play-title">湖中女神</h2>
        <dl class="rules-list">
          <div v-for="item in RULES.lady" :key="item.title" :class="{ unsure: item.status.startsWith('未確認') }">
            <dt>{{ item.title }}</dt>
            <dd>{{ item.text }}<small>{{ item.status }}</small></dd>
          </div>
        </dl>
      </section>

      <section class="play-panel rules-section" aria-labelledby="rules-lancelot">
        <h2 id="rules-lancelot" class="play-title">藍斯洛特</h2>
        <p class="rules-unsure">{{ RULES.lancelot.status }}</p>
        <ul class="rules-points">
          <li v-for="line in RULES.lancelot.common" :key="line">{{ line }}</li>
        </ul>
        <dl class="rules-list">
          <div v-for="v in RULES.lancelot.variants" :key="v.id">
            <dt>{{ v.name }}</dt>
            <dd>{{ v.note }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </section>
</template>
