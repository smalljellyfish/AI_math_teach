<script setup lang="ts">
import { computed } from 'vue'
import type { MisconceptionCode } from '@/contracts/api'
import { useInquiryStore } from '@/stores/inquiry'

const store = useInquiryStore()

function masteryLevelLabel(score: number): string {
  if (score >= 85) return '穩定掌握'
  if (score >= 70) return '逐步建立'
  return '持續探索中'
}

const competencyRows = computed(() => {
  const scores = store.reportSummary?.metrics.competencyScores
  if (!scores) return []
  return [
    {
      key: 'spatialVisualization',
      label: '空間視覺與展開轉換',
      value: scores.spatialVisualization,
      levelLabel: masteryLevelLabel(scores.spatialVisualization),
      barClass: 'bg-[#A9C8FF]',
    },
    {
      key: 'strategyComparison',
      label: '展開策略與最佳路徑比較',
      value: scores.strategyComparison,
      levelLabel: masteryLevelLabel(scores.strategyComparison),
      barClass: 'bg-[#D6B8FF]',
    },
    {
      key: 'pythagoreanModeling',
      label: '畢氏定理建模與計算',
      value: scores.pythagoreanModeling,
      levelLabel: masteryLevelLabel(scores.pythagoreanModeling),
      barClass: 'bg-[#C9F2FF]',
    },
    {
      key: 'selfCorrection',
      label: '迷思修正與探究反思',
      value: scores.selfCorrection,
      levelLabel: masteryLevelLabel(scores.selfCorrection),
      barClass: 'bg-[#FFB3DE]',
    },
  ]
})

const misconceptionLabels: Record<MisconceptionCode, string> = {
  NONE_CORRECT: '概念正確',
  EXPLORATION_IN_PROGRESS: '探究進行中',
  CUBOID_SUBOPTIMAL_UNFOLD: '非最短展開策略',
  CUBOID_3D_SPACE_DIAGONAL: '穿透立體內部對角線',
  CUBOID_MANHATTAN_EDGE_WALK: '沿稜邊折線行走',
  CYLINDER_USED_FULL_CIRCUMFERENCE: '圓柱誤用全圓周 2πr',
  CYLINDER_USED_DIAMETER: '圓柱誤用內部直徑 2r',
  CYLINDER_USED_RADIUS: '圓柱誤用半徑 r',
  CYLINDER_MANHATTAN_WALK: '圓柱沿弧加高折線',
  FORGOT_SQUARE_ROOT: '忘記開平方根',
  NET_OVERLAPPING_FACES: '展開圖面片重疊',
  NET_INVALID_STRUCTURE: '展開圖未連通或面數不足',
  ARITHMETIC_OR_ROUNDING_ERROR: '算術或近似值核對',
  OFF_TOPIC_OR_INJECTION: '聚焦幾何主題',
}

