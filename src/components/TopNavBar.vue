<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { DifficultyLevel, InquiryStage, ShapeType } from '@/contracts/api'
import { useInquiryStore } from '@/stores/inquiry'

defineProps<{
  isSidebarOpen: boolean
}>()

const emit = defineEmits<{
  toggleSidebar: []
}>()

const store = useInquiryStore()
const isSettingsOpen = ref(false)
const settingsMenuRef = ref<HTMLElement | null>(null)

const stages: Array<{ id: InquiryStage; step: number; label: string; cuboidOnly?: boolean }> = [
  { id: 'observe_3d', step: 1, label: '觀察' },
  { id: 'select_net', step: 2, label: '展開圖', cuboidOnly: true },
  { id: 'unfold_compare', step: 3, label: '比較' },
  { id: 'calculate_path', step: 4, label: '建模' },
  { id: 'reflect', step: 5, label: '總結' },
]

const difficulties: Array<{ id: DifficultyLevel; label: string }> = [
  { id: 'beginner', label: '初階' },
  { id: 'intermediate', label: '中階' },
  { id: 'advanced', label: '進階' },
]

const statusMeta = computed(() => {
  switch (store.connectionStatus) {
    case 'live':
      if (store.lastAiFallback) {
        return {
          dotClass: 'bg-[#FFB3DE]',
          badgeClass: 'bg-[#FFD6EC] text-[#181524] border-[#181524]',
          label: 'Live AI（已降級 Mock）',
          detail: 'Gemini 請求異常，已自動降級本地 Mock 教練',
        }
      }
      return {
        dotClass: 'bg-[#181524]',
        badgeClass: 'bg-[#C9F2FF] text-[#181524] border-[#181524]',
        label: 'Live AI 連線中',
        detail: `模型：${store.lastAiModel ?? store.healthInfo?.model ?? 'Gemini'}`,
      }
    case 'mock':
      return {
        dotClass: 'bg-[#A9C8FF]',
        badgeClass: 'bg-[#A9C8FF] text-[#181524] border-[#181524]',
        label: '後端 Mock 模式',
        detail: '已連線本地後端（確定性數學與 Mock 教練）',
      }
    case 'offline':
      return {
        dotClass: 'bg-[#FFB3DE]',
        badgeClass: 'bg-[#FFD6EC] text-[#181524] border-[#181524]',
        label: '離線展示模式',
        detail: '未偵測到 localhost:8787，已自動啟用本機離線展示',
      }
    default:
      return {
        dotClass: 'bg-[#D4D4D8] animate-pulse',
        badgeClass: 'bg-[#FAFAFA] text-[#52525B] border-[#D4D4D8]',
        label: '檢查連線中',
        detail: '正在連線至後端健康檢查端點...',
      }
  }
})

function onSelectShape(next: ShapeType) {
  store.setShape(next)
}

function handleDocumentClick(event: MouseEvent) {
  if (!isSettingsOpen.value || !settingsMenuRef.value) return
  const target = event.target as Node | null
  if (target && !settingsMenuRef.value.contains(target)) {
    isSettingsOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
})
</script>

