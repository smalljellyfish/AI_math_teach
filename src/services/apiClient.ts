import type {
  ApiErrorCode,
  ApiErrorResponse,
  ChallengeGenerateRequest,
  ChallengeGenerateResponse,
  CoachRespondRequest,
  CoachRespondResponse,
  CuboidAnalysisResult,
  CuboidDimensions,
  CuboidPathId,
  CuboidUnfoldPath,
  CylinderAnalysisResult,
  CylinderDimensions,
  FaceId,
  GeometryAnalyzeRequest,
  GeometryAnalyzeResponse,
  HealthResponse,
  HintLevel,
  LearningEvent,
  MisconceptionBreakdownItem,
  MisconceptionCode,
  MisconceptionDiagnosis,
  NetCell,
  NetValidationResult,
  ReportSummaryRequest,
  ReportSummaryResponse,
  ResponseMeta,
  SceneAction,
} from '@/contracts/api'

export class ApiClientError extends Error {
  readonly code: ApiErrorCode
  readonly status: number
  readonly details?: unknown

  constructor(code: ApiErrorCode, message: string, status: number, details?: unknown) {
    super(message)
    this.name = 'ApiClientError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export interface ApiResult<T> {
  data: T
  offlineFallback: boolean
}

export interface HealthCheckResult {
  online: boolean
  data: HealthResponse | null
}

const REQUEST_TIMEOUT_MS = 18000
const HEALTH_TIMEOUT_MS = 4000
const EPSILON = 1e-6

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false
  }
  const err = (value as { error?: unknown }).error
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    'message' in err &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  )
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...init.headers,
      },
    })

    const rawText = await response.text()
    let parsed: unknown = null
    if (rawText) {
      try {
        parsed = JSON.parse(rawText)
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      if (isApiErrorResponse(parsed)) {
        throw new ApiClientError(
          parsed.error.code,
          parsed.error.message,
          response.status,
          parsed.error.details,
        )
      }
      throw new ApiClientError(
        response.status >= 500 ? 'INTERNAL_ERROR' : 'NOT_FOUND',
        `伺服器回應異常（HTTP ${response.status}）`,
        response.status,
      )
    }

    if (parsed === null) {
      throw new ApiClientError('BAD_JSON', '後端回應不是有效的 JSON 格式', response.status)
    }

    return parsed as T
  } finally {
    window.clearTimeout(timer)
  }
}

function shouldUseOfflineFallback(err: unknown): boolean {
  if (err instanceof ApiClientError) {
    // Only fall back when proxy cannot reach localhost:8787 (502/503/504) or dev proxy returns 500 ECONNREFUSED
    return err.status >= 502 || err.status === 500
  }
  // Network error or AbortError (backend not running)
  return true
}

// ============================================================================
// Public API Methods (Backend Single Source of Truth + Graceful Offline Demo)
// ============================================================================

export async function checkHealth(): Promise<HealthCheckResult> {
  try {
    const data = await fetchJsonWithTimeout<HealthResponse>(
      '/health',
      { method: 'GET' },
      HEALTH_TIMEOUT_MS,
    )
    return { online: true, data }
  } catch {
    return { online: false, data: null }
  }
}

export async function analyzeGeometry(
  payload: GeometryAnalyzeRequest,
): Promise<ApiResult<GeometryAnalyzeResponse>> {
  try {
    const data = await fetchJsonWithTimeout<GeometryAnalyzeResponse>(
      '/api/geometry/analyze',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      REQUEST_TIMEOUT_MS,
    )
    return { data, offlineFallback: false }
  } catch (err) {
    if (!shouldUseOfflineFallback(err)) {
      throw err
    }
    return {
      data: buildOfflineGeometryAnalysis(payload),
      offlineFallback: true,
    }
  }
}

export async function respondCoach(
  payload: CoachRespondRequest,
): Promise<ApiResult<CoachRespondResponse>> {
  try {
    const data = await fetchJsonWithTimeout<CoachRespondResponse>(
      '/api/coach/respond',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      REQUEST_TIMEOUT_MS,
    )
    return { data, offlineFallback: false }
  } catch (err) {
    if (!shouldUseOfflineFallback(err)) {
      throw err
    }
    return {
      data: buildOfflineCoachResponse(payload),
      offlineFallback: true,
    }
  }
}

export async function generateChallenge(
  payload: ChallengeGenerateRequest,
): Promise<ApiResult<ChallengeGenerateResponse>> {
  try {
    const data = await fetchJsonWithTimeout<ChallengeGenerateResponse>(
      '/api/challenge/generate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      REQUEST_TIMEOUT_MS,
    )
    return { data, offlineFallback: false }
  } catch (err) {
    if (!shouldUseOfflineFallback(err)) {
      throw err
    }
    return {
      data: buildOfflineChallenge(payload),
      offlineFallback: true,
    }
  }
}

export async function summarizeReport(
  payload: ReportSummaryRequest,
): Promise<ApiResult<ReportSummaryResponse>> {
  try {
    const data = await fetchJsonWithTimeout<ReportSummaryResponse>(
      '/api/report/summary',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      REQUEST_TIMEOUT_MS,
    )
    return { data, offlineFallback: false }
  } catch (err) {
    if (!shouldUseOfflineFallback(err)) {
      throw err
    }
    return {
      data: buildOfflineReport(payload),
      offlineFallback: true,
    }
  }
}

