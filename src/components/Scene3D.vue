<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CameraPreset, CuboidDimensions } from '@/contracts/api'
import { useInquiryStore } from '@/stores/inquiry'
import { UnfoldSceneController } from '@/three/sceneController'

const props = withDefaults(
  defineProps<{
    rightInsetPx?: number
  }>(),
  {
    rightInsetPx: 0,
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
  controller.setViewportRightInset(props.rightInsetPx)
  syncControllerState()
})

onBeforeUnmount(() => {
  controller?.dispose()
  controller = null
})

watch(
  () => props.rightInsetPx,
  (inset) => {
    controller?.setViewportRightInset(inset)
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
    <!-- Full-Viewport WebGL Stage (100vw × 100dvh) -->
    <div ref="canvasContainer" class="h-full w-full cursor-grab active:cursor-grabbing" />

    <!-- Bottom-Center Single Unified Sharp-Cornered Control Bar -->
    <div
      class="pointer-events-none fixed right-2 bottom-6 left-2 z-20 flex justify-center transition-[padding] duration-200 sm:right-4 sm:bottom-5 sm:left-4"
      :class="rightInsetPx > 0 ? 'lg:pr-[376px]' : ''"
    >
      <div
        class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-[2px] border border-[#181524] bg-[#FFFFFF] px-2.5 py-2 shadow-[0_4px_16px_rgba(24,21,36,0.06)] sm:gap-3 sm:px-3.5"
      >
        <!-- Group 1: Unfold Progress Slider (#D6B8FF track) + Connected 3D/攤平 -->
        <div class="flex items-center gap-2.5">
          <div
            class="inline-flex shrink-0 divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] shrink-0 px-2.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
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
              class="min-h-[34px] shrink-0 px-2.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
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

          <div class="flex w-[120px] flex-col sm:w-[138px]">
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
              class="pastel-slider mt-1 h-4 w-full"
              @input="onUnfoldSliderInput"
            />
          </div>
        </div>

        <div class="hidden h-7 w-px bg-[#D4D4D8] md:block" />

        <!-- Group 2: Inline L / W / H (or Cylinder r / h / arc) Dimension Fine-Tuning -->
        <div
          v-if="store.shape === 'cuboid'"
          class="flex items-center gap-2.5"
          aria-label="長方體尺寸微調"
        >
          <label
            v-for="dim in cuboidDimControls"
            :key="dim.key"
            class="flex w-[62px] flex-col"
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
              class="dim-slider mt-1 h-3.5 w-full"
              @input="onCuboidDimInput(dim.key, $event, false)"
              @change="onCuboidDimInput(dim.key, $event, true)"
            />
          </label>
        </div>

        <div v-else class="flex items-center gap-2.5" aria-label="圓柱尺寸微調">
          <label class="flex w-[66px] flex-col">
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
              class="dim-slider mt-1 h-3.5 w-full"
              @input="onCylinderDimInput('radius', $event, false)"
              @change="onCylinderDimInput('radius', $event, true)"
            />
          </label>

          <label class="flex w-[66px] flex-col">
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
              class="dim-slider mt-1 h-3.5 w-full"
              @input="onCylinderDimInput('height', $event, false)"
              @change="onCylinderDimInput('height', $event, true)"
            />
          </label>

          <div
            class="inline-flex shrink-0 divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[32px] shrink-0 px-2 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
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
              class="min-h-[32px] shrink-0 px-2 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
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

        <div class="hidden h-7 w-px bg-[#D4D4D8] md:block" />

        <!-- Group 3: Connected Camera Preset Segmented Bar + Connected Utility Bar -->
        <div class="flex flex-wrap items-center justify-center gap-2">
          <div
            class="inline-flex max-w-full shrink-0 divide-x divide-[#181524] overflow-x-auto rounded-[2px] border border-[#181524]"
            role="group"
            aria-label="視角切換"
          >
            <button
              v-for="preset in cameraPresets"
              :key="preset.id"
              type="button"
              class="min-h-[34px] shrink-0 px-2 text-xs font-bold whitespace-nowrap transition-colors sm:px-2.5 cursor-pointer"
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
            class="inline-flex shrink-0 divide-x divide-[#181524] overflow-hidden rounded-[2px] border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] shrink-0 px-2 text-xs font-bold whitespace-nowrap transition-colors sm:px-2.5 cursor-pointer"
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
              class="min-h-[34px] shrink-0 bg-[#FFFFFF] px-2 text-xs font-bold whitespace-nowrap text-[#181524] transition-colors hover:bg-[#FAFAFA] sm:px-2.5 cursor-pointer"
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
