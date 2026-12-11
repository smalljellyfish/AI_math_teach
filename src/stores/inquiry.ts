import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  CameraPreset,
  ChallengeGenerateResponse,
  CoachRespondRequest,
  CoachRespondResponse,
  ConversationTurn,
  CuboidAnalysisResult,
  CuboidDimensions,
  CuboidPathId,
  CylinderAnalysisResult,
  CylinderDimensions,
  DifficultyLevel,
  HealthResponse,
  HintLevel,
  InquiryStage,
  LearningEvent,
  MisconceptionDiagnosis,
  NetCell,
  PathOverlayId,
  ReportShapeScope,
  ReportSummaryResponse,
  ResponseMeta,
  SceneAction,
  ShapeType,
  StudentAttempt,
} from '@/contracts/api'
import {
  analyzeGeometry,
  ApiClientError,
  checkHealth,
  generateChallenge,
  respondCoach,
  summarizeReport,
} from '@/services/apiClient'

export type ConnectionStatus = 'checking' | 'live' | 'mock' | 'offline'

export interface CoachChatMessage {
  id: string
  role: 'student' | 'coach'
  content: string
  guidingQuestion?: string
  misconception?: MisconceptionDiagnosis
  hintLevelUsed?: HintLevel
  spoilerGuarded?: boolean
  formulaHintLatex?: string
  sceneActions?: SceneAction[]
  meta?: ResponseMeta
  timestampMs: number
}

export interface NetPreset {
  id: string
  label: string
  description: string
  cells: NetCell[]
}

export const NET_PRESETS: NetPreset[] = [
  {
    id: 'cross_valid',
    label: '經典十字（合法）',
    description: '1-4-1 標準展開圖',
    cells: [
      { row: 0, col: 2 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 1, col: 3 },
      { row: 2, col: 2 },
      { row: 3, col: 2 },
    ],
  },
  {
    id: 'stairs_valid',
    label: '階梯展開（合法）',
    description: '2-2-2 階梯展開圖',
    cells: [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 2, col: 2 },
      { row: 2, col: 3 },
    ],
  },
  {
    id: 'overlap_demo',
    label: '2×2 區塊（重疊範例）',
    description: '用來觀察折合重疊面',
    cells: [
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 2, col: 1 },
      { row: 2, col: 2 },
      { row: 2, col: 3 },
      { row: 3, col: 2 },
    ],
  },
]

const DEFAULT_QUICK_REPLIES_CUBOID = [
  '幫我把長方體展開，比較三條路徑',
  '為什麼不能直接穿過盒子內部連直線？',
  '怎麼判斷哪一種展開方式最短？',
]