// ============================================================================
// Offline-Only Fallback Generators (Used ONLY when localhost:8787 is offline)
// Strictly conform to src/contracts/api.ts
// ============================================================================

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function makeOfflineMeta(): ResponseMeta {
  return {
    mode: 'mock',
    fallbackUsed: true,
    model: 'offline-demo-fallback',
    latencyMs: 0,
  }
}

interface Vec3Int {
  x: number
  y: number
  z: number
}

function negateVec(v: Vec3Int): Vec3Int {
  return { x: -v.x, y: -v.y, z: -v.z }
}

function normalToFaceId(n: Vec3Int): FaceId {
  if (n.y === -1) return 'bottom'
  if (n.y === 1) return 'top'
  if (n.z === 1) return 'front'
  if (n.z === -1) return 'back'
  if (n.x === 1) return 'right'
  return 'left'
}

function validateOfflineNet(cells: NetCell[]): NetValidationResult {
  const seenKey = new Set<string>()
  const duplicates: NetCell[] = []
  for (const c of cells) {
    const k = `${c.row},${c.col}`
    if (seenKey.has(k)) {
      duplicates.push(c)
    } else {
      seenKey.add(k)
    }
  }

  if (duplicates.length > 0) {
    return {
      isValid: false,
      reason: 'DUPLICATE_CELL',
      faceCount: cells.length,
      coveredFaces: [],
      overlappingCells: duplicates,
      message: '網格中出現重複座標，請調整方格位置。',
    }
  }

  if (cells.length !== 6) {
    return {
      isValid: false,
      reason: 'INVALID_FACE_COUNT',
      faceCount: cells.length,
      coveredFaces: [],
      overlappingCells: [],
      message: `立體盒子的展開圖需要剛好 6 個面，目前選取了 ${cells.length} 格。`,
    }
  }

  const first = cells[0]
  if (!first) {
    return {
      isValid: false,
      reason: 'INVALID_FACE_COUNT',
      faceCount: 0,
      coveredFaces: [],
      overlappingCells: [],
      message: '請先點選 6 個相連方格組成展開圖。',
    }
  }

  const cellMap = new Map<string, NetCell>()
  for (const c of cells) {
    cellMap.set(`${c.row},${c.col}`, c)
  }

  interface Frame {
    cell: NetCell
    normal: Vec3Int
    right: Vec3Int
    down: Vec3Int
  }

  const visited = new Set<string>()
  const faceToCells = new Map<FaceId, NetCell[]>()
  const queue: Frame[] = [
    {
      cell: first,
      normal: { x: 0, y: -1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      down: { x: 0, y: 0, z: 1 },
    },
  ]
  visited.add(`${first.row},${first.col}`)

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) break
    const face = normalToFaceId(current.normal)
    const bucket = faceToCells.get(face) ?? []
    bucket.push(current.cell)
    faceToCells.set(face, bucket)

    const neighbors: Array<{
      dr: number
      dc: number
      normal: Vec3Int
      right: Vec3Int
      down: Vec3Int
    }> = [
      {
        dr: 0,
        dc: 1,
        normal: current.right,
        right: negateVec(current.normal),
        down: current.down,
      },
      {
        dr: 0,
        dc: -1,
        normal: negateVec(current.right),
        right: current.normal,
        down: current.down,
      },
      {
        dr: 1,
        dc: 0,
        normal: current.down,
        right: current.right,
        down: negateVec(current.normal),
      },
      {
        dr: -1,
        dc: 0,
        normal: negateVec(current.down),
        right: current.right,
        down: current.normal,
      },
    ]

    for (const step of neighbors) {
      const nr = current.cell.row + step.dr
      const nc = current.cell.col + step.dc
      const key = `${nr},${nc}`
      const nextCell = cellMap.get(key)
      if (nextCell && !visited.has(key)) {
        visited.add(key)
        queue.push({
          cell: nextCell,
          normal: step.normal,
          right: step.right,
          down: step.down,
        })
      }
    }
  }

  const coveredFaces = Array.from(faceToCells.keys())
  if (visited.size !== cells.length) {
    return {
      isValid: false,
      reason: 'DISCONNECTED_NET',
      faceCount: cells.length,
      coveredFaces,
      overlappingCells: [],
      message: '這 6 個方格沒有全部相連，無法摺成完整的立體盒子喔！',
    }
  }

  const overlappingCells: NetCell[] = []
  for (const [, list] of faceToCells) {
    if (list.length > 1) {
      overlappingCells.push(...list)
    }
  }

  if (overlappingCells.length > 0) {
    return {
      isValid: false,
      reason: 'OVERLAPPING_NET',
      faceCount: cells.length,
      coveredFaces,
      overlappingCells,
      message: '摺起來時有兩個面撞在同一個位置重疊了！觀察橘紅色標記的方格，試著移動其中一格看看。',
    }
  }

  return {
    isValid: true,
    reason: 'VALID',
    faceCount: 6,
    coveredFaces,
    overlappingCells: [],
    message: '太棒了！這 6 個方格能無重疊地折合成完整六面體，試著拖動展開拉桿觀察立體折合！',
  }
}

