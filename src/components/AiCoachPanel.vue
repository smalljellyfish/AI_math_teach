<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { HintLevel, MisconceptionDiagnosis } from '@/contracts/api'
import MathFormula from '@/components/MathFormula.vue'
import { describeSceneAction, useInquiryStore } from '@/stores/inquiry'

const store = useInquiryStore()

const draftMessage = ref('')
const showAttemptFields = ref(false)
const showChallengeDetails = ref(true)
const scrollContainer = ref<HTMLElement | null>(null)

const hintLevels: Array<{ level: HintLevel; label: string; desc: string }> = [
  { level: 1, label: 'L1', desc: '空間觀察引導（防爆雷）' },
  { level: 2, label: 'L2', desc: '展開與邊長對應引導（防爆雷）' },
  { level: 3, label: 'L3', desc: '畢氏定理公式支架（防爆雷）' },
  { level: 4, label: 'L4', desc: '完成探究後之完整統整' },
]

function misconceptionBadgeStyle(diag: MisconceptionDiagnosis): string {
  if (diag.code === 'NONE_CORRECT') {
    return 'border-[#181524] bg-[#C9F2FF] text-[#181524]'
  }
  if (diag.code === 'EXPLORATION_IN_PROGRESS') {
    return 'border-[#181524] bg-[#FFFFFF] text-[#181524]'
  }
  return 'border-[#181524] bg-[#FFB3DE] text-[#181524]'
}

async function scrollToBottom() {
  await nextTick()
  if (scrollContainer.value) {
    scrollContainer.value.scrollTop = scrollContainer.value.scrollHeight
  }
}

watch(
  () => [store.messages.length, store.isCoachThinking],
  () => {
    void scrollToBottom()
  },
)

async function handleSend() {
  const msg = draftMessage.value.trim()
  if (!msg) return
  draftMessage.value = ''
  await store.sendCoachMessage(msg)
}

async function handleQuickReply(replyText: string) {
  await store.sendCoachMessage(replyText)
}
</script>

