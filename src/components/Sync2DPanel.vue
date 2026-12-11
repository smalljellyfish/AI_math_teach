<script setup lang="ts">
import { computed } from 'vue'
import type { CameraPreset, CuboidDimensions, CuboidPathId, FaceId } from '@/contracts/api'
import MathFormula from '@/components/MathFormula.vue'
import { NET_PRESETS, useInquiryStore } from '@/stores/inquiry'

const props = withDefaults(
  defineProps<{
    /** When rendered inside the Mobile Bottom Sheet, 'paths' shows dimensions+paths and 'net' shows the 5x5 net grid directly */
    mobileMode?: 'paths' | 'net' | null
  }>(),
  {
    mobileMode: null,
  },
)

const store = useInquiryStore()

const gridIndices = [0, 1, 2, 3, 4]

const cameraPresets: Array<{ id: CameraPreset; label: string }> = [
  { id: 'isometric', label: '等角' },
  { id: 'front', label: '正面' },
  { id: 'top', label: '俯視' },
  { id: 'side', label: '側面' },
  { id: 'net_2d', label: '2D' },
]

const cuboidDimControls: Array<{ key: keyof CuboidDimensions; label: string; symbol: string }> = [
  { key: 'length', label: '長', symbol: 'L' },
  { key: 'width', label: '寬', symbol: 'W' },
  { key: 'height', label: '高', symbol: 'H' },
]

const faceLabels: Record<FaceId, string> = {
  front: '前面',
  back: '後面',
  left: '左面',
  right: '右面',
  top: '頂面',
  bottom: '底面',
  lateral: '側面',
  top_cap: '頂圓',
  bottom_cap: '底圓',
}

// Flat Pastel 5-Color Semantic Path Identifiers
const pathIdentityColor: Record<CuboidPathId, { bgClass: string; shortTag: string }> = {
  front_right: { bgClass: 'bg-[#A9C8FF]', shortTag: '前＋右' },
  front_top: { bgClass: 'bg-[#D6B8FF]', shortTag: '前＋頂' },
  right_top: { bgClass: 'bg-[#FFB3DE]', shortTag: '左＋頂' },
}

const isMobileSheet = computed(() => props.mobileMode !== null)

const effectiveCuboidView = computed<'dimensions' | 'net'>(() => {
  if (props.mobileMode === 'net') return 'net'
  if (props.mobileMode === 'paths') return 'dimensions'
  return store.sync2DTab
})

const selectedCellSet = computed(() => {
  const set = new Set<string>()
  for (const c of store.netCells) {
    set.add(`${c.row},${c.col}`)
  }
  return set
})

const overlappingCellSet = computed(() => {
  const set = new Set<string>()
  const overlaps = store.cuboidAnalysis?.netValidation?.overlappingCells ?? []
  for (const c of overlaps) {
    set.add(`${c.row},${c.col}`)
  }
  return set
})

const netValidation = computed(() => store.cuboidAnalysis?.netValidation)

function isPathOptimal(pathId: CuboidPathId): boolean {
  return store.cuboidAnalysis?.optimalPathIds.includes(pathId) ?? false
}

function getNetCellClass(row: number, col: number): string {
  const key = `${row},${col}`
  if (!selectedCellSet.value.has(key)) {
    return 'border-[#D4D4D8] bg-[#FAFAFA] text-[#A1A1AA] hover:border-[#181524] hover:bg-[#FFFFFF]'
  }
  if (overlappingCellSet.value.has(key)) {
    return 'border-[#BE185D] bg-[#FFB3DE] text-[#BE185D]'
  }
  return 'border-[#181524] bg-[#A9C8FF] text-[#181524]'
}

function onCuboidDimInput(key: keyof CuboidDimensions, event: Event, immediate: boolean) {
  const val = Number((event.target as HTMLInputElement).value)
  store.updateCuboidDimension(key, val, immediate)
}

function onCylinderDimInput(key: 'radius' | 'height', event: Event, immediate: boolean) {
  const val = Number((event.target as HTMLInputElement).value)
  store.updateCylinderDimension(key, val, immediate)
}

