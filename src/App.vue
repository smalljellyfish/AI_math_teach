<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { InquiryStage } from '@/contracts/api'
import AiCoachPanel from '@/components/AiCoachPanel.vue'
import ReportModal from '@/components/ReportModal.vue'
import Scene3D from '@/components/Scene3D.vue'
import Sync2DPanel from '@/components/Sync2DPanel.vue'
import TopNavBar from '@/components/TopNavBar.vue'
import { useInquiryStore } from '@/stores/inquiry'

const store = useInquiryStore()

// Responsive viewport tracking (Desktop >= 1024, Tablet 768..1023, Mobile < 768)
const viewportWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 1280)
const viewportHeight = ref<number>(typeof window !== 'undefined' ? window.innerHeight : 800)

const isDesktop = computed(() => viewportWidth.value >= 1024)
const isTablet = computed(() => viewportWidth.value >= 768 && viewportWidth.value < 1024)
const isMobile = computed(() => viewportWidth.value < 768)

// Desktop: open by default; Tablet: Overlay Drawer collapsed by default so 3D gets full width
const isSidebarOpen = ref<boolean>(viewportWidth.value >= 1024)
const sidebarTab = ref<'geometry' | 'coach'>('geometry')

// Mobile Bottom Sheet state (collapsed by default -> leaves >= 65% viewport for 3D)
const isMobileSheetExpanded = ref<boolean>(false)
const mobileSheetTab = ref<'paths' | 'net' | 'coach'>('paths')

const unfoldPercent = computed(() => Math.round(store.unfoldProgress * 100))

// Dynamic 3D viewport insets to center model cleanly across Desktop sidebar & Mobile Bottom Sheet
const sceneTopInsetPx = computed(() => (isMobile.value ? 94 : 0))
const sceneRightInsetPx = computed(() => (isDesktop.value && isSidebarOpen.value ? 376 : 0))
const sceneBottomInsetPx = computed(() => {
  if (!isMobile.value) return 0
  return isMobileSheetExpanded.value ? Math.round(viewportHeight.value * 0.52) : 98
})

function handleWindowResize() {
  const prevWidth = viewportWidth.value
  viewportWidth.value = window.innerWidth
  viewportHeight.value = window.innerHeight

  // Smoothly adapt panel defaults when crossing desktop <-> tablet boundary
  if (prevWidth >= 1024 && viewportWidth.value < 1024) {
    isSidebarOpen.value = false
  } else if (prevWidth < 1024 && viewportWidth.value >= 1024) {
    isSidebarOpen.value = true
  }
}

onMounted(() => {
  window.addEventListener('resize', handleWindowResize)
  void store.initializeWorkspace()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleWindowResize)
})

// Unified 5-Stage Jump Handler (Fixes 04 建模 jump + cleanly exits 5x5 net mode on 01 觀察)
function handleSelectStage(nextStage: InquiryStage) {
  if (nextStage === 'observe_3d') {
    store.setSync2DTab('dimensions')
    store.dispatchSceneActions([
      { type: 'set_unfold', progress: 0, durationMs: 600 },
      { type: 'focus_camera', preset: 'isometric' },
    ])
    if (isMobile.value) {
      mobileSheetTab.value = 'paths'
      isMobileSheetExpanded.value = false
    }
  } else if (nextStage === 'select_net' && store.shape === 'cuboid') {
    store.setSync2DTab('net')
    sidebarTab.value = 'geometry'
    isSidebarOpen.value = true
    mobileSheetTab.value = 'net'
    isMobileSheetExpanded.value = true
  } else if (nextStage === 'unfold_compare') {
    store.setSync2DTab('dimensions')
    sidebarTab.value = 'geometry'
    isSidebarOpen.value = true
    mobileSheetTab.value = 'paths'
    isMobileSheetExpanded.value = true
    store.dispatchSceneActions([{ type: 'set_unfold', progress: 1, durationMs: 650 }])
  } else if (nextStage === 'calculate_path') {
    // 04 建模: exit 5x5 net mode, unfold 3D triangle for reference, jump directly to AI Coach modeling view
    store.setSync2DTab('dimensions')
    sidebarTab.value = 'coach'
    isSidebarOpen.value = true
    mobileSheetTab.value = 'coach'
    isMobileSheetExpanded.value = true
    store.dispatchSceneActions([{ type: 'set_unfold', progress: 1, durationMs: 650 }])
  }
}

// Keep mobile bottom sheet tab synchronized when shape switches to cylinder
watch(
  () => store.shape,
  (nextShape) => {
    if (nextShape === 'cylinder' && mobileSheetTab.value === 'net') {
      mobileSheetTab.value = 'paths'
    }
  },
)

// Keep mobile tab in sync if 5x5 net is toggled programmatically
watch(
  () => store.sync2DTab,
  (tab) => {
    if (tab === 'net' && store.shape === 'cuboid') {
      mobileSheetTab.value = 'net'
    } else if (tab === 'dimensions' && mobileSheetTab.value === 'net') {
      mobileSheetTab.value = 'paths'
    }
  },
)

