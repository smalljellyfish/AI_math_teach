<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CameraPreset, CuboidDimensions } from '@/contracts/api'
import { useInquiryStore } from '@/stores/inquiry'
import { UnfoldSceneController } from '@/three/sceneController'

const props = withDefaults(
  defineProps<{
    topInsetPx?: number
    rightInsetPx?: number
    bottomInsetPx?: number
  }>(),
  {
    topInsetPx: 0,
    rightInsetPx: 0,
    bottomInsetPx: 0,
  },
)

const store = useInquiryStore()
const canvasContainer = ref<HTMLElement | null>(null)

// STRICT RULE: Never wrap Three.js controller or any Three.js object in Vue ref()/reactive()!
let controller: UnfoldSceneController | null = null

const cameraPresets: Array<{ id: CameraPreset; label: string }> = [
  { id: 'isometric', label: '等角' },
  { id: 'front', label: '正面' },
  { id: 'top', label: '俯視' },
  { id: 'side', label: '側面' },
  { id: 'net_2d', label: '2D展開' },
]

const cuboidDimControls: Array<{ key: keyof CuboidDimensions; symbol: string }> = [
  { key: 'length', symbol: 'L' },
  { key: 'width', symbol: 'W' },
  { key: 'height', symbol: 'H' },
]

const unfoldPercent = computed(() => Math.round(store.unfoldProgress * 100))

function syncControllerState() {
  if (!controller) return
  controller.syncState({
    shape: store.shape,
    cuboidDimensions: store.cuboidDimensions,
    cylinderDimensions: store.cylinderDimensions,
    unfoldProgress: store.unfoldProgress,
    activeUnfoldMode: store.activeUnfoldMode,
    cuboidAnalysis: store.cuboidAnalysis,
    netFoldMode: store.netFoldModeActive,
    netCells: store.netCells,
    showDimensionLabels: store.showDimensionLabels,
  })
}

function syncInsets() {
  controller?.setViewportInsets({
    topPx: props.topInsetPx,
    rightPx: props.rightInsetPx,
    bottomPx: props.bottomInsetPx,
  })
}

onMounted(() => {
  if (!canvasContainer.value) return
  controller = new UnfoldSceneController(canvasContainer.value, {
    onUnfoldProgressChange: (progress) => {
      store.setUnfoldProgressDirect(progress)
    },
    onCameraPresetChange: (preset) => {
      store.cameraPreset = preset
    },
    onUnfoldModeChange: (mode) => {
      store.activeUnfoldMode = mode
      if (mode !== 'cylinder_lateral') {
        store.activePathOverlay = mode
      }
    },
    onDimensionLabelsChange: (visible) => {
      store.showDimensionLabels = visible
    },
  })
  syncInsets()
  syncControllerState()
})

onBeforeUnmount(() => {
  controller?.dispose()
  controller = null
})

watch(
  () => [props.topInsetPx, props.rightInsetPx, props.bottomInsetPx],
  () => {
    syncInsets()
  },
)

watch(
  () => [
    store.shape,
    store.cuboidDimensions,
    store.cylinderDimensions,
    store.activeUnfoldMode,
    store.cuboidAnalysis,
    store.netFoldModeActive,
    store.netCells,
    store.showDimensionLabels,
  ],
  () => {
    syncControllerState()
  },
  { deep: true },
)

watch(
  () => store.unfoldProgress,
  (val) => {
    // Keeps direct slider dragging from mobile Bottom Sheet instantaneously synced in 3D
    controller?.setUnfoldProgressImmediate(val)
  },
)

watch(
  () => store.sceneActionSeq,
  () => {
    if (!controller || store.sceneActionBatch.length === 0) return
    void controller.executeSceneActions(store.sceneActionBatch)
  },
)

function onUnfoldSliderInput(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  store.setUnfoldProgressDirect(value)
  controller?.setUnfoldProgressImmediate(value)
}

function quickSetUnfold(target: number) {
  store.dispatchSceneActions([{ type: 'set_unfold', progress: target, durationMs: 650 }], false)
}