<template>
  <section
    class="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#FFFFFF]"
    aria-label="蘇格拉底 AI 空間教練對話區"
  >
    <!-- Connected Hint Depth Segmented Bar -->
    <div
      class="flex shrink-0 items-center justify-between gap-2 border-b border-[#D4D4D8] bg-[#FAFAFA] px-4 py-2"
    >
      <span class="text-[11px] font-bold text-[#52525B]">引導提示深度</span>
      <div
        class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
        role="group"
        aria-label="提示深度分級"
      >
        <button
          v-for="h in hintLevels"
          :key="h.level"
          type="button"
          class="min-h-[26px] min-w-[32px] text-[11px] font-bold transition-colors cursor-pointer"
          :class="
            store.hintLevel === h.level
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
          "
          :title="h.desc"
          @click="store.hintLevel = h.level"
        >
          {{ h.label }}
        </button>
      </div>
    </div>

    <!-- Active Literacy Challenge Card (#C9F2FF Solid Cyan) -->
    <div
      v-if="store.activeChallenge"
      class="shrink-0 border-b border-[#181524] bg-[#C9F2FF] px-4 py-3"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="rounded-[2px] bg-[#181524] px-2 py-0.5 text-[10px] font-bold text-[#FFFFFF]">
            素養情境
          </span>
          <span class="text-xs font-bold text-[#181524]">{{ store.activeChallenge.title }}</span>
        </div>
        <button
          type="button"
          class="text-[11px] font-bold text-[#181524] underline underline-offset-2 cursor-pointer"
          @click="showChallengeDetails = !showChallengeDetails"
        >
          {{ showChallengeDetails ? '收合' : '展開' }}
        </button>
      </div>

      <div v-if="showChallengeDetails" class="mt-2 space-y-2">
        <p class="text-xs leading-relaxed text-[#181524]">
          {{ store.activeChallenge.storyContext }}
        </p>
        <div class="space-y-1.5 rounded-[2px] border border-[#181524] bg-[#FFFFFF] p-2.5">
          <label
            v-for="task in store.activeChallenge.inquiryTasks"
            :key="task.step"
            class="flex items-start gap-2 text-[11px] leading-snug text-[#181524] cursor-pointer"
          >
            <input
              type="checkbox"
              class="mt-0.5 accent-[#181524]"
              :checked="store.completedTaskSteps.includes(task.step)"
              @change="store.toggleTaskStep(task.step)"
            />
            <span
              :class="
                store.completedTaskSteps.includes(task.step) ? 'line-through text-[#71717A]' : ''
              "
            >
              步驟 {{ task.step }}：{{ task.prompt }}
            </span>
          </label>
        </div>
      </div>
    </div>

    <!-- Spacious Scrollable Conversation Feed -->
    <div ref="scrollContainer" class="panel-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <article
        v-for="msg in store.messages"
        :key="msg.id"
        class="flex flex-col"
        :class="msg.role === 'student' ? 'items-end' : 'items-start'"
      >
        <!-- Student Message (#181524 Deep Ink Black, White Text, 2px sharp) -->
        <div
          v-if="msg.role === 'student'"
          class="max-w-[85%] rounded-[2px] border border-[#181524] bg-[#181524] px-3.5 py-2.5 text-xs leading-relaxed text-[#FFFFFF]"
        >
          {{ msg.content }}
        </div>

        <!-- AI Coach Message (#FFD6EC Solid Blush Pastel, 2px sharp) -->
        <div
          v-else
          class="w-full space-y-2.5 rounded-[2px] border border-[#181524] bg-[#FFD6EC] p-3.5 text-xs text-[#181524]"
        >
          <!-- Constructive Conceptual Tag & Engine Mode Badge -->
          <div v-if="msg.misconception || msg.meta" class="flex flex-wrap items-center justify-between gap-1.5">
            <span
              v-if="msg.misconception"
              class="inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[10px] font-bold"
              :class="misconceptionBadgeStyle(msg.misconception)"
            >
              {{ msg.misconception.title }}
            </span>
            <div class="ml-auto flex items-center gap-1.5">
              <span
                v-if="msg.meta"
                class="rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
                :class="
                  msg.meta.mode === 'live'
                    ? 'border-[#181524] bg-[#C9F2FF] text-[#181524]'
                    : msg.meta.fallbackUsed
                      ? 'border-[#BE185D] bg-[#FFFFFF] text-[#BE185D]'
                      : 'border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B]'
                "
              >
                {{
                  msg.meta.mode === 'live'
                    ? 'Live AI'
                    : msg.meta.fallbackUsed
                      ? 'Mock 降級'
                      : 'Mock'
                }}
              </span>
              <span v-if="msg.hintLevelUsed" class="font-mono text-[10px] font-bold text-[#52525B]">
                L{{ msg.hintLevelUsed }}{{ msg.spoilerGuarded ? ' · 防爆雷' : '' }}
              </span>
            </div>
          </div>

          <!-- Coach Guidance Reply -->
          <p class="whitespace-pre-line leading-relaxed text-[#181524]">{{ msg.content }}</p>

          <!-- Optional Formula Scaffold -->
          <div
            v-if="msg.formulaHintLatex"
            class="rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-3 py-2"
          >
            <div class="text-[10px] font-bold text-[#52525B]">公式支架提示</div>
            <MathFormula :latex="msg.formulaHintLatex" block />
          </div>

          <!-- Single Core Guiding Question -->
          <div
            v-if="msg.guidingQuestion"
            class="rounded-[2px] border border-[#181524] border-l-[3px] border-l-[#BE185D] bg-[#FFFFFF] px-3 py-2.5"
          >
            <div class="text-[10px] font-bold tracking-wide text-[#BE185D]">想一想</div>
            <p class="mt-0.5 font-bold leading-relaxed text-[#181524]">
              {{ msg.guidingQuestion }}
            </p>
          </div>

          <!-- SceneActions Execution Feedback & Replay -->
          <div
            v-if="msg.sceneActions && msg.sceneActions.length > 0"
            class="flex flex-wrap items-center justify-between gap-2 border-t border-[#181524]/20 pt-2"
          >
            <div class="flex flex-wrap items-center gap-1">
              <span
                v-for="(act, idx) in msg.sceneActions.slice(0, 2)"
                :key="idx"
                class="rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
              >
                {{ describeSceneAction(act) }}
              </span>
            </div>
            <button
              type="button"
              class="rounded-[2px] bg-[#181524] px-2.5 py-1 text-[10px] font-bold text-[#FFFFFF] hover:opacity-85 cursor-pointer"
              @click="store.dispatchSceneActions(msg.sceneActions, false)"
            >
              重播 3D 示範
            </button>
          </div>
        </div>
      </article>

      <!-- Coach Thinking Indicator -->
      <div
        v-if="store.isCoachThinking"
        class="inline-flex items-center gap-2 rounded-[2px] border border-[#181524] bg-[#FFD6EC] px-3.5 py-2.5 text-xs font-bold text-[#181524]"
      >
        <span class="h-2 w-2 animate-pulse rounded-[2px] bg-[#181524]" />
        <span>教練正在觀察你的 3D 場景...</span>
      </div>
    </div>

    <!-- Bottom Composer & Left-Bar Rectangular Quick Reply List -->
    <div class="shrink-0 space-y-2.5 border-t border-[#181524] bg-[#FAFAFA] p-3.5">
      <!-- De-capsuled Quick Replies: Crisp Rectangular List Items with 3px Left Accent Bar -->
      <div
        v-if="store.quickReplies.length > 0"
        class="flex flex-col gap-1.5"
        aria-label="快捷提問列表"
      >
        <button
          v-for="item in store.quickReplies"
          :key="item"
          type="button"
          :disabled="store.isCoachThinking"
          class="w-full rounded-[2px] border border-[#D4D4D8] border-l-[3px] border-l-[#181524] bg-[#FFD6EC] px-3 py-1.5 text-left text-[11px] font-bold text-[#181524] transition-colors hover:border-[#181524] disabled:opacity-50 cursor-pointer"
          @click="handleQuickReply(item)"
        >
          {{ item }}
        </button>
      </div>

      <!-- Optional Student Attempt Inputs -->
      <div class="flex items-center justify-between pt-0.5">
        <button
          type="button"
          class="text-[11px] font-bold text-[#52525B] hover:text-[#181524] cursor-pointer"
          @click="showAttemptFields = !showAttemptFields"
        >
          {{ showAttemptFields ? '▾ 收合試算數值／算式欄' : '▸ 附上試算數值或算式（供教練診斷）' }}
        </button>
        <span
          v-if="store.attemptNumericText || store.attemptFormulaText"
          class="rounded-[2px] border border-[#181524] bg-[#C9F2FF] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
        >
          已填寫
        </span>
      </div>

      <div v-if="showAttemptFields" class="grid grid-cols-2 gap-2">
        <input
          v-model="store.attemptNumericText"
          type="number"
          step="any"
          placeholder="預測距離（例：6.4）"
          class="min-h-[36px] rounded-[2px] border border-[#D4D4D8] bg-[#FFFFFF] px-2.5 text-xs text-[#181524] placeholder:text-[#A1A1AA] focus:border-[#181524] focus:outline-none"
        />
        <input
          v-model="store.attemptFormulaText"
          type="text"
          placeholder="算式（例：√(4²+5²)）"
          class="min-h-[36px] rounded-[2px] border border-[#D4D4D8] bg-[#FFFFFF] px-2.5 text-xs text-[#181524] placeholder:text-[#A1A1AA] focus:border-[#181524] focus:outline-none"
        />
      </div>

      <!-- Main Input Bar (Connected Input + Send Button) -->
      <form class="flex items-center gap-2" @submit.prevent="handleSend">
        <input
          v-model="draftMessage"
          type="text"
          placeholder="說說你的觀察或疑問..."
          class="min-h-[40px] flex-1 rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-3 text-xs text-[#181524] placeholder:text-[#A1A1AA] focus:outline-none"
        />
        <button
          type="submit"
          :disabled="store.isCoachThinking || !draftMessage.trim()"
          class="min-h-[40px] min-w-[64px] rounded-[2px] border border-[#181524] bg-[#181524] px-3.5 text-xs font-bold text-[#FFFFFF] transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
        >
          送出
        </button>
      </form>
    </div>
  </section>
</template>