// Cylinder SVG unfolded rectangle normalized geometry
const cylinderSvgData = computed(() => {
  const analysis = store.cylinderAnalysis
  if (!analysis) return null
  const rectW = Math.max(analysis.unfoldedRect.width, 0.1)
  const rectH = Math.max(analysis.unfoldedRect.height, 0.1)
  const viewW = 280
  const viewH = 136
  const padX = 28
  const padY = 22
  const innerW = viewW - padX * 2
  const innerH = viewH - padY * 2 - 12

  const endFracX = Math.min(1, Math.max(0, analysis.unfoldedRect.endPoint2D.x / rectW))
  const startX = padX
  const startY = padY + innerH
  const endX = padX + innerW * endFracX
  const endY = padY

  return {
    viewW,
    viewH,
    padX,
    padY,
    innerW,
    innerH,
    startX,
    startY,
    endX,
    endY,
    midX: padX + innerW * 0.5,
    rectWLabel: `2πr ≈ ${rectW.toFixed(2)}`,
    arcLabel:
      analysis.dimensions.arcFraction === 0.5
        ? `πr ≈ ${analysis.arcLength.toFixed(2)}`
        : `2πr ≈ ${analysis.arcLength.toFixed(2)}`,
    heightLabel: `h = ${rectH}`,
  }
})
</script>