function onCuboidDimInput(key: keyof CuboidDimensions, event: Event, immediate: boolean) {
  const val = Number((event.target as HTMLInputElement).value)
  store.updateCuboidDimension(key, val, immediate)
}

function onCylinderDimInput(key: 'radius' | 'height', event: Event, immediate: boolean) {
  const val = Number((event.target as HTMLInputElement).value)
  store.updateCylinderDimension(key, val, immediate)
}
</script>

<template>
  <section
    class="relative h-full w-full overflow-hidden bg-[#FAFAFA]"
    aria-label="全螢幕 3D 互動幾何舞台"
  >
    <!-- Full-Viewport WebGL Stage (touch-action: none isolates single/pinch 3D gestures) -->
    <div
      ref="canvasContainer"
      class="h-full w-full touch-none select-none cursor-grab active:cursor-grabbing"
    />

    <!-- Sharp Right-Angle Contextual Bar (Net fold indicator / Coach replay) -->
    <div
      class="pointer-events-none fixed top-[102px] left-3 z-10 flex flex-wrap items-center gap-2 md:top-[70px] lg:top-[74px] lg:left-4"
    >
      <div
        v-if="store.netFoldModeActive"
        class="pointer-events-auto inline-flex items-center gap-2 rounded-none border border-[#181524] bg-[#C9F2FF] px-2.5 py-1 text-[11px] font-bold text-[#181524] md:text-xs"
      >
        <span>5×5 展開圖 3D 摺疊</span>
        <button
          type="button"
          class="rounded-none bg-[#181524] px-2 py-0.5 text-[10px] font-bold text-[#FFFFFF] cursor-pointer"
          @click="store.setSync2DTab('dimensions')"
        >
          返回
        </button>
      </div>

      <button
        v-if="store.lastCoachSceneActions.length > 0"
        type="button"
        class="pointer-events-auto inline-flex min-h-[32px] items-center gap-1.5 rounded-none border border-[#181524] bg-[#FFD6EC] px-2.5 py-1 text-[11px] font-bold text-[#181524] transition-opacity hover:opacity-85 cursor-pointer md:text-xs"
        @click="store.replayLastCoachActions()"
      >
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
        <span>重播示範</span>
      </button>
    </div>

    <!-- Bottom-Center Single Unified Control Bar (Tablet & Desktop >= 768px; Mobile uses Bottom Sheet) -->
    <div
      class="pointer-events-none fixed right-3 bottom-3 left-3 z-20 hidden justify-center transition-[padding] duration-200 md:flex lg:right-4 lg:bottom-4 lg:left-4"
      :class="rightInsetPx > 0 ? 'lg:pr-[376px]' : ''"
    >
      <div
        class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-3 rounded-none border border-[#181524] bg-[#FFFFFF] px-3.5 py-2 shadow-[0_4px_16px_rgba(24,21,36,0.06)]"
      >
        <!-- Group 1: Connected 3D/攤平 + Unfold Progress Slider (#D6B8FF track) -->
        <div class="flex items-center gap-2.5">
          <div
            class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                unfoldPercent === 0
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              title="折合為 3D 立體"
              @click="quickSetUnfold(0)"
            >
              3D
            </button>
            <button
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                unfoldPercent === 100
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              title="攤平為 2D 展開面"
              @click="quickSetUnfold(1)"
            >
              攤平
            </button>
          </div>

          <div class="flex w-[122px] flex-col lg:w-[138px]">
            <div class="flex items-center justify-between text-[11px] font-bold text-[#181524]">
              <span>展開進度</span>
              <span class="tabular-nums text-[#52525B]">{{ unfoldPercent }}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              :value="store.unfoldProgress"
              aria-label="展開進度滑桿"
              class="pastel-slider mt-1 h-5 w-full"
              @input="onUnfoldSliderInput"
            />
          </div>
        </div>

        <div class="hidden h-7 w-px bg-[#D4D4D8] lg:block" />

        <!-- Group 2: Inline L / W / H (or Cylinder r / h / arc) Dimension Fine-Tuning -->
        <div
          v-if="store.shape === 'cuboid'"
          class="flex items-center gap-2.5"
          aria-label="長方體尺寸微調"
        >
          <label
            v-for="dim in cuboidDimControls"
            :key="dim.key"
            class="flex w-[60px] flex-col"
          >
            <div class="flex items-center justify-between text-[11px] font-bold">
              <span class="text-[#52525B]">{{ dim.symbol }}</span>
              <span class="tabular-nums text-[#181524]">{{ store.cuboidDimensions[dim.key] }}</span>
            </div>
            <input
              type="range"
              min="1"
              max="12"
              step="0.5"
              :value="store.cuboidDimensions[dim.key]"
              :aria-label="`調整 ${dim.symbol}`"
              class="dim-slider mt-1 h-4 w-full"
              @input="onCuboidDimInput(dim.key, $event, false)"
              @change="onCuboidDimInput(dim.key, $event, true)"
            />
          </label>
        </div>

        <div v-else class="flex items-center gap-2.5" aria-label="圓柱尺寸微調">
          <label class="flex w-[64px] flex-col">
            <div class="flex items-center justify-between text-[11px] font-bold">
              <span class="text-[#52525B]">r</span>
              <span class="tabular-nums text-[#181524]">{{ store.cylinderDimensions.radius }}</span>
            </div>
            <input
              type="range"
              min="1"
              max="8"
              step="0.5"
              :value="store.cylinderDimensions.radius"
              aria-label="調整半徑 r"
              class="dim-slider mt-1 h-4 w-full"
              @input="onCylinderDimInput('radius', $event, false)"
              @change="onCylinderDimInput('radius', $event, true)"
            />
          </label>

          <label class="flex w-[64px] flex-col">
            <div class="flex items-center justify-between text-[11px] font-bold">
              <span class="text-[#52525B]">h</span>
              <span class="tabular-nums text-[#181524]">{{ store.cylinderDimensions.height }}</span>
            </div>
            <input
              type="range"
              min="2"
              max="15"
              step="0.5"
              :value="store.cylinderDimensions.height"
              aria-label="調整高 h"
              class="dim-slider mt-1 h-4 w-full"
              @input="onCylinderDimInput('height', $event, false)"
              @change="onCylinderDimInput('height', $event, true)"
            />
          </label>

          <div
            class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] px-2 text-[11px] font-bold transition-colors cursor-pointer"
              :class="
                store.cylinderDimensions.arcFraction === 0.5
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              @click="store.updateCylinderDimension('arcFraction', 0.5, true)"
            >
              半圈
            </button>
            <button
              type="button"
              class="min-h-[34px] px-2 text-[11px] font-bold transition-colors cursor-pointer"
              :class="
                store.cylinderDimensions.arcFraction === 1.0
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              @click="store.updateCylinderDimension('arcFraction', 1.0, true)"
            >
              全圈
            </button>
          </div>
        </div>

        <div class="hidden h-7 w-px bg-[#D4D4D8] lg:block" />

        <!-- Group 3: Connected Camera Preset Segmented Bar + Connected Utility Bar -->
        <div class="flex items-center gap-2">
          <div
            class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
            role="group"
            aria-label="視角切換"
          >
            <button
              v-for="preset in cameraPresets"
              :key="preset.id"
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                store.cameraPreset === preset.id
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              @click="store.setCameraPresetDirect(preset.id)"
            >
              {{ preset.label }}
            </button>
          </div>

          <div
            class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                store.showDimensionLabels
                  ? 'bg-[#A9C8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              title="顯示／隱藏 3D 尺寸標註"
              @click="store.toggleDimensionLabelsDirect()"
            >
              標註
            </button>
            <button
              type="button"
              class="min-h-[34px] bg-[#FFFFFF] px-2.5 text-xs font-bold text-[#181524] transition-colors hover:bg-[#FAFAFA] cursor-pointer"
              title="重設 3D 視角"
              @click="store.resetSceneViewDirect()"
            >
              重設
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
