<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import AiCoachPanel from '@/components/AiCoachPanel.vue'
import ReportModal from '@/components/ReportModal.vue'
import Scene3D from '@/components/Scene3D.vue'
import Sync2DPanel from '@/components/Sync2DPanel.vue'
import TopNavBar from '@/components/TopNavBar.vue'
import { useInquiryStore } from '@/stores/inquiry'

const store = useInquiryStore()

const isSidebarOpen = ref(true)
const sidebarTab = ref<'geometry' | 'coach'>('geometry')

onMounted(() => {
  void store.initializeWorkspace()
})

watch(
  () => store.stage,
  (nextStage) => {
    if (nextStage === 'select_net' || nextStage === 'unfold_compare') {
      sidebarTab.value = 'geometry'
      isSidebarOpen.value = true
    } else if (nextStage === 'calculate_path') {
      isSidebarOpen.value = true
    }
  },
)

watch(
  () => store.activeChallenge?.challengeId,
  (challengeId) => {
    if (challengeId) {
      sidebarTab.value = 'coach'
      isSidebarOpen.value = true
    }
  },
)
</script>

<template>
  <div class="relative h-dvh w-screen overflow-hidden bg-[#FAFAFA] text-[#181524]">
    <!-- Full-Screen 3D Canvas Stage (100vw × 100dvh) + Bottom-Center Unified Control Bar -->
    <main class="fixed inset-0 h-full w-full">
      <Scene3D :right-inset-px="isSidebarOpen ? 376 : 0" />
    </main>

    <!-- Minimalist Top Floating Bar -->
    <TopNavBar
      :is-sidebar-open="isSidebarOpen"
      @toggle-sidebar="isSidebarOpen = !isSidebarOpen"
    />

    <!-- Dismissible Flat Toast (API validation error if any) -->
    <div
      v-if="store.apiError"
      class="fixed top-[74px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-[2px] border border-[#181524] bg-[#FFD6EC] px-4 py-2 text-xs font-bold text-[#181524]"
      role="status"
    >
      <span>{{ store.apiError }}</span>
      <button
        type="button"
        class="rounded-[2px] bg-[#181524] px-2 py-0.5 text-[11px] text-[#FFFFFF] cursor-pointer"
        @click="store.apiError = null"
      >
        關閉
      </button>
    </div>

    <!-- Single Collapsible Floating Right Sidebar (~360px, 16px margin, sharp 2px geometry) -->
    <aside
      v-if="isSidebarOpen"
      class="fixed top-[74px] right-4 bottom-4 z-20 flex w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[2px] border border-[#181524] bg-[#FFFFFF] shadow-[0_6px_20px_rgba(24,21,36,0.06)]"
      aria-label="右側浮動探究工具欄"
    >
      <!-- Connected Rectangular Segmented Tab Bar (divide-x shared border + solid #D6B8FF fill) -->
      <div class="flex shrink-0 items-center justify-between gap-2 border-b border-[#181524] p-3">
        <div
          class="grid flex-1 grid-cols-2 divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="sidebarTab === 'geometry'"
            class="min-h-[34px] text-xs font-bold transition-colors cursor-pointer"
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
            class="relative min-h-[34px] text-xs font-bold transition-colors cursor-pointer"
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
              class="ml-1.5 inline-block h-2 w-2 animate-pulse rounded-[2px] bg-[#BE185D]"
            />
          </button>
        </div>

        <button
          type="button"
          class="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[2px] border border-[#D4D4D8] bg-[#FFFFFF] text-[#52525B] transition-colors hover:border-[#181524] hover:text-[#181524] cursor-pointer"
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
        <AiCoachPanel v-show="sidebarTab === 'coach'" />
      </div>
    </aside>

    <!-- Stage 5 Learning Concept Summary Modal -->
    <ReportModal />
  </div>
</template>