function buildOfflineCuboidAnalysis(
  dimensions: CuboidDimensions,
  netCells?: NetCell[],
): CuboidAnalysisResult {
  const L = dimensions.length
  const W = dimensions.width
  const H = dimensions.height

  const rawPaths: Array<{
    pathId: CuboidPathId
    label: string
    legA: number
    legB: number
    legAExpression: string
    legBExpression: string
    symbolicLatex: string
    sharedEdgeAxis: 'length' | 'width' | 'height'
    traversedFaces: [FaceId, FaceId]
    equivalentFacePair: [FaceId, FaceId]
    crossingRatio: number
    creaseCrossing2D: { x: number; y: number }
  }> = [
    {
      pathId: 'front_right',
      label: '前表面 + 右側面（跨越「高 H」摺痕）',
      legA: L + W,
      legB: H,
      legAExpression: `${L} + ${W}`,
      legBExpression: `${H}`,
      symbolicLatex: '\\sqrt{(L+W)^2 + H^2}',
      sharedEdgeAxis: 'height',
      traversedFaces: ['front', 'right'],
      equivalentFacePair: ['left', 'back'],
      crossingRatio: round4(L / (L + W)),
      creaseCrossing2D: { x: L, y: round4((H * L) / (L + W)) },
    },
    {
      pathId: 'front_top',
      label: '前表面 + 頂面（跨越「長 L」摺痕）',
      legA: L,
      legB: H + W,
      legAExpression: `${L}`,
      legBExpression: `${H} + ${W}`,
      symbolicLatex: '\\sqrt{L^2 + (H+W)^2}',
      sharedEdgeAxis: 'length',
      traversedFaces: ['front', 'top'],
      equivalentFacePair: ['bottom', 'back'],
      crossingRatio: round4(H / (H + W)),
      creaseCrossing2D: { x: round4((L * H) / (H + W)), y: H },
    },
    {
      pathId: 'right_top',
      label: '左側面 + 頂面（跨越「寬 W」摺痕）',
      legA: W,
      legB: L + H,
      legAExpression: `${W}`,
      legBExpression: `${L} + ${H}`,
      symbolicLatex: '\\sqrt{W^2 + (L+H)^2}',
      sharedEdgeAxis: 'width',
      traversedFaces: ['left', 'top'],
      equivalentFacePair: ['bottom', 'right'],
      crossingRatio: round4(H / (L + H)),
      creaseCrossing2D: { x: round4((W * H) / (L + H)), y: H },
    },
  ]

  const computed = rawPaths.map((p) => {
    const squaredDistance = round4(p.legA * p.legA + p.legB * p.legB)
    const distance = round4(Math.sqrt(squaredDistance))
    return {
      ...p,
      squaredDistance,
      distance,
      substitutedLatex: `\\sqrt{(${p.legAExpression})^2 + (${p.legBExpression})^2} = \\sqrt{${squaredDistance}} \\approx ${round2(distance)}`,
    }
  })

  const minSq = Math.min(...computed.map((p) => p.squaredDistance))
  const sortedSq = [...new Set(computed.map((p) => p.squaredDistance))].sort((a, b) => a - b)

  const paths: CuboidUnfoldPath[] = computed.map((p) => {
    const isOptimal = Math.abs(p.squaredDistance - minSq) < EPSILON
    const rankIdx = sortedSq.findIndex((v) => Math.abs(v - p.squaredDistance) < EPSILON)
    const rank = (rankIdx >= 0 ? Math.min(3, rankIdx + 1) : 3) as 1 | 2 | 3
    return {
      pathId: p.pathId,
      label: p.label,
      legA: p.legA,
      legB: p.legB,
      legAExpression: p.legAExpression,
      legBExpression: p.legBExpression,
      squaredDistance: p.squaredDistance,
      distance: p.distance,
      symbolicLatex: p.symbolicLatex,
      substitutedLatex: p.substitutedLatex,
      isOptimal,
      rank,
      sharedEdgeAxis: p.sharedEdgeAxis,
      traversedFaces: p.traversedFaces,
      equivalentFacePair: p.equivalentFacePair,
      crossingRatio: p.crossingRatio,
      unfoldedStart2D: { x: 0, y: 0 },
      unfoldedEnd2D: { x: p.legA, y: p.legB },
      creaseCrossing2D: p.creaseCrossing2D,
    }
  })

  const optimalPaths = paths.filter((p) => p.isOptimal)
  const firstOptimal = optimalPaths[0] ?? paths[0]!
  const optimalPathIds = optimalPaths.map((p) => p.pathId)
  const spaceDiagonalSq = round4(L * L + W * W + H * H)
  const spaceDiagonal = round4(Math.sqrt(spaceDiagonalSq))

  return {
    shape: 'cuboid',
    dimensions: { length: L, width: W, height: H },
    paths,
    optimalPathId: firstOptimal.pathId,
    optimalPathIds,
    hasTie: optimalPathIds.length > 1,
    optimalDistance: firstOptimal.distance,
    optimalSquaredDistance: firstOptimal.squaredDistance,
    optimalLatex: firstOptimal.substitutedLatex,
    generalRuleLatex:
      'd_{\\min} = \\sqrt{(a + b)^2 + c^2},\\quad a \\le b \\le c',
    spaceDiagonal,
    spaceDiagonalLatex: `\\sqrt{${L}^2 + ${W}^2 + ${H}^2} = \\sqrt{${spaceDiagonalSq}} \\approx ${round2(spaceDiagonal)}`,
    manhattanDistance: round4(L + W + H),
    netValidation: netCells ? validateOfflineNet(netCells) : undefined,
  }
}