<template>
  <section
    class="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#FFFFFF]"
    aria-label="2D 同步表徵與路徑展開面板"
  >
    <div class="panel-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5 md:p-4">
      <!-- ==================== CUBOID MODE ==================== -->
      <template v-if="store.shape === 'cuboid'">
        <!-- Desktop/Tablet Connected Sub-Mode Segmented Control (Hidden in Mobile Sheet because tabs are at sheet top) -->
        <div v-if="!isMobileSheet" class="flex items-center justify-between gap-2">
          <div
            class="inline-flex divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                store.sync2DTab === 'dimensions'
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              @click="store.setSync2DTab('dimensions')"
            >
              三路徑比較
            </button>
            <button
              type="button"
              class="min-h-[34px] px-2.5 text-xs font-bold transition-colors cursor-pointer"
              :class="
                store.sync2DTab === 'net'
                  ? 'bg-[#D6B8FF] text-[#181524]'
                  : 'bg-[#FFFFFF] text-[#52525B] hover:bg-[#FAFAFA] hover:text-[#181524]'
              "
              @click="store.setSync2DTab('net')"
            >
              5×5 展開圖拼貼
            </button>
          </div>

          <span class="font-mono text-[11px] font-bold text-[#71717A]">
            {{
              store.isAnalyzing
                ? '計算中...'
                : `L${store.cuboidDimensions.length}·W${store.cuboidDimensions.width}·H${store.cuboidDimensions.height}`
            }}
          </span>
        </div>

        <!-- CUBOID VIEW 1: Dimensions (Mobile) + 3 Unfold Paths Comparison -->
        <div v-if="effectiveCuboidView === 'dimensions'" class="space-y-3.5">
          <!-- Mobile Inline Dimension Sliders & Camera Presets (Touch >= 40px) -->
          <div
            v-if="isMobileSheet"
            class="space-y-3 rounded-none border border-[#181524] bg-[#FAFAFA] p-3"
          >
            <div class="grid grid-cols-3 gap-2.5">
              <label
                v-for="dim in cuboidDimControls"
                :key="dim.key"
                class="flex flex-col"
              >
                <div class="flex items-center justify-between text-xs font-bold">
                  <span class="text-[#52525B]">{{ dim.label }}({{ dim.symbol }})</span>
                  <span class="tabular-nums text-[#181524]">{{ store.cuboidDimensions[dim.key] }}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="12"
                  step="0.5"
                  :value="store.cuboidDimensions[dim.key]"
                  :aria-label="`調整 ${dim.symbol}`"
                  class="dim-slider mt-1.5 h-8 w-full"
                  @input="onCuboidDimInput(dim.key, $event, false)"
                  @change="onCuboidDimInput(dim.key, $event, true)"
                />
              </label>
            </div>

            <div
              class="grid grid-cols-5 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
              role="group"
              aria-label="手機版視角切換"
            >
              <button
                v-for="preset in cameraPresets"
                :key="preset.id"
                type="button"
                class="min-h-[40px] text-xs font-bold transition-colors cursor-pointer"
                :class="
                  store.cameraPreset === preset.id
                    ? 'bg-[#D6B8FF] text-[#181524]'
                    : 'bg-[#FFFFFF] text-[#52525B]'
                "
                @click="store.setCameraPresetDirect(preset.id)"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h2 class="text-xs font-bold text-[#181524]">表面展開路徑分析</h2>
              <span
                v-if="store.cuboidAnalysis?.hasTie"
                class="rounded-none border border-[#181524] bg-[#FFB3DE] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
              >
                {{ store.cuboidAnalysis.optimalPathIds.length }} 路平手
              </span>
            </div>

            <button
              type="button"
              class="min-h-[40px] rounded-none border px-3 text-xs font-bold transition-colors cursor-pointer md:min-h-[34px]"
              :class="
                store.comparedPathIds.length >= 3
                  ? 'border-[#181524] bg-[#181524] text-[#FFFFFF]'
                  : 'border-[#181524] bg-[#FFFFFF] text-[#181524] hover:bg-[#FAFAFA]'
              "
              @click="store.toggleCompareAllCuboidPaths()"
            >
              {{ store.comparedPathIds.length >= 3 ? '結束三路並列' : '3D 並列比較' }}
            </button>
          </div>

          <!-- 3 Path Cards -->
          <div v-if="store.cuboidAnalysis" class="space-y-2.5">
            <button
              v-for="path in store.cuboidAnalysis.paths"
              :key="path.pathId"
              type="button"
              class="w-full rounded-none border p-3.5 text-left transition-colors cursor-pointer"
              :class="
                store.activeUnfoldMode === path.pathId
                  ? 'border-[#181524] bg-[#FAFAFA]'
                  : 'border-[#D4D4D8] bg-[#FFFFFF] hover:border-[#181524]'
              "
              @click="store.selectCuboidPath(path.pathId)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                  <span
                    class="inline-flex items-center rounded-none border border-[#181524] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
                    :class="pathIdentityColor[path.pathId].bgClass"
                  >
                    {{ pathIdentityColor[path.pathId].shortTag }}
                  </span>

                  <span
                    v-if="isPathOptimal(path.pathId)"
                    class="rounded-none border border-[#181524] bg-[#FFB3DE] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
                  >
                    {{ store.cuboidAnalysis.hasTie ? '並列最短' : '最短路徑' }}
                  </span>
                </div>

                <span
                  class="text-sm font-bold tabular-nums"
                  :class="isPathOptimal(path.pathId) ? 'text-[#BE185D]' : 'text-[#181524]'"
                >
                  ≈ {{ path.distance.toFixed(2) }}
                </span>
              </div>

              <div class="mt-2 text-xs font-medium text-[#52525B]">{{ path.label }}</div>

              <div class="mt-2.5 overflow-x-auto rounded-none border border-[#D4D4D8] bg-[#FFFFFF] px-3 py-2 text-xs">
                <MathFormula :latex="path.substitutedLatex" />
              </div>

              <div class="mt-2 flex items-center justify-between text-[11px] text-[#71717A]">
                <span>兩股：({{ path.legAExpression }}, {{ path.legBExpression }})</span>
                <span>摺痕交點 {{ (path.crossingRatio * 100).toFixed(0) }}%</span>
              </div>
            </button>
          </div>

          <!-- Concise General Rule Card -->
          <div
            v-if="store.cuboidAnalysis"
            class="space-y-1.5 rounded-none border border-[#D4D4D8] bg-[#FAFAFA] p-3.5"
          >
            <div class="text-[11px] font-bold text-[#52525B]">長方體表面最短距離規律</div>
            <MathFormula :latex="store.cuboidAnalysis.generalRuleLatex" block />
            <p class="text-[11px] leading-relaxed text-[#71717A]">
              調整 L、W、H 與展開進度，試著調成正方體觀察三路平手現象。
            </p>
          </div>
        </div>

        <!-- CUBOID VIEW 2: Adaptive 5x5 Net Grid Builder -->
        <div v-else class="space-y-3.5">
          <div class="flex items-center justify-between">
            <h2 class="text-xs font-bold text-[#181524]">點選 6 格拼出立體展開圖</h2>
            <span
              class="rounded-none border border-[#181524] bg-[#A9C8FF] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#181524]"
            >
              {{ store.netCells.length }} / 6 格
            </span>
          </div>

          <!-- Preset Rectangular Buttons (>= 40px touch height on mobile) -->
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="preset in NET_PRESETS"
              :key="preset.id"
              type="button"
              class="min-h-[40px] rounded-none border border-[#D4D4D8] bg-[#FAFAFA] px-2.5 text-[11px] font-bold text-[#181524] transition-colors hover:border-[#181524] hover:bg-[#C9F2FF] cursor-pointer md:min-h-[32px]"
              @click="store.applyNetPreset(preset)"
            >
              {{ preset.label }}
            </button>
            <button
              type="button"
              class="min-h-[40px] rounded-none border border-[#D4D4D8] bg-[#FFFFFF] px-2.5 text-[11px] font-bold text-[#71717A] hover:border-[#181524] hover:text-[#181524] cursor-pointer md:min-h-[32px]"
              @click="store.clearNetCells()"
            >
              清空
            </button>
          </div>

          <!-- Adaptive Square 5x5 Grid (aspect-square fills panel width cleanly for finger taps) -->
          <div
            class="mx-auto grid w-full max-w-[320px] grid-cols-5 gap-1.5 rounded-none border border-[#181524] bg-[#FAFAFA] p-2"
            role="grid"
            aria-label="5乘5立體展開圖網格"
          >
            <template v-for="r in gridIndices" :key="r">
              <button
                v-for="c in gridIndices"
                :key="`${r}-${c}`"
                type="button"
                class="aspect-square w-full min-h-[44px] rounded-none border text-xs font-bold transition-colors cursor-pointer"
                :class="getNetCellClass(r, c)"
                :aria-label="`第 ${r + 1} 列第 ${c + 1} 欄`"
                @click="store.toggleNetCell(r, c)"
              >
                {{
                  overlappingCellSet.has(`${r},${c}`)
                    ? '重疊'
                    : selectedCellSet.has(`${r},${c}`)
                      ? '面'
                      : ''
                }}
              </button>
            </template>
          </div>

          <!-- Live Validation Feedback Card -->
          <div
            v-if="netValidation"
            class="rounded-none border p-3.5 text-xs leading-relaxed"
            :class="
              netValidation.isValid
                ? 'border-[#181524] bg-[#C9F2FF] text-[#181524]'
                : netValidation.reason === 'OVERLAPPING_NET'
                  ? 'border-[#BE185D] bg-[#FFB3DE] text-[#181524]'
                  : 'border-[#D4D4D8] bg-[#FAFAFA] text-[#181524]'
            "
          >
            <div class="font-bold">
              {{
                netValidation.isValid
                  ? '可無重疊折合成完整六面體'
                  : netValidation.reason === 'OVERLAPPING_NET'
                    ? '偵測到折合面片重疊'
                    : '尚未構成完整 6 面展開圖'
              }}
            </div>
            <p class="mt-1 text-xs leading-relaxed opacity-90">{{ netValidation.message }}</p>

            <div v-if="netValidation.coveredFaces.length > 0" class="mt-2.5 flex flex-wrap gap-1.5">
              <span
                v-for="face in netValidation.coveredFaces"
                :key="face"
                class="rounded-none border border-[#181524] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-bold text-[#181524]"
              >
                {{ faceLabels[face] }}
              </span>
            </div>
          </div>

          <!-- Connected 3D Fold / Flatten Action Bar -->
          <div
            class="grid grid-cols-2 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
          >
            <button
              type="button"
              class="min-h-[42px] bg-[#181524] text-xs font-bold text-[#FFFFFF] transition-opacity hover:opacity-90 cursor-pointer"
              @click="store.dispatchSceneActions([{ type: 'set_unfold', progress: 0, durationMs: 850 }])"
            >
              3D 摺疊檢核
            </button>
            <button
              type="button"
              class="min-h-[42px] bg-[#FFFFFF] text-xs font-bold text-[#181524] hover:bg-[#FAFAFA] cursor-pointer"
              @click="store.dispatchSceneActions([{ type: 'set_unfold', progress: 1, durationMs: 700 }])"
            >
              攤平檢視
            </button>
          </div>
        </div>
      </template>

      <!-- ==================== CYLINDER MODE ==================== -->
      <template v-else>
        <div class="space-y-4">
          <!-- Mobile Inline Cylinder Sliders & Camera Presets -->
          <div
            v-if="isMobileSheet"
            class="space-y-3 rounded-none border border-[#181524] bg-[#FAFAFA] p-3"
          >
            <div class="grid grid-cols-2 gap-3">
              <label class="flex flex-col">
                <div class="flex items-center justify-between text-xs font-bold">
                  <span class="text-[#52525B]">半徑 (r)</span>
                  <span class="tabular-nums text-[#181524]">{{ store.cylinderDimensions.radius }}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="8"
                  step="0.5"
                  :value="store.cylinderDimensions.radius"
                  aria-label="調整半徑 r"
                  class="dim-slider mt-1.5 h-8 w-full"
                  @input="onCylinderDimInput('radius', $event, false)"
                  @change="onCylinderDimInput('radius', $event, true)"
                />
              </label>

              <label class="flex flex-col">
                <div class="flex items-center justify-between text-xs font-bold">
                  <span class="text-[#52525B]">高 (h)</span>
                  <span class="tabular-nums text-[#181524]">{{ store.cylinderDimensions.height }}</span>
                </div>
                <input
                  type="range"
                  min="2"
                  max="15"
                  step="0.5"
                  :value="store.cylinderDimensions.height"
                  aria-label="調整高 h"
                  class="dim-slider mt-1.5 h-8 w-full"
                  @input="onCylinderDimInput('height', $event, false)"
                  @change="onCylinderDimInput('height', $event, true)"
                />
              </label>
            </div>

            <div class="grid grid-cols-2 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]">
              <button
                type="button"
                class="min-h-[40px] text-xs font-bold cursor-pointer"
                :class="
                  store.cylinderDimensions.arcFraction === 0.5
                    ? 'bg-[#D6B8FF] text-[#181524]'
                    : 'bg-[#FFFFFF] text-[#52525B]'
                "
                @click="store.updateCylinderDimension('arcFraction', 0.5, true)"
              >
                半圈 πr (0.5)
              </button>
              <button
                type="button"
                class="min-h-[40px] text-xs font-bold cursor-pointer"
                :class="
                  store.cylinderDimensions.arcFraction === 1.0
                    ? 'bg-[#D6B8FF] text-[#181524]'
                    : 'bg-[#FFFFFF] text-[#52525B]'
                "
                @click="store.updateCylinderDimension('arcFraction', 1.0, true)"
              >
                全圈 2πr (1.0)
              </button>
            </div>

            <div
              class="grid grid-cols-5 divide-x divide-[#181524] overflow-hidden rounded-none border border-[#181524]"
              role="group"
              aria-label="手機版視角切換"
            >
              <button
                v-for="preset in cameraPresets"
                :key="preset.id"
                type="button"
                class="min-h-[40px] text-xs font-bold cursor-pointer"
                :class="
                  store.cameraPreset === preset.id
                    ? 'bg-[#D6B8FF] text-[#181524]'
                    : 'bg-[#FFFFFF] text-[#52525B]'
                "
                @click="store.setCameraPresetDirect(preset.id)"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>

          <div class="flex items-center justify-between">
            <h2 class="text-xs font-bold text-[#181524]">圓柱側面 2D 展開圖</h2>
            <span class="font-mono text-[11px] font-bold text-[#71717A]">
              r = {{ store.cylinderDimensions.radius }} · h = {{ store.cylinderDimensions.height }}
            </span>
          </div>

          <!-- Sharp Right-Angle Flat Pastel 2D Unfolded Rectangle SVG -->
          <div
            v-if="cylinderSvgData && store.cylinderAnalysis"
            class="rounded-none border border-[#181524] bg-[#FAFAFA] p-3.5"
          >
            <svg
              :viewBox="`0 0 ${cylinderSvgData.viewW} ${cylinderSvgData.viewH}`"
              class="h-32 w-full"
              role="img"
              aria-label="圓柱側面展開長方形與最短路徑圖"
            >
              <rect
                :x="cylinderSvgData.padX"
                :y="cylinderSvgData.padY"
                :width="cylinderSvgData.innerW"
                :height="cylinderSvgData.innerH"
                fill="#A9C8FF"
                stroke="#181524"
                stroke-width="2"
                rx="0"
              />
              <line
                :x1="cylinderSvgData.midX"
                :y1="cylinderSvgData.padY"
                :x2="cylinderSvgData.midX"
                :y2="cylinderSvgData.padY + cylinderSvgData.innerH"
                stroke="#181524"
                stroke-opacity="0.4"
                stroke-dasharray="4 4"
                stroke-width="1.2"
              />
              <line
                :x1="cylinderSvgData.startX"
                :y1="cylinderSvgData.startY"
                :x2="cylinderSvgData.endX"
                :y2="cylinderSvgData.endY"
                stroke="#BE185D"
                stroke-width="3"
              />
              <rect
                :x="cylinderSvgData.startX - 5"
                :y="cylinderSvgData.startY - 5"
                width="10"
                height="10"
                rx="0"
                fill="#FFB3DE"
                stroke="#181524"
                stroke-width="2"
              />
              <rect
                :x="cylinderSvgData.endX - 5"
                :y="cylinderSvgData.endY - 5"
                width="10"
                height="10"
                rx="0"
                fill="#C9F2FF"
                stroke="#181524"
                stroke-width="2"
              />
              <text
                :x="cylinderSvgData.startX - 15"
                :y="cylinderSvgData.startY + 4"
                font-size="11"
                font-weight="800"
                fill="#181524"
              >
                A
              </text>
              <text
                :x="cylinderSvgData.endX + 10"
                :y="cylinderSvgData.endY + 4"
                font-size="11"
                font-weight="800"
                fill="#181524"
              >
                B
              </text>
              <text
                :x="cylinderSvgData.padX + cylinderSvgData.innerW / 2"
                :y="cylinderSvgData.viewH - 4"
                text-anchor="middle"
                font-size="10.5"
                font-weight="700"
                fill="#181524"
              >
                全寬 {{ cylinderSvgData.rectWLabel }}（水平股 {{ cylinderSvgData.arcLabel }}）
              </text>
              <text
                :x="cylinderSvgData.padX + cylinderSvgData.innerW + 6"
                :y="cylinderSvgData.padY + cylinderSvgData.innerH / 2 + 4"
                font-size="10.5"
                font-weight="700"
                fill="#181524"
              >
                {{ cylinderSvgData.heightLabel }}
              </text>
            </svg>
          </div>

          <!-- Exact vs π ≈ 3.14 Formula Cards -->
          <div v-if="store.cylinderAnalysis" class="space-y-2.5">
            <div class="rounded-none border border-[#181524] bg-[#C9F2FF] p-3.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-bold text-[#181524]">精確值（保留 π）</span>
                <span class="text-sm font-bold tabular-nums text-[#BE185D]">
                  ≈ {{ store.cylinderAnalysis.exactDistance.toFixed(2) }}
                </span>
              </div>
              <div class="mt-2 overflow-x-auto rounded-none border border-[#181524] bg-[#FFFFFF] px-3 py-2 text-xs">
                <MathFormula :latex="store.cylinderAnalysis.substitutedLatex" />
              </div>
            </div>

            <div class="rounded-none border border-[#D4D4D8] bg-[#FAFAFA] p-3.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-bold text-[#52525B]">估算值（以 π ≈ 3.14 計算）</span>
                <span class="text-sm font-bold tabular-nums text-[#181524]">
                  ≈ {{ store.cylinderAnalysis.approx314Distance.toFixed(2) }}
                </span>
              </div>
              <div class="mt-2 overflow-x-auto rounded-none border border-[#D4D4D8] bg-[#FFFFFF] px-3 py-2 text-xs">
                <MathFormula :latex="store.cylinderAnalysis.approx314Latex" />
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