async function acceptNextChallenge() {
  const rec = store.reportSummary?.nextChallengeRecommendation
  store.closeReportModal()
  if (rec) {
    await store.requestNewChallenge({
      shape: rec.shape,
      difficulty: rec.difficulty,
      targetMisconception: rec.focusMisconception,
    })
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.isReportOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-[#181524]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="數學素養學習概念卡"
      @click.self="store.closeReportModal()"
    >
      <div
        class="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[2px] border border-[#181524] bg-[#FFFFFF] shadow-[0_12px_32px_rgba(24,21,36,0.18)]"
      >
        <!-- Modal Header -->
        <div class="flex shrink-0 items-center justify-between border-b border-[#181524] px-6 py-4">
          <div>
            <span
              class="inline-block rounded-[2px] border border-[#181524] bg-[#C9F2FF] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
            >
              STAGE 5 · 反思與概念統整
            </span>
            <h2 class="mt-1.5 text-base font-bold text-[#181524]">個人化立體展開學習概念卡</h2>
          </div>
          <button
            type="button"
            class="min-h-[38px] min-w-[38px] rounded-[2px] border border-[#D4D4D8] bg-[#FAFAFA] text-sm font-bold text-[#181524] hover:border-[#181524] cursor-pointer"
            aria-label="關閉概念卡"
            @click="store.closeReportModal()"
          >
            ✕
          </button>
        </div>

        <!-- Modal Body -->
        <div class="panel-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
          <div v-if="store.isLoadingReport" class="space-y-3 py-10 text-center text-sm text-[#52525B]">
            <div class="mx-auto flex items-center justify-center gap-1.5">
              <span class="h-3 w-3 animate-pulse rounded-[2px] border border-[#181524] bg-[#A9C8FF]" />
              <span class="h-3 w-3 animate-pulse rounded-[2px] border border-[#181524] bg-[#D6B8FF]" />
              <span class="h-3 w-3 animate-pulse rounded-[2px] border border-[#181524] bg-[#FFB3DE]" />
            </div>
            <p class="font-medium">正在彙整你的空間探究歷程與四大數學素養分析...</p>
          </div>

          <template v-else-if="store.reportSummary">
            <!-- Core Conceptual Takeaway Card (#C9F2FF Solid Cyan) -->
            <div class="rounded-[2px] border border-[#181524] bg-[#C9F2FF] p-5">
              <div class="text-sm font-bold text-[#181524]">{{ store.reportSummary.headline }}</div>
              <p class="mt-2 text-xs leading-relaxed text-[#181524]">
                {{ store.reportSummary.conceptualTakeaway }}
              </p>
            </div>

            <!-- 4 Competency Dimensions -->
            <div class="space-y-3 rounded-[2px] border border-[#D4D4D8] bg-[#FAFAFA] p-4">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-bold text-[#181524]">四大空間素養表現</h3>
                <span class="font-mono text-[11px] font-bold text-[#71717A]">
                  探究互動紀錄：{{ store.reportSummary.metrics.totalAttempts }} 次
                </span>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  v-for="item in competencyRows"
                  :key="item.key"
                  class="rounded-[2px] border border-[#D4D4D8] bg-[#FFFFFF] p-3"
                >
                  <div class="flex items-center justify-between gap-2 text-xs font-bold text-[#181524]">
                    <span>{{ item.label }}</span>
                    <span
                      class="shrink-0 rounded-[2px] border border-[#181524] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-bold text-[#181524]"
                    >
                      {{ item.levelLabel }}
                    </span>
                  </div>
                  <div class="mt-2 h-2.5 w-full overflow-hidden rounded-[2px] border border-[#181524] bg-[#FAFAFA]">
                    <div
                      class="h-full transition-all duration-500"
                      :class="item.barClass"
                      :style="{ width: `${Math.min(100, Math.max(0, item.value))}%` }"
                    />
                  </div>
                </div>
              </div>
            </div>

            <!-- Misconception Breakdown -->
            <div
              v-if="store.reportSummary.metrics.misconceptionBreakdown.length > 0"
              class="rounded-[2px] border border-[#D4D4D8] bg-[#FFFFFF] p-4"
            >
              <h3 class="text-xs font-bold text-[#181524]">關鍵概念探索與突破歷程</h3>
              <div class="mt-2.5 flex flex-wrap gap-2">
                <span
                  v-for="m in store.reportSummary.metrics.misconceptionBreakdown"
                  :key="m.code"
                  class="inline-flex items-center gap-1 rounded-[2px] border border-[#181524] px-2.5 py-1 text-[11px] font-bold text-[#181524]"
                  :class="m.overcome ? 'bg-[#C9F2FF]' : 'bg-[#FFD6EC]'"
                >
                  <span>{{ misconceptionLabels[m.code] ?? m.code }}</span>
                  <span>({{ m.count }})</span>
                  <span v-if="m.overcome">· 已突破</span>
                </span>
              </div>
            </div>

            <!-- Strengths & Growth Areas -->
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="rounded-[2px] border border-[#D4D4D8] bg-[#FAFAFA] p-4">
                <h3 class="text-xs font-bold text-[#181524]">你的探究亮點</h3>
                <ul class="mt-2 space-y-1.5 text-xs leading-relaxed text-[#52525B]">
                  <li v-for="(s, idx) in store.reportSummary.strengths" :key="idx">• {{ s }}</li>
                </ul>
              </div>
              <div class="rounded-[2px] border border-[#D4D4D8] bg-[#FAFAFA] p-4">
                <h3 class="text-xs font-bold text-[#181524]">延伸探索建議</h3>
                <ul class="mt-2 space-y-1.5 text-xs leading-relaxed text-[#52525B]">
                  <li v-for="(g, idx) in store.reportSummary.growthAreas" :key="idx">• {{ g }}</li>
                </ul>
              </div>
            </div>

            <!-- Next Challenge Recommendation -->
            <div class="rounded-[2px] border border-[#181524] bg-[#FFD6EC] p-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <h3 class="text-xs font-bold text-[#181524]">下一步推薦情境探究</h3>
                  <p class="mt-1 text-xs leading-relaxed text-[#181524]">
                    {{ store.reportSummary.nextChallengeRecommendation.reason }}
                  </p>
                </div>
                <button
                  type="button"
                  class="min-h-[38px] shrink-0 rounded-[2px] border border-[#181524] bg-[#181524] px-4 text-xs font-bold text-[#FFFFFF] transition-opacity hover:opacity-90 cursor-pointer"
                  @click="acceptNextChallenge()"
                >
                  開始推薦挑戰
                </button>
              </div>
            </div>

            <!-- Teacher Note -->
            <div class="rounded-[2px] border border-[#D4D4D8] bg-[#FAFAFA] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#52525B]">
              <span class="font-bold text-[#181524]">教師觀察備註：</span>
              {{ store.reportSummary.teacherNote }}
            </div>
          </template>
        </div>

        <!-- Modal Footer -->
        <div class="flex shrink-0 items-center justify-end border-t border-[#D4D4D8] px-6 py-3.5">
          <button
            type="button"
            class="min-h-[38px] rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-4 text-xs font-bold text-[#181524] hover:bg-[#FAFAFA] cursor-pointer"
            @click="store.closeReportModal()"
          >
            回到探究實驗室
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