const DEFAULT_QUICK_REPLIES_CYLINDER = [
  '把圓柱側面展開成平面長方形看看',
  '終點在直徑正對側時，水平股為什麼是 πr？',
  '幫我檢查展開後的直角三角形兩股',
]

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export const useInquiryStore = defineStore('inquiry', () => {
  // Session & Backend status (serializable data only — NEVER store Three.js objects!)
  const sessionId = ref<string>(createId('session'))
  const startedAtMs = ref<number>(Date.now())
  const connectionStatus = ref<ConnectionStatus>('checking')
  const healthInfo = ref<HealthResponse | null>(null)
  const lastAiFallback = ref<boolean>(false)
  const lastAiModel = ref<string | null>(null)
  const isOfflineFallback = ref<boolean>(false)
  const apiError = ref<string | null>(null)

  // Core inquiry state
  const shape = ref<ShapeType>('cuboid')
  const stage = ref<InquiryStage>('observe_3d')
  const sync2DTab = ref<'dimensions' | 'net'>('dimensions')
  const shapesExplored = ref<Set<ShapeType>>(new Set(['cuboid']))

  // Geometry dimensions
  const cuboidDimensions = ref<CuboidDimensions>({
    length: 4,
    width: 3,
    height: 2,
  })
  const cylinderDimensions = ref<Required<CylinderDimensions>>({
    radius: 3,
    height: 8,
    arcFraction: 0.5,
  })

  // 2D 5x5 net grid cells (default valid T/cross net for immediate interactive exploration)
  const netCells = ref<NetCell[]>(
    NET_PRESETS[0] ? NET_PRESETS[0].cells.map((c) => ({ ...c })) : [],
  )

  // Backend deterministic analysis results
  const cuboidAnalysis = ref<CuboidAnalysisResult | null>(null)
  const cylinderAnalysis = ref<CylinderAnalysisResult | null>(null)
  const isAnalyzing = ref<boolean>(false)

  // 3D Scene pure state (synchronized with Scene3D.vue controller)
  const unfoldProgress = ref<number>(0)
  const activeUnfoldMode = ref<CuboidPathId | 'cylinder_lateral'>('front_top')
  const activePathOverlay = ref<PathOverlayId | undefined>('front_top')
  const comparedPathIds = ref<PathOverlayId[]>([])
  const cameraPreset = ref<CameraPreset>('isometric')
  const showDimensionLabels = ref<boolean>(true)

  // SceneAction command queue (Scene3D watches seq and plays batch sequentially)
  const sceneActionBatch = ref<SceneAction[]>([])
  const sceneActionSeq = ref<number>(0)
  const lastCoachSceneActions = ref<SceneAction[]>([])
  const lastExecutedActionsSummary = ref<string[]>([])

  // Challenge state
  const challengeDifficulty = ref<DifficultyLevel>('beginner')
  const activeChallenge = ref<ChallengeGenerateResponse | null>(null)
  const isGeneratingChallenge = ref<boolean>(false)
  const completedTaskSteps = ref<number[]>([])

  // AI Coach state
  const hintLevel = ref<HintLevel>(1)
  const isCoachThinking = ref<boolean>(false)
  const quickReplies = ref<string[]>([...DEFAULT_QUICK_REPLIES_CUBOID])
  const messages = ref<CoachChatMessage[]>([
    {
      id: createId('coach-welcome'),
      role: 'coach',
      content:
        '歡迎來到立體展開與最短路徑探究實驗室！你可以先拖曳左側的 3D 模型觀察起點 A 與終點 B，再試著拉動「展開進度」滑桿，看看立體攤平後會發生什麼變化。',
      guidingQuestion:
        '如果要從前左下角 A 沿著外表面走到後右上角 B，你猜想把哪兩個面攤平連成的直線會最短？',
      timestampMs: Date.now(),
    },
  ])

  // Student structured attempt draft
  const selectedAttemptPathId = ref<CuboidPathId | undefined>(undefined)
  const attemptNumericText = ref<string>('')
  const attemptFormulaText = ref<string>('')

  // Learning events & Report
  const events = ref<LearningEvent[]>([])
  const reportSummary = ref<ReportSummaryResponse | null>(null)
  const isReportOpen = ref<boolean>(false)
  const isLoadingReport = ref<boolean>(false)

  // Internal debounce timer
  let analyzeDebounceTimer: number | null = null

  // Derived getters
  const currentAnalysis = computed(() =>
    shape.value === 'cuboid' ? cuboidAnalysis.value : cylinderAnalysis.value,
  )

  const reportShapeScope = computed<ReportShapeScope>(() => {
    if (shapesExplored.value.size > 1) return 'mixed'
    return shape.value
  })

  const netFoldModeActive = computed(
    () => shape.value === 'cuboid' && (stage.value === 'select_net' || sync2DTab.value === 'net'),
  )

  // Helper: dispatch SceneActions to Scene3D controller (do not pre-jump unfoldProgress so tween runs smoothly)
  function dispatchSceneActions(actions: SceneAction[], saveForReplay = false) {
    if (actions.length === 0) return
    for (const action of actions) {
      if (action.type === 'compare_paths') {
        comparedPathIds.value = [...action.pathIds]
      } else if (action.type === 'show_path') {
        activePathOverlay.value = action.pathId
      } else if (action.type === 'highlight_net_cells') {
        if (shape.value === 'cuboid') {
          sync2DTab.value = 'net'
        }
      } else if (action.type === 'reset_view') {
        comparedPathIds.value = []
      }
    }

    if (saveForReplay) {
      lastCoachSceneActions.value = [...actions]
    }
    lastExecutedActionsSummary.value = actions.map(describeSceneAction)
    sceneActionBatch.value = [...actions]
    sceneActionSeq.value += 1
  }

  function replayLastCoachActions() {
    if (lastCoachSceneActions.value.length > 0) {
      dispatchSceneActions(lastCoachSceneActions.value, false)
    }
  }

  // 1. Check backend /health
  async function refreshHealth() {
    connectionStatus.value = 'checking'
    const res = await checkHealth()
    if (res.online && res.data) {
      healthInfo.value = res.data
      connectionStatus.value = res.data.aiMode === 'live' ? 'live' : 'mock'
      lastAiFallback.value = false
      lastAiModel.value = res.data.model
      isOfflineFallback.value = false
    } else {
      healthInfo.value = null
      connectionStatus.value = 'offline'
      isOfflineFallback.value = true
    }
  }

  // 2. Analyze geometry (deterministic backend truth)
  async function fetchGeometryAnalysis(includeNetCells = true) {
    isAnalyzing.value = true
    apiError.value = null
    try {
      if (shape.value === 'cuboid') {
        const res = await analyzeGeometry({
          shape: 'cuboid',
          dimensions: { ...cuboidDimensions.value },
          netCells:
            includeNetCells && netCells.value.length > 0
              ? netCells.value.map((c) => ({ ...c }))
              : undefined,
        })
        if (res.data.shape === 'cuboid') {
          cuboidAnalysis.value = res.data
        }
        if (res.offlineFallback) {
          isOfflineFallback.value = true
          connectionStatus.value = 'offline'
        } else if (connectionStatus.value === 'offline') {
          void refreshHealth()
        }
      } else {
        const res = await analyzeGeometry({
          shape: 'cylinder',
          dimensions: { ...cylinderDimensions.value },
        })
        if (res.data.shape === 'cylinder') {
          cylinderAnalysis.value = res.data
        }
        if (res.offlineFallback) {
          isOfflineFallback.value = true
          connectionStatus.value = 'offline'
        } else if (connectionStatus.value === 'offline') {
          void refreshHealth()
        }
      }
    } catch (err) {
      apiError.value = err instanceof ApiClientError ? err.message : '幾何分析請求失敗，請稍後再試。'
    } finally {
      isAnalyzing.value = false
    }
  }

  function scheduleGeometryAnalysis(delayMs = 150) {
    if (analyzeDebounceTimer !== null) {
      window.clearTimeout(analyzeDebounceTimer)
    }
    analyzeDebounceTimer = window.setTimeout(() => {
      analyzeDebounceTimer = null
      void fetchGeometryAnalysis(true)
    }, delayMs)
  }

  // Shape & stage switching
  function setShape(nextShape: ShapeType) {
    if (shape.value === nextShape) return
    shape.value = nextShape
    shapesExplored.value.add(nextShape)
    comparedPathIds.value = []
    selectedAttemptPathId.value = undefined
    attemptNumericText.value = ''
    attemptFormulaText.value = ''

    if (nextShape === 'cylinder') {
      sync2DTab.value = 'dimensions'
      activeUnfoldMode.value = 'cylinder_lateral'
      activePathOverlay.value =
        cylinderDimensions.value.arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full'
      quickReplies.value = [...DEFAULT_QUICK_REPLIES_CYLINDER]
      if (stage.value === 'select_net') {
        stage.value = 'unfold_compare'
      }
    } else {
      activeUnfoldMode.value = 'front_top'
      activePathOverlay.value = 'front_top'
      quickReplies.value = [...DEFAULT_QUICK_REPLIES_CUBOID]
    }

    dispatchSceneActions([
      { type: 'reset_view' },
      { type: 'select_unfold_mode', pathId: activeUnfoldMode.value },
      { type: 'set_unfold', progress: unfoldProgress.value, durationMs: 350 },
    ])
    void fetchGeometryAnalysis(true)
  }

  function setStage(nextStage: InquiryStage) {
    stage.value = nextStage
    if (nextStage === 'select_net' && shape.value === 'cuboid') {
      sync2DTab.value = 'net'
      void fetchGeometryAnalysis(true)
    } else if (nextStage === 'unfold_compare' || nextStage === 'calculate_path') {
      sync2DTab.value = 'dimensions'
    } else if (nextStage === 'reflect') {
      void openReportSummary()
    }
  }

  function setSync2DTab(tab: 'dimensions' | 'net') {
    sync2DTab.value = tab
    if (tab === 'net' && shape.value === 'cuboid') {
      void fetchGeometryAnalysis(true)
    }
  }

  // Dimension updates (instant 3D reactivity via store refs + debounced backend analysis)
  function updateCuboidDimension(key: keyof CuboidDimensions, value: number, immediateAnalyze = false) {
    const clamped = Math.max(1, Math.min(12, Math.round(value * 2) / 2))
    cuboidDimensions.value = {
      ...cuboidDimensions.value,
      [key]: clamped,
    }
    if (immediateAnalyze) {
      void fetchGeometryAnalysis(true)
    } else {
      scheduleGeometryAnalysis(150)
    }
  }

  function updateCylinderDimension(
    key: keyof Required<CylinderDimensions>,
    value: number,
    immediateAnalyze = false,
  ) {
    let nextVal = value
    if (key === 'arcFraction') {
      nextVal = value >= 0.75 ? 1.0 : 0.5
      activePathOverlay.value = nextVal === 0.5 ? 'cylinder_half' : 'cylinder_full'
    } else if (key === 'radius') {
      nextVal = Math.max(1, Math.min(8, Math.round(value * 2) / 2))
    } else {
      nextVal = Math.max(2, Math.min(15, Math.round(value * 2) / 2))
    }

    cylinderDimensions.value = {
      ...cylinderDimensions.value,
      [key]: nextVal,
    }
    if (immediateAnalyze) {
      void fetchGeometryAnalysis(false)
    } else {
      scheduleGeometryAnalysis(150)
    }
  }

  // 2D 5x5 Net cell toggling
  function toggleNetCell(row: number, col: number) {
    const idx = netCells.value.findIndex((c) => c.row === row && c.col === col)
    if (idx >= 0) {
      netCells.value = netCells.value.filter((_, i) => i !== idx)
    } else {
      if (netCells.value.length >= 6) return 
      netCells.value = [...netCells.value, { row, col }]
    }
    //netCells.value.push({ row, col })
    void fetchGeometryAnalysis(true)
  }

  function applyNetPreset(preset: NetPreset) {
    netCells.value = preset.cells.map((c) => ({ ...c }))
    sync2DTab.value = 'net'
    void fetchGeometryAnalysis(true)
  }

  function clearNetCells() {
    netCells.value = []
    void fetchGeometryAnalysis(true)
  }

  // Direct scene UI controls
  function selectCuboidPath(pathId: CuboidPathId) {
    activeUnfoldMode.value = pathId
    selectedAttemptPathId.value = pathId
    activePathOverlay.value = pathId
    comparedPathIds.value = []
    sync2DTab.value = 'dimensions'
    dispatchSceneActions([
      { type: 'select_unfold_mode', pathId },
      { type: 'show_path', pathId, style: 'solid', color: 'primary' },
    ])
  }

  function toggleCompareAllCuboidPaths() {
    if (shape.value !== 'cuboid') return
    if (comparedPathIds.value.length >= 3) {
      comparedPathIds.value = []
      const fallbackPath: CuboidPathId =
        activeUnfoldMode.value === 'cylinder_lateral' ? 'front_top' : activeUnfoldMode.value
      dispatchSceneActions([{ type: 'show_path', pathId: fallbackPath, style: 'solid', color: 'primary' }])
    } else {
      sync2DTab.value = 'dimensions'
      dispatchSceneActions([
        { type: 'set_unfold', progress: 1, durationMs: 700 },
        { type: 'compare_paths', pathIds: ['front_right', 'front_top', 'right_top'] },
      ])
    }
  }

  function setUnfoldProgressDirect(progress: number) {
    unfoldProgress.value = Math.max(0, Math.min(1, progress))
  }

  function setCameraPresetDirect(preset: CameraPreset) {
    cameraPreset.value = preset
    dispatchSceneActions([{ type: 'focus_camera', preset }])
  }

  function toggleDimensionLabelsDirect() {
    const next = !showDimensionLabels.value
    showDimensionLabels.value = next
    dispatchSceneActions([{ type: 'toggle_dimension_labels', visible: next }])
  }

  function resetSceneViewDirect() {
    dispatchSceneActions([{ type: 'reset_view' }])
  }

  // 3. Generate contextual literacy challenge
  async function requestNewChallenge(options?: {
    shape?: ShapeType
    difficulty?: DifficultyLevel
    targetMisconception?: LearningEvent['misconceptionCode']
  }) {
    const targetShape = options?.shape ?? shape.value
    const targetDifficulty = options?.difficulty ?? challengeDifficulty.value
    isGeneratingChallenge.value = true
    apiError.value = null

    try {
      const res = await generateChallenge({
        shape: targetShape,
        difficulty: targetDifficulty,
        targetMisconception: options?.targetMisconception,
      })

      if (res.offlineFallback) {
        isOfflineFallback.value = true
        connectionStatus.value = 'offline'
      } else {
        lastAiFallback.value = res.data.meta.fallbackUsed
        lastAiModel.value = res.data.meta.model
      }

      const challenge = res.data
      activeChallenge.value = challenge
      completedTaskSteps.value = []
      shape.value = challenge.shape
      shapesExplored.value.add(challenge.shape)
      stage.value = 'observe_3d'
      sync2DTab.value = 'dimensions'

      if (challenge.shape === 'cuboid') {
        cuboidDimensions.value = { ...challenge.dimensions }
        cuboidAnalysis.value = challenge.geometryAnalysis
        activeUnfoldMode.value = challenge.geometryAnalysis.optimalPathId
        quickReplies.value = [...DEFAULT_QUICK_REPLIES_CUBOID]
      } else {
        cylinderDimensions.value = { ...challenge.dimensions }
        cylinderAnalysis.value = challenge.geometryAnalysis
        activeUnfoldMode.value = 'cylinder_lateral'
        quickReplies.value = [...DEFAULT_QUICK_REPLIES_CYLINDER]
      }

      messages.value.push({
        id: createId('coach-challenge'),
        role: 'coach',
        content: `【新探究情境：${challenge.title}】\n${challenge.storyContext}`,
        guidingQuestion:
          challenge.inquiryTasks[0]?.prompt ??
          '先旋轉左側立體模型觀察起點與終點，說說你會怎麼展開這個立體？',
        sceneActions: challenge.initialSceneActions,
        meta: challenge.meta,
        timestampMs: Date.now(),
      })

      if (challenge.initialSceneActions.length > 0) {
        dispatchSceneActions(challenge.initialSceneActions, true)
      }
    } catch (err) {
      apiError.value = err instanceof ApiClientError ? err.message : '無法產生素養情境任務，請稍後再試。'
    } finally {
      isGeneratingChallenge.value = false
    }
  }

  function toggleTaskStep(step: number) {
    if (completedTaskSteps.value.includes(step)) {
      completedTaskSteps.value = completedTaskSteps.value.filter((s) => s !== step)
    } else {
      completedTaskSteps.value = [...completedTaskSteps.value, step]
    }
  }

  // 4. Send message to Socratic AI Coach
  async function sendCoachMessage(customMessage?: string) {
    const text = (customMessage ?? '').trim()
    if (!text || isCoachThinking.value) return

    apiError.value = null
    const parsedNumeric = attemptNumericText.value.trim()
      ? Number(attemptNumericText.value.trim())
      : undefined
    const validNumeric =
      parsedNumeric !== undefined && Number.isFinite(parsedNumeric) ? parsedNumeric : undefined

    const studentAttempt: StudentAttempt = {}
    if (shape.value === 'cuboid' && selectedAttemptPathId.value) {
      studentAttempt.selectedPathId = selectedAttemptPathId.value
    }
    if (validNumeric !== undefined) {
      studentAttempt.numericAnswer = validNumeric
    }
    if (attemptFormulaText.value.trim()) {
      studentAttempt.formulaText = attemptFormulaText.value.trim()
    }
    if (netFoldModeActive.value && netCells.value.length > 0) {
      studentAttempt.selectedNetCells = netCells.value.map((c) => ({ ...c }))
    }

    const hasAttempt = Object.keys(studentAttempt).length > 0

    // Snapshot conversation history BEFORE pushing the current student message
    const history: ConversationTurn[] = messages.value.slice(-10).map((m) => ({
      role: m.role,
      content: (m.guidingQuestion ? `${m.content}\n${m.guidingQuestion}` : m.content).slice(0, 990),
    }))

    messages.value.push({
      id: createId('student'),
      role: 'student',
      content: text,
      timestampMs: Date.now(),
    })

    const basePayload = {
      sessionId: sessionId.value,
      stage: stage.value,
      studentMessage: text,
      studentAttempt: hasAttempt ? studentAttempt : undefined,
      hintLevel: hintLevel.value,
      conversationHistory: history,
      sceneState: {
        unfoldProgress: unfoldProgress.value,
        activePathId: activePathOverlay.value,
        cameraPreset: cameraPreset.value,
      },
    }

    const request: CoachRespondRequest =
      shape.value === 'cuboid'
        ? {
            ...basePayload,
            shape: 'cuboid',
            dimensions: { ...cuboidDimensions.value },
          }
        : {
            ...basePayload,
            shape: 'cylinder',
            dimensions: { ...cylinderDimensions.value },
          }

    isCoachThinking.value = true
    try {
      const res = await respondCoach(request)
      if (res.offlineFallback) {
        isOfflineFallback.value = true
        connectionStatus.value = 'offline'
      } else {
        lastAiFallback.value = res.data.meta.fallbackUsed
        lastAiModel.value = res.data.meta.model
      }
      const coachData: CoachRespondResponse = res.data

      messages.value.push({
        id: createId('coach'),
        role: 'coach',
        content: coachData.reply,
        guidingQuestion: coachData.guidingQuestion,
        misconception: coachData.misconception,
        hintLevelUsed: coachData.hintLevelUsed,
        spoilerGuarded: coachData.spoilerGuarded,
        formulaHintLatex: coachData.formulaHintLatex,
        sceneActions: coachData.sceneActions,
        meta: coachData.meta,
        timestampMs: Date.now(),
      })

      if (coachData.quickReplies.length > 0) {
        quickReplies.value = [...coachData.quickReplies]
      }

      // Record deterministic LearningEvent for Stage 5 competency report
      events.value.push({
        stage: stage.value,
        shape: shape.value,
        selectedPathId: studentAttempt.selectedPathId,
        numericAnswer: studentAttempt.numericAnswer,
        misconceptionCode: coachData.misconception.code,
        hintLevelUsed: coachData.hintLevelUsed,
        isCorrect: coachData.misconception.code === 'NONE_CORRECT',
        timestampMs: Date.now(),
      })

      // Automatically drive the 3D scene via returned sceneActions
      if (coachData.sceneActions.length > 0) {
        dispatchSceneActions(coachData.sceneActions, true)
      }
    } catch (err) {
      apiError.value = err instanceof ApiClientError ? err.message : 'AI 教練暫時無法回應，請稍後再試。'
    } finally {
      isCoachThinking.value = false
    }
  }

  // 5. Open Stage 5 learning summary report
  async function openReportSummary() {
    isReportOpen.value = true
    isLoadingReport.value = true
    apiError.value = null
    try {
      const durationSeconds = Math.max(1, Math.round((Date.now() - startedAtMs.value) / 1000))
      const reportEvents: LearningEvent[] =
        events.value.length > 0
          ? events.value.map((e) => ({ ...e }))
          : [
              {
                stage: stage.value,
                shape: shape.value,
                misconceptionCode: 'EXPLORATION_IN_PROGRESS',
                hintLevelUsed: hintLevel.value,
                isCorrect: false,
                timestampMs: Date.now(),
              },
            ]
      const res = await summarizeReport({
        shape: reportShapeScope.value,
        durationSeconds,
        events: reportEvents,
      })
      if (res.offlineFallback) {
        isOfflineFallback.value = true
        connectionStatus.value = 'offline'
      } else {
        lastAiFallback.value = res.data.meta.fallbackUsed
        lastAiModel.value = res.data.meta.model
      }
      reportSummary.value = res.data
    } catch (err) {
      apiError.value = err instanceof ApiClientError ? err.message : '無法產生學習概念報告，請稍後再試。'
    } finally {
      isLoadingReport.value = false
    }
  }

  function closeReportModal() {
    isReportOpen.value = false
  }

  // Initialize workspace on app mount
  async function initializeWorkspace() {
    await Promise.all([refreshHealth(), fetchGeometryAnalysis(true)])
  }

  return {
    // State
    sessionId,
    connectionStatus,
    healthInfo,
    lastAiFallback,
    lastAiModel,
    isOfflineFallback,
    apiError,
    shape,
    stage,
    sync2DTab,
    cuboidDimensions,
    cylinderDimensions,
    netCells,
    cuboidAnalysis,
    cylinderAnalysis,
    currentAnalysis,
    isAnalyzing,
    unfoldProgress,
    activeUnfoldMode,
    activePathOverlay,
    comparedPathIds,
    cameraPreset,
    showDimensionLabels,
    sceneActionBatch,
    sceneActionSeq,
    lastCoachSceneActions,
    lastExecutedActionsSummary,
    challengeDifficulty,
    activeChallenge,
    isGeneratingChallenge,
    completedTaskSteps,
    hintLevel,
    isCoachThinking,
    quickReplies,
    messages,
    selectedAttemptPathId,
    attemptNumericText,
    attemptFormulaText,
    events,
    reportSummary,
    isReportOpen,
    isLoadingReport,
    netFoldModeActive,
    reportShapeScope,
    // Actions
    initializeWorkspace,
    refreshHealth,
    fetchGeometryAnalysis,
    scheduleGeometryAnalysis,
    setShape,
    setStage,
    setSync2DTab,
    updateCuboidDimension,
    updateCylinderDimension,
    toggleNetCell,
    applyNetPreset,
    clearNetCells,
    selectCuboidPath,
    toggleCompareAllCuboidPaths,
    setUnfoldProgressDirect,
    setCameraPresetDirect,
    toggleDimensionLabelsDirect,
    resetSceneViewDirect,
    dispatchSceneActions,
    replayLastCoachActions,
    requestNewChallenge,
    toggleTaskStep,
    sendCoachMessage,
    openReportSummary,
    closeReportModal,
  }
})

export function describeSceneAction(action: SceneAction): string {
  switch (action.type) {
    case 'set_unfold':
      return `展開進度 → ${Math.round(action.progress * 100)}%`
    case 'select_unfold_mode':
      return `切換展開方式（${action.pathId}）`
    case 'highlight_faces':
      return `標亮面片（${action.faces.join('、')}）`
    case 'highlight_edge':
      return `標亮摺痕／邊（${action.label ?? action.edge}）`
    case 'show_path':
      return `顯示路徑（${action.pathId}）`
    case 'compare_paths':
      return `並列比較 ${action.pathIds.length} 條路徑`
    case 'highlight_net_cells':
      return `標記 2D 展開圖格點（${action.status}）`
    case 'focus_camera':
      return `切換視角（${action.preset}）`
    case 'toggle_dimension_labels':
      return action.visible ? '顯示尺寸標註' : '隱藏尺寸標註'
    case 'reset_view':
      return '重設 3D 視角'
  }
}