function buildOfflineCylinderAnalysis(dimensions: CylinderDimensions): CylinderAnalysisResult {
  const r = dimensions.radius
  const h = dimensions.height
  const arcFraction = dimensions.arcFraction ?? 0.5
  const circumference = round4(2 * Math.PI * r)
  const arcLength = round4(circumference * arcFraction)
  const arcLengthApprox314 = round4(2 * 3.14 * r * arcFraction)
  const exactSquaredDistance = round4(arcLength * arcLength + h * h)
  const exactDistance = round4(Math.sqrt(exactSquaredDistance))
  const approx314Distance = round4(Math.sqrt(arcLengthApprox314 * arcLengthApprox314 + h * h))
  const fullCircumferenceDistance = round4(Math.sqrt(circumference * circumference + h * h))
  const interiorChordDistance = round4(Math.sqrt(4 * r * r + h * h))
  const radiusLegDistance = round4(Math.sqrt(r * r + h * h))
  const manhattanDistance = round4(arcLength + h)
  const arcSym = arcFraction === 0.5 ? '\\pi r' : '2\\pi r'
  const arcSub = arcFraction === 0.5 ? `${r}\\pi` : `${2 * r}\\pi`

  return {
    shape: 'cylinder',
    dimensions: { radius: r, height: h, arcFraction },
    circumference,
    arcLength,
    arcLengthApprox314,
    exactSquaredDistance,
    exactDistance,
    approx314Distance,
    fullCircumferenceDistance,
    interiorChordDistance,
    radiusLegDistance,
    manhattanDistance,
    symbolicLatex: `\\sqrt{(${arcSym})^2 + h^2}`,
    substitutedLatex: `\\sqrt{(${arcSub})^2 + ${h}^2} \\approx ${round2(exactDistance)}`,
    approx314Latex: `\\sqrt{${round2(arcLengthApprox314)}^2 + ${h}^2} \\approx ${round2(approx314Distance)}`,
    unfoldedRect: {
      width: circumference,
      height: h,
      startPoint2D: { x: 0, y: 0 },
      endPoint2D: { x: arcLength, y: h },
    },
  }
}

function buildOfflineGeometryAnalysis(payload: GeometryAnalyzeRequest): GeometryAnalyzeResponse {
  if (payload.shape === 'cuboid') {
    return buildOfflineCuboidAnalysis(payload.dimensions, payload.netCells)
  }
  return buildOfflineCylinderAnalysis(payload.dimensions)
}