// Auto-switch to AI Coach when a new literacy challenge is generated
watch(
  () => store.activeChallenge?.challengeId,
  (challengeId) => {
    if (challengeId) {
      sidebarTab.value = 'coach'
      isSidebarOpen.value = true
      mobileSheetTab.value = 'coach'
      isMobileSheetExpanded.value = true
    }
  },
)

function onMobileTabClick(tab: 'paths' | 'net' | 'coach') {
  if (tab === 'net' && store.shape === 'cylinder') return

  if (tab === 'net') {
    store.setSync2DTab('net')
  } else if (tab === 'paths') {
    store.setSync2DTab('dimensions')
  }

  if (!isMobileSheetExpanded.value) {
    mobileSheetTab.value = tab
    isMobileSheetExpanded.value = true
  } else if (mobileSheetTab.value === tab) {
    isMobileSheetExpanded.value = false
  } else {
    mobileSheetTab.value = tab
  }
}

function onMobileUnfoldInput(event: Event) {
  const val = Number((event.target as HTMLInputElement).value)
  store.setUnfoldProgressDirect(val)
}

function quickMobileUnfold(target: number) {
  store.dispatchSceneActions([{ type: 'set_unfold', progress: target, durationMs: 600 }], false)
}
</script>

<template>
  <div class="relative h-[100dvh] w-screen overflow-hidden overflow-x-hidden bg-[#FAFAFA] text-[#181524]">
    <!-- Full-Screen 3D Canvas Stage (100vw × 100dvh) -->
    <main class="fixed inset-0 h-full w-full">
      <Scene3D
        :top-inset-px="sceneTopInsetPx"
        :right-inset-px="sceneRightInsetPx"
        :bottom-inset-px="sceneBottomInsetPx"
      />
    </main>

    <!-- Responsive Top Navigation Bar (Mobile / Tablet / Desktop) -->
    <TopNavBar
      :is-sidebar-open="isSidebarOpen"
      @toggle-sidebar="isSidebarOpen = !isSidebarOpen"
      @select-stage="handleSelectStage"
    />

    <!-- Dismissible Flat Toast (API validation error if any) -->
    <div
      v-if="store.apiError"
      class="fixed top-[102px] left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-none border border-[#181524] bg-[#FFD6EC] px-4 py-2 text-xs font-bold text-[#181524] md:top-[74px]"
      role="status"
    >
      <span class="truncate">{{ store.apiError }}</span>
      <button
        type="button"
        class="shrink-0 rounded-none bg-[#181524] px-2 py-0.5 text-[11px] text-[#FFFFFF] cursor-pointer"
        @click="store.apiError = null"
      >
        關閉
      </button>
    </div>

    <!-- Tablet Overlay Backdrop (768px ~ 1023px only, closes drawer on tap outside) -->
    <div
      v-if="isTablet && isSidebarOpen"
      class="fixed inset-0 z-20 hidden bg-[#181524]/20 md:block lg:hidden"
      aria-hidden="true"
      @click="isSidebarOpen = false"
    />

    <!-- ==================== TABLET OVERLAY DRAWER & DESKTOP SIDEBAR (>= 768px) ==================== -->
    <aside
      v-if="!isMobile && isSidebarOpen"
      class="fixed top-[68px] right-3 bottom-3 z-30 flex w-[360px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-none border border-[#181524] bg-[#FFFFFF] shadow-[0_6px_20px_rgba(24,21,36,0.08)] lg:top-[74px] lg:right-4 lg:bottom-4 lg:z-20"
      aria-label="右側探究工具欄"
    >
      <!-- Connected Rectangular Segmented Tab Bar -->
      <div class="flex shrink-0 items-center justify-between gap-2 border-b border-[#181524] p-3">
        <div
          class="grid flex-1 grid-cols-2 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="sidebarTab === 'geometry'"
            class="min-h-[36px] text-xs font-bold transition-colors cursor-pointer"
            :class="
              sidebarTab === 'geometry'
                ? 'bg-[#D6B8FF] text-[#181524]'
                : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
            "
            @click="sidebarTab = 'geometry'"
          >
            路徑與展開圖
          </button>

          <button
            type="button"
            role="tab"
            :aria-selected="sidebarTab === 'coach'"
            class="relative min-h-[36px] text-xs font-bold transition-colors cursor-pointer"
            :class="
              sidebarTab === 'coach'
                ? 'bg-[#D6B8FF] text-[#181524]'
                : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
            "
            @click="sidebarTab = 'coach'"
          >
            <span>AI 空間教練</span>
            <span
              v-if="store.isCoachThinking"
              class="ml-1.5 inline-block h-2 w-2 animate-pulse rounded-none bg-[#BE185D]"
            />
          </button>
        </div>

        <button
          type="button"
          class="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-none border border-[#D4D4D8] bg-[#FFFFFF] text-[#52525B] transition-colors hover:border-[#181524] hover:text-[#181524] cursor-pointer"
          aria-label="收合側欄"
          title="收合側欄"
          @click="isSidebarOpen = false"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>

      <!-- Spacious Single-Focus Tab Body -->
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Sync2DPanel v-show="sidebarTab === 'geometry'" />
        <AiCoachPanel v-show="sidebarTab === 'coach'" :is-mobile="false" />
      </div>
    </aside>

    <!-- ==================== MOBILE UNIFIED BOTTOM SHEET (< 768px) ==================== -->
    <section
      v-if="isMobile"
      class="fixed inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden rounded-none border-t-2 border-[#181524] bg-[#FFFFFF] transition-[height] duration-200 md:hidden"
      :class="isMobileSheetExpanded ? 'h-[53dvh] max-h-[55dvh]' : 'h-auto'"
      aria-label="手機版底部探究控制抽屜"
    >
      <!-- Always-Visible Unfold Control Strip (Collapsed leaves >= 65% vertical 3D stage!) -->
      <div class="flex shrink-0 items-center gap-2 border-b border-[#D4D4D8] bg-[#FAFAFA] px-2.5 py-1.5">
        <div
          class="inline-flex shrink-0 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
        >
          <button
            type="button"
            class="min-h-[40px] px-2.5 text-xs font-bold cursor-pointer"
            :class="
              unfoldPercent === 0
                ? 'bg-[#D6B8FF] text-[#181524]'
                : 'bg-[#FFFFFF] text-[#52525B]'
            "
            @click="quickMobileUnfold(0)"
          >
            3D
          </button>
          <button
            type="button"
            class="min-h-[40px] px-2.5 text-xs font-bold cursor-pointer"
            :class="
              unfoldPercent === 100
                ? 'bg-[#D6B8FF] text-[#181524]'
                : 'bg-[#FFFFFF] text-[#52525B]'
            "
            @click="quickMobileUnfold(1)"
          >
            攤平
          </button>
        </div>

        <div class="flex min-w-0 flex-1 flex-col justify-center px-1">
          <div class="flex items-center justify-between text-[11px] font-bold">
            <span class="text-[#181524]">展開</span>
            <span class="tabular-nums text-[#52525B]">{{ unfoldPercent }}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="store.unfoldProgress"
            aria-label="展開進度滑桿"
            class="pastel-slider h-6 w-full"
            @input="onMobileUnfoldInput"
          />
        </div>

        <button
          type="button"
          class="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-none border border-[#181524] bg-[#FFFFFF] px-2.5 text-xs font-bold text-[#181524] cursor-pointer"
          :aria-expanded="isMobileSheetExpanded"
          @click="isMobileSheetExpanded = !isMobileSheetExpanded"
        >
          <span>{{ isMobileSheetExpanded ? '收合' : '展開' }}</span>
          <span class="text-[10px]">{{ isMobileSheetExpanded ? '▼' : '▲' }}</span>
        </button>
      </div>

      <!-- Connected 3-Tab Strip (尺寸路徑 / 展開圖 / AI 教練, >= 40px touch targets) -->
      <div
        class="grid shrink-0 grid-cols-3 divide-x divide-[#181524] border-b border-[#181524]"
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="isMobileSheetExpanded && mobileSheetTab === 'paths'"
          class="min-h-[42px] text-xs font-bold transition-colors cursor-pointer"
          :class="
            isMobileSheetExpanded && mobileSheetTab === 'paths'
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B]'
          "
          @click="onMobileTabClick('paths')"
        >
          尺寸路徑
        </button>

        <button
          type="button"
          role="tab"
          :disabled="store.shape === 'cylinder'"
          :aria-selected="isMobileSheetExpanded && mobileSheetTab === 'net'"
          class="min-h-[42px] text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
          :class="
            isMobileSheetExpanded && mobileSheetTab === 'net'
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B]'
          "
          @click="onMobileTabClick('net')"
        >
          展開圖
        </button>

        <button
          type="button"
          role="tab"
          :aria-selected="isMobileSheetExpanded && mobileSheetTab === 'coach'"
          class="relative min-h-[42px] text-xs font-bold transition-colors cursor-pointer"
          :class="
            isMobileSheetExpanded && mobileSheetTab === 'coach'
              ? 'bg-[#D6B8FF] text-[#181524]'
              : 'bg-[#FFFFFF] text-[#52525B]'
          "
          @click="onMobileTabClick('coach')"
        >
          <span>AI 教練</span>
          <span
            v-if="store.isCoachThinking"
            class="ml-1 inline-block h-2 w-2 animate-pulse rounded-none bg-[#BE185D]"
          />
        </button>
      </div>

      <!-- Expanded Sheet Scrollable Body (~53dvh total, leaving upper 3D model live & visible!) -->
      <div v-if="isMobileSheetExpanded" class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Sync2DPanel
          v-show="mobileSheetTab === 'paths' || mobileSheetTab === 'net'"
          :mobile-mode="mobileSheetTab === 'net' ? 'net' : 'paths'"
        />
        <AiCoachPanel v-show="mobileSheetTab === 'coach'" :is-mobile="true" />
      </div>
    </section>

    <!-- Stage 5 Learning Concept Summary Modal -->
    <ReportModal />
  </div>
</template>