<template>
  <header
    class="pointer-events-none relative z-40 flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 pt-3 pb-1 sm:gap-3 sm:px-4 sm:pt-4"
    aria-label="主導覽列"
  >
    <!-- Left Floating Block: Brand + Connected Cuboid/Cylinder Segmented Bar -->
    <div
      class="pointer-events-auto flex items-center gap-3 rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-2.5 py-1.5"
    >
      <div class="flex items-center gap-2">
        <div
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] bg-[#181524] text-[#FFFFFF]"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L3 7v10l9 5 9-5V7l-9-5z" />
            <path d="M3 7l9 5 9-5" />
            <path d="M12 12v10" />
          </svg>
        </div>
        <h1 class="hidden text-xs font-bold tracking-wide text-[#181524] sm:block">
          立體展開探究
        </h1>
      </div>

      <!-- Connected Segmented Control (divide-x shared border + solid pastel fill) -->
      <div
        class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
        role="group"
        aria-label="立體形狀切換"
      >
        <button
          type="button"
          class="min-h-[32px] px-3 text-xs font-bold transition-colors cursor-pointer"
          :class="
            store.shape === 'cuboid'
              ? 'bg-[#A9C8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
          "
          @click="onSelectShape('cuboid')"
        >
          長方體
        </button>
        <button
          type="button"
          class="min-h-[32px] px-3 text-xs font-bold transition-colors cursor-pointer"
          :class="
            store.shape === 'cylinder'
              ? 'bg-[#A9C8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
          "
          @click="onSelectShape('cylinder')"
        >
          圓柱
        </button>
      </div>
    </div>

    <!-- Center: Frameless Pure-Text 5-Stage Progress Bar with Sharp Bottom Underline -->
    <nav
      class="pointer-events-auto flex max-w-full items-center gap-3 overflow-x-auto border-b border-[#D4D4D8] px-1 sm:gap-4"
      aria-label="五階段探究進度"
    >
      <button
        v-for="item in stages"
        :key="item.id"
        type="button"
        :disabled="item.cuboidOnly && store.shape === 'cylinder'"
        class="-mb-px inline-flex min-h-[36px] items-center gap-1.5 border-b-2 px-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
        :class="
          store.stage === item.id
            ? 'border-[#181524] text-[#181524]'
            : 'border-transparent text-[#71717A] hover:border-[#D4D4D8] hover:text-[#181524]'
        "
        :title="
          item.cuboidOnly && store.shape === 'cylinder'
            ? '5×5 展開圖拼貼僅適用於長方體'
            : `階段 ${item.step}：${item.label}`
        "
        @click="store.setStage(item.id)"
      >
        <span class="font-mono text-[10px]">0{{ item.step }}</span>
        <span>{{ item.label }}</span>
      </button>
    </nav>

    <!-- Right Action Bar: Connected Challenge / Report / Settings / Sidebar Controls -->
    <div class="pointer-events-auto flex items-center gap-2">
      <div
        class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524] bg-[#FFFFFF]"
      >
        <button
          type="button"
          :disabled="store.isGeneratingChallenge"
          class="min-h-[36px] bg-[#C9F2FF] px-3 text-xs font-bold text-[#181524] transition-opacity hover:opacity-85 disabled:opacity-50 cursor-pointer"
          @click="store.requestNewChallenge()"
        >
          {{ store.isGeneratingChallenge ? '出題中...' : '情境出題' }}
        </button>

        <button
          type="button"
          class="min-h-[36px] bg-[#181524] px-3 text-xs font-bold text-[#FFFFFF] transition-opacity hover:opacity-90 cursor-pointer"
          @click="store.openReportSummary()"
        >
          概念卡
        </button>

        <button
          type="button"
          class="inline-flex min-h-[36px] items-center gap-1 px-2.5 text-xs font-bold transition-colors cursor-pointer"
          :class="
            isSidebarOpen
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#181524] hover:bg-[#FAFAFA]'
          "
          :title="isSidebarOpen ? '收合右側面板' : '展開右側面板'"
          @click="emit('toggleSidebar')"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="16" rx="1" />
            <path d="M15 4v16" />
          </svg>
          <span class="hidden md:inline">{{ isSidebarOpen ? '收合' : '面板' }}</span>
        </button>
      </div>

      <!-- Secondary Settings Trigger & Popover -->
      <div ref="settingsMenuRef" class="relative">
        <button
          type="button"
          class="relative inline-flex h-[38px] w-[38px] items-center justify-center rounded-[2px] border border-[#181524] transition-colors cursor-pointer"
          :class="
            isSettingsOpen
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#181524] hover:bg-[#FAFAFA]'
          "
          aria-label="展開難度與連線設定"
          title="難度與連線設定"
          @click.stop="isSettingsOpen = !isSettingsOpen"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="3" />
            <path
              d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
            />
          </svg>
          <span
            class="absolute top-1 right-1 h-2 w-2 rounded-[2px] border border-[#181524]"
            :class="statusMeta.dotClass"
          />
        </button>

        <div
          v-if="isSettingsOpen"
          class="absolute top-11 right-0 z-50 w-64 space-y-3 rounded-[2px] border border-[#181524] bg-[#FFFFFF] p-3.5 shadow-[0_6px_20px_rgba(24,21,36,0.08)]"
        >
          <!-- Connected Difficulty Segmented Bar -->
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold text-[#52525B]">素養情境出題難度</div>
            <div
              class="grid grid-cols-3 divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
            >
              <button
                v-for="d in difficulties"
                :key="d.id"
                type="button"
                class="min-h-[32px] text-xs font-bold transition-colors cursor-pointer"
                :class="
                  store.challengeDifficulty === d.id
                    ? 'bg-[#D6B8FF] text-[#181524]'
                    : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
                "
                @click="store.challengeDifficulty = d.id"
              >
                {{ d.label }}
              </button>
            </div>
          </div>

          <div class="h-px bg-[#D4D4D8]" />

          <!-- Backend Status & Retry -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-bold text-[#52525B]">後端引擎狀態</span>
              <button
                type="button"
                class="text-[11px] font-bold text-[#181524] underline underline-offset-2 cursor-pointer"
                @click="store.refreshHealth()"
              >
                重新檢查
              </button>
            </div>
            <div class="rounded-[2px] border px-2.5 py-2 text-xs" :class="statusMeta.badgeClass">
              <div class="font-bold">{{ statusMeta.label }}</div>
              <div class="mt-0.5 text-[11px] opacity-85">{{ statusMeta.detail }}</div>
            </div>
          </div>

          <div v-if="store.lastCoachSceneActions.length > 0" class="pt-0.5">
            <button
              type="button"
              class="min-h-[34px] w-full rounded-[2px] border border-[#181524] bg-[#FFD6EC] text-xs font-bold text-[#181524] hover:opacity-90 cursor-pointer"
              @click="
                store.replayLastCoachActions();
                isSettingsOpen = false
              "
            >
              重播教練 3D 示範
            </button>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>