function buildOfflineCoachResponse(payload: CoachRespondRequest): CoachRespondResponse {
  const hintLevel: HintLevel = payload.hintLevel ?? 1
  const spoilerGuarded = hintLevel < 4

  if (payload.shape === 'cuboid') {
    const analysis = buildOfflineCuboidAnalysis(
      payload.dimensions,
      payload.studentAttempt?.selectedNetCells,
    )
    const { length: L, width: W, height: H } = payload.dimensions
    const numeric = payload.studentAttempt?.numericAnswer

    let code: MisconceptionCode = 'EXPLORATION_IN_PROGRESS'
    let title = '空間探究進行中'
    let evidence = '正在觀察立體展開與路徑對應關係。'
    let expectedConcept = '將相鄰兩面攤平為平面長方形後，兩點間以直線段最短。'
    let severity: MisconceptionDiagnosis['severity'] = 'none'
    let detected = false
    let sceneActions: SceneAction[] = [
      { type: 'select_unfold_mode', pathId: analysis.optimalPathId },
      { type: 'set_unfold', progress: 1, durationMs: 900 },
      { type: 'compare_paths', pathIds: ['front_right', 'front_top', 'right_top'] },
    ]

    if (payload.stage === 'select_net' && analysis.netValidation) {
      if (!analysis.netValidation.isValid) {
        code =
          analysis.netValidation.reason === 'OVERLAPPING_NET'
            ? 'NET_OVERLAPPING_FACES'
            : 'NET_INVALID_STRUCTURE'
        detected = true
        severity = 'conceptual'
        title =
          code === 'NET_OVERLAPPING_FACES' ? '展開圖面片重疊' : '展開圖結構未完整'
        evidence = analysis.netValidation.message
        expectedConcept = '合法的長方體展開圖必須由 6 個相連方格組成，且折合後對應 6 個互不重疊的面。'
        sceneActions = [
          {
            type: 'highlight_net_cells',
            cells:
              analysis.netValidation.overlappingCells.length > 0
                ? analysis.netValidation.overlappingCells
                : (payload.studentAttempt?.selectedNetCells ?? []),
            status: code === 'NET_OVERLAPPING_FACES' ? 'overlap' : 'disconnected',
          },
          { type: 'set_unfold', progress: 0.25, durationMs: 900 },
        ]
      } else {
        code = 'NONE_CORRECT'
        title = '合法展開圖驗證成功'
        evidence = '6 個方格完整覆蓋六個面且無重疊。'
        sceneActions = [
          {
            type: 'highlight_net_cells',
            cells: payload.studentAttempt?.selectedNetCells ?? [],
            status: 'valid',
          },
          { type: 'set_unfold', progress: 0, durationMs: 1000 },
        ]
      }
    } else if (numeric !== undefined && Number.isFinite(numeric)) {
      if (Math.abs(numeric - analysis.optimalDistance) < 0.15) {
        code = 'NONE_CORRECT'
        title = '最短表面路徑建模正確'
        evidence = `數值 ${numeric} 與最短表面路徑一致。`
        sceneActions = [
          { type: 'select_unfold_mode', pathId: analysis.optimalPathId },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'show_path', pathId: analysis.optimalPathId, style: 'solid', color: 'success' },
        ]
      } else if (Math.abs(numeric - analysis.spaceDiagonal) < 0.15) {
        code = 'CUBOID_3D_SPACE_DIAGONAL'
        detected = true
        severity = 'conceptual'
        title = '誤算為穿透內部的空間對角線'
        evidence = `輸入數值 ${numeric} 接近內部直線距離。`
        expectedConcept = '螞蟻只能沿著立體表面爬行，不能鑽進盒子內部，必須先展開成平面再連直線。'
        sceneActions = [
          { type: 'set_unfold', progress: 0, durationMs: 700 },
          { type: 'show_path', pathId: 'interior_chord', style: 'dashed', color: 'danger' },
          { type: 'focus_camera', preset: 'isometric' },
        ]
      } else if (Math.abs(numeric - analysis.manhattanDistance) < 0.15) {
        code = 'CUBOID_MANHATTAN_EDGE_WALK'
        detected = true
        severity = 'conceptual'
        title = '沿稜邊折線行走而非展開直線'
        evidence = `輸入數值 ${numeric} 接近三邊相加 L + W + H。`
        expectedConcept = '把相鄰面攤平後，斜線段比沿著兩股走 L + W + H 更短。'
        sceneActions = [
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'show_path', pathId: 'manhattan_edges', style: 'dashed', color: 'warning' },
          { type: 'show_path', pathId: analysis.optimalPathId, style: 'solid', color: 'success' },
        ]
      } else if (Math.abs(numeric - analysis.optimalSquaredDistance) < 0.2) {
        code = 'FORGOT_SQUARE_ROOT'
        detected = true
        severity = 'minor'
        title = '忘記取平方根'
        evidence = `輸入數值 ${numeric} 為兩股平方和。`
        expectedConcept = '畢氏定理求出的是斜邊平方，最後記得開根號得到距離。'
      } else {
        code = 'ARITHMETIC_OR_ROUNDING_ERROR'
        detected = true
        severity = 'minor'
        title = '邊長對應或計算可再核對'
        evidence = `目前嘗試數值為 ${numeric}。`
      }
    } else if (
      payload.studentAttempt?.selectedPathId &&
      !analysis.optimalPathIds.includes(payload.studentAttempt.selectedPathId)
    ) {
      code = 'CUBOID_SUBOPTIMAL_UNFOLD'
      detected = true
      severity = 'conceptual'
      title = '可比較其他展開方式'
      evidence = `選擇了 ${payload.studentAttempt.selectedPathId}，尚有更短的展開路徑。`
      expectedConcept = '將較短的兩個邊合併為同一股、保留最長邊單獨成一股時，平方和最小。'
      sceneActions = [
        { type: 'select_unfold_mode', pathId: payload.studentAttempt.selectedPathId },
        { type: 'set_unfold', progress: 1, durationMs: 800 },
        { type: 'compare_paths', pathIds: ['front_right', 'front_top', 'right_top'] },
      ]
    }

    const replyMap: Record<MisconceptionCode, string> = {
      NONE_CORRECT:
        '你的空間觀察與推理非常精準！已幫你在左側 3D 場景高亮對應的展開與路徑，方便再次核對邊長關係。',
      EXPLORATION_IN_PROGRESS:
        `目前長方體尺寸為長 ${L}、寬 ${W}、高 ${H}。試著把相鄰的兩個面攤平到同一個平面上，觀察起點 A 到終點 B 連成的直角三角形兩股各由哪些邊組成。`,
      CUBOID_3D_SPACE_DIAGONAL:
        '我看到你把 A 與 B 直接從盒子內部相連了！虛線標示的就是穿過內部的路徑，但這次的探索限制只能沿著外表面前進喔。',
      CUBOID_MANHATTAN_EDGE_WALK:
        '沿著稜邊走確實能到達 B，但把兩個面攤平成一個大長方形後，看看斜著連過去的直線與原本折線有什麼差別？',
      CUBOID_SUBOPTIMAL_UNFOLD:
        '這也是一條合法的表面展開路徑！我把三種展開方式同時顯示在左側，試著比較它們展開後兩股的長短差異。',
      FORGOT_SQUARE_ROOT:
        '你的兩股加總和平方和方向完全正確，只差最後一步：畢氏定理求出的 c² 要怎麼變回斜邊長度 c 呢？',
      NET_OVERLAPPING_FACES:
        '折起來時有兩個面重疊在同一個位置了！我已將衝突的方格用橘紅色標示，試著把其中一格移到還沒被覆蓋的側邊。',
      NET_INVALID_STRUCTURE:
        '目前的方格數量或相連方式還無法圍成完整的 6 個面，試著讓 6 格彼此相鄰再觀察 3D 摺疊。',
      ARITHMETIC_OR_ROUNDING_ERROR:
        '想法很接近了！我們先回到展開後的平面，再核對一次直角三角形的水平股與垂直股分別是多少。',
      CYLINDER_USED_FULL_CIRCUMFERENCE: '',
      CYLINDER_USED_DIAMETER: '',
      CYLINDER_USED_RADIUS: '',
      CYLINDER_MANHATTAN_WALK: '',
      OFF_TOPIC_OR_INJECTION: '我們先聚焦在這個立體展開與最短路徑的空間探究上吧！',
    }

    const questionMap: Record<HintLevel, string> = {
      1: '如果把前面與頂面攤平，原本長方體的「寬 W」會接在哪一條邊的延伸方向上？',
      2: `觀察長 ${L}、寬 ${W}、高 ${H} 三個數字：把哪兩個較短的邊相加成一股，能讓兩股平方和最小？`,
      3: '把攤平後的兩股長度代入直角三角形的畢氏定理，算式會長成什麼樣子？',
      4: '現在你能用一句話歸納出「任何長方體找最短表面展開方式」的通用規律嗎？',
    }

    const formulaHintLatex =
      hintLevel >= 4
        ? analysis.optimalLatex
        : hintLevel === 3
          ? 'd = \\sqrt{(\\text{股}_1)^2 + (\\text{股}_2)^2}'
          : undefined

    return {
      reply: replyMap[code] || replyMap.EXPLORATION_IN_PROGRESS,
      guidingQuestion: questionMap[hintLevel],
      misconception: {
        code,
        severity,
        detected,
        title,
        evidence,
        expectedConcept,
        recommendedSceneActions: sceneActions,
      },
      hintLevelUsed: hintLevel,
      spoilerGuarded,
      formulaHintLatex,
      sceneActions,
      quickReplies: [
        '幫我攤平比較三條路徑',
        '為什麼不能直接穿過盒子內部？',
        '展開後的兩股分別對應哪幾條邊？',
      ],
      meta: makeOfflineMeta(),
    }
  }

  // Cylinder offline fallback
  const analysis = buildOfflineCylinderAnalysis(payload.dimensions)
  const { radius: r, height: h, arcFraction } = analysis.dimensions
  const numeric = payload.studentAttempt?.numericAnswer

  let code: MisconceptionCode = 'EXPLORATION_IN_PROGRESS'
  let title = '圓柱側面展開探究中'
  let detected = false
  let severity: MisconceptionDiagnosis['severity'] = 'none'
  let expectedConcept = '圓柱側面展開為寬 2πr、高 h 的長方形；走到直徑對側時水平只跨越半圓周 πr。'
  let sceneActions: SceneAction[] = [
    { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
    { type: 'set_unfold', progress: 1, durationMs: 900 },
    {
      type: 'show_path',
      pathId: arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full',
      style: 'solid',
      color: 'primary',
    },
  ]

  if (numeric !== undefined && Number.isFinite(numeric)) {
    if (
      Math.abs(numeric - analysis.exactDistance) < 0.2 ||
      Math.abs(numeric - analysis.approx314Distance) < 0.2
    ) {
      code = 'NONE_CORRECT'
      title = '圓柱表面最短路徑正確'
      sceneActions = [
        { type: 'set_unfold', progress: 1, durationMs: 800 },
        {
          type: 'show_path',
          pathId: arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full',
          style: 'solid',
          color: 'success',
        },
      ]
    } else if (Math.abs(numeric - analysis.fullCircumferenceDistance) < 0.25) {
      code = 'CYLINDER_USED_FULL_CIRCUMFERENCE'
      detected = true
      severity = 'conceptual'
      title = '水平股誤用完整圓周 2πr'
      expectedConcept = '目的地在直徑對側時，只需要繞過圓周的一半（πr），而不是整圈 2πr。'
    } else if (Math.abs(numeric - analysis.interiorChordDistance) < 0.25) {
      code = 'CYLINDER_USED_DIAMETER'
      detected = true
      severity = 'conceptual'
      title = '誤用直徑 2r 穿過圓柱內部'
      expectedConcept = '沿曲面展開後，水平距離是圓弧長而非穿過圓心的直徑。'
      sceneActions = [
        { type: 'set_unfold', progress: 0, durationMs: 700 },
        { type: 'show_path', pathId: 'interior_chord', style: 'dashed', color: 'danger' },
      ]
    } else if (Math.abs(numeric - analysis.radiusLegDistance) < 0.25) {
      code = 'CYLINDER_USED_RADIUS'
      detected = true
      severity = 'conceptual'
      title = '水平股誤用半徑 r'
    }
  }

  return {
    reply:
      code === 'NONE_CORRECT'
        ? `太棒了！你準確對應了展開後長方形的水平弧長與高 ${h}，順利求出曲面最短距離。`
        : code === 'CYLINDER_USED_FULL_CIRCUMFERENCE'
          ? '很敏銳地算出了整圈圓周 2πr！但試著看左側展開長方形：終點 B 在底面起點 A 的正對面，它落在長方形寬度的哪個位置呢？'
          : `把半徑 ${r}、高 ${h} 的圓柱側面剪開攤平，會得到一個長方形。先看看長方形的整條底邊有多長，再觀察終點落在底邊的幾分之幾！`,
    guidingQuestion:
      arcFraction === 0.5
        ? '當終點位於底面起點的「直徑正對側」時，展開成平面長方形後，水平方向走了整圈圓周的幾分之幾？'
        : '若路徑要完整繞圓柱一圈再到達頂端，展開後的水平股應該等於哪個長度？',
    misconception: {
      code,
      severity,
      detected,
      title,
      evidence: detected ? `依據輸入數值 ${numeric} 進行比對。` : '持續觀察圓柱側面展開圖。',
      expectedConcept,
      recommendedSceneActions: sceneActions,
    },
    hintLevelUsed: hintLevel,
    spoilerGuarded,
    formulaHintLatex:
      hintLevel >= 4
        ? analysis.substitutedLatex
        : hintLevel === 3
          ? analysis.symbolicLatex
          : undefined,
    sceneActions,
    quickReplies: [
      '把圓柱側面展開成平面看看',
      '為什麼水平股是 πr 而不是 2πr？',
      '如果用 π ≈ 3.14 該怎麼列式？',
    ],
    meta: makeOfflineMeta(),
  }
}

function buildOfflineChallenge(payload: ChallengeGenerateRequest): ChallengeGenerateResponse {
  const timestamp = Date.now()
  if (payload.shape === 'cuboid') {
    const dimByDifficulty: Record<ChallengeGenerateRequest['difficulty'], CuboidDimensions> = {
      beginner: { length: 4, width: 3, height: 2 },
      intermediate: { length: 6, width: 4, height: 3 },
      advanced: { length: 5, width: 5, height: 2 },
    }
    const dimensions = dimByDifficulty[payload.difficulty]
    const analysis = buildOfflineCuboidAnalysis(dimensions)
    return {
      challengeId: `offline-cuboid-${timestamp}`,
      shape: 'cuboid',
      title:
        payload.difficulty === 'advanced'
          ? '正四角柱展櫃的等長雙路徑探究'
          : '智慧倉儲機器人的包裝盒表面巡檢',
      storyContext: `物流中心有一個長 ${dimensions.length} 公尺、寬 ${dimensions.width} 公尺、高 ${dimensions.height} 公尺的透明展示盒。一隻微型巡檢機器人要從前左下角 A 點沿著外表面爬行到後右上角 B 點，請透過展開圖找出它該跨越哪一條摺痕才能走出最短距離！`,
      difficulty: payload.difficulty,
      dimensions,
      geometryAnalysis: analysis,
      inquiryTasks: [
        {
          step: 1,
          prompt: '旋轉 3D 立體模型，標認起點 A 與終點 B 所在的面與相鄰稜邊。',
          expectedConcept: '確認表面爬行不能穿透立體內部。',
        },
        {
          step: 2,
          prompt: '拖動展開進度滑桿，切換三種展開方式並比較展開後的直角三角形兩股。',
          expectedConcept: '理解不同展開會改變兩股組合方式。',
        },
        {
          step: 3,
          prompt: '運用畢氏定理建立最短路徑算式，並與 AI 教練討論你的發現。',
          expectedConcept: '歸納將較短兩邊合併成一股可使斜邊最短。',
        },
      ],
      initialSceneActions: [
        { type: 'reset_view' },
        { type: 'toggle_dimension_labels', visible: true },
        { type: 'select_unfold_mode', pathId: 'front_right' },
        { type: 'set_unfold', progress: 0, durationMs: 600 },
        { type: 'focus_camera', preset: 'isometric' },
      ],
      meta: makeOfflineMeta(),
    }
  }

  const cylByDifficulty: Record<ChallengeGenerateRequest['difficulty'], Required<CylinderDimensions>> = {
    beginner: { radius: 3, height: 8, arcFraction: 0.5 },
    intermediate: { radius: 4, height: 10, arcFraction: 0.5 },
    advanced: { radius: 2, height: 9, arcFraction: 1.0 },
  }
  const dimensions = cylByDifficulty[payload.difficulty]
  const analysis = buildOfflineCylinderAnalysis(dimensions)
  return {
    challengeId: `offline-cylinder-${timestamp}`,
    shape: 'cylinder',
    title:
      dimensions.arcFraction === 1.0
        ? '校園藝術柱的螺旋彩帶環繞設計'
        : '環保水塔外牆的最短維修管線',
    storyContext: `校慶裝置藝術是一座半徑 ${dimensions.radius} 公尺、高 ${dimensions.height} 公尺的圓柱燈塔。設計師要從底面邊緣 A 點沿著圓柱外表面拉一條 LED 燈條到頂面${dimensions.arcFraction === 0.5 ? '直徑正對側' : '繞行一整圈後的正上方'} B 點，請展開側面找出最短燈條長度！`,
    difficulty: payload.difficulty,
    dimensions,
    geometryAnalysis: analysis,
    inquiryTasks: [
      {
        step: 1,
        prompt: '觀察 3D 圓柱上的 A、B 兩點位置，先猜測側面展開後的形狀。',
        expectedConcept: '圓柱側面展開為寬 2πr、高 h 的長方形。',
      },
      {
        step: 2,
        prompt: '展開圓柱側面，對照 2D 展開圖確認終點落在長方形寬度的位置。',
        expectedConcept: '區分半圓周 πr、全圓周 2πr 與直徑 2r。',
      },
      {
        step: 3,
        prompt: '列出畢氏定理算式，比較精確值與 π ≈ 3.14 估算值。',
        expectedConcept: '完成曲面展開與畢氏定理的整合建模。',
      },
    ],
    initialSceneActions: [
      { type: 'reset_view' },
      { type: 'toggle_dimension_labels', visible: true },
      { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
      { type: 'set_unfold', progress: 0, durationMs: 600 },
      { type: 'focus_camera', preset: 'isometric' },
    ],
    meta: makeOfflineMeta(),
  }
}

function buildOfflineReport(payload: ReportSummaryRequest): ReportSummaryResponse {
  const events: LearningEvent[] = payload.events
  const totalAttempts = events.length
  const correctAttempts = events.filter((e) => e.isCorrect).length
  const accuracyRate = totalAttempts > 0 ? round4(correctAttempts / totalAttempts) : 0
  const averageHintLevel =
    totalAttempts > 0
      ? round2(events.reduce((sum, e) => sum + e.hintLevelUsed, 0) / totalAttempts)
      : 1

  const countMap = new Map<MisconceptionCode, { count: number; lastIdx: number }>()
  events.forEach((ev, idx) => {
    if (ev.misconceptionCode !== 'NONE_CORRECT' && ev.misconceptionCode !== 'EXPLORATION_IN_PROGRESS') {
      const prev = countMap.get(ev.misconceptionCode)
      countMap.set(ev.misconceptionCode, { count: (prev?.count ?? 0) + 1, lastIdx: idx })
    }
  })

  const lastCorrectIdx = events.reduce((acc, ev, idx) => (ev.isCorrect ? idx : acc), -1)
  const misconceptionBreakdown: MisconceptionBreakdownItem[] = []
  const overcomeMisconceptions: MisconceptionCode[] = []

  for (const [code, info] of countMap) {
    const overcome = lastCorrectIdx > info.lastIdx
    misconceptionBreakdown.push({ code, count: info.count, overcome })
    if (overcome) {
      overcomeMisconceptions.push(code)
    }
  }

  const baseScore = totalAttempts === 0 ? 72 : Math.round(55 + accuracyRate * 40)
  const clampScore = (v: number) => Math.max(40, Math.min(100, Math.round(v)))

  return {
    metrics: {
      totalAttempts,
      correctAttempts,
      accuracyRate,
      averageHintLevel,
      misconceptionBreakdown,
      overcomeMisconceptions,
      competencyScores: {
        spatialVisualization: clampScore(baseScore + 6),
        strategyComparison: clampScore(baseScore + (events.some((e) => e.stage === 'unfold_compare') ? 8 : 0)),
        pythagoreanModeling: clampScore(baseScore + (correctAttempts > 0 ? 5 : -5)),
        selfCorrection: clampScore(68 + overcomeMisconceptions.length * 12),
      },
    },
    headline:
      correctAttempts > 0
        ? '成功將 3D 立體展開為 2D 平面並建立最短路徑模型！'
        : '完成立體展開的初步空間探究，已建立平面轉換直覺！',
    strengths: [
      '能透過 3D 旋轉與展開進度拉桿觀察立體與平面的對應關係。',
      '主動與蘇格拉底教練對話，逐步釐清展開後的兩股邊長來源。',
    ],
    growthAreas: [
      '可多嘗試不同長寬高比例（如正方體或正四角柱），觀察多條路徑平手時的對稱性質。',
      '列畢氏定理算式前，先口頭確認哪兩條邊共線相加、哪一條邊作為摺痕。',
    ],
    conceptualTakeaway:
      '立體表面最短路徑的核心策略是「先展開成平面，再連直線段」。長方體應讓較短兩邊相加成一股以縮小平方和；圓柱則依終點所跨弧長（如半圓周 πr）與高 h 構成直角三角形。',
    nextChallengeRecommendation: {
      shape: payload.shape === 'cylinder' ? 'cuboid' : 'cylinder',
      difficulty: correctAttempts >= 2 ? 'intermediate' : 'beginner',
      reason:
        payload.shape === 'cylinder'
          ? '轉換回長方體挑戰不同長寬高比例與多路徑平手情境，深化展開策略比較。'
          : '挑戰圓柱側面展開，將平面展開思維遷移至曲面弧長（πr 與 2πr）建模！',
    },
    teacherNote:
      '本報告由離線展示模式彙整；啟動本地 unfold-math-backend（http://localhost:8787）後，將由後端確定性診斷引擎與 Gemini AI 產出完整個人化回饋與教學建議。',
    meta: makeOfflineMeta(),
  }
}
