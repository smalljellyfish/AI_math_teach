/**
 * unfold-math-backend <-> Vue 3 + Three.js 共用 API 型別契約
 *
 * 【重要約定】
 * 1. 本檔案嚴格維持「零外部依賴」（不可 import zod、hono 或任何 Node 套件），
 *    前端組員可直接複製或引用本檔作為唯一型別來源。
 * 2. Three.js 右手座標系（Y-up）與立體幾何約定：
 *    - 長方體（cuboid）：length (L) 沿 X 軸、height (H) 沿 Y 軸、width (W) 沿 Z 軸。
 *      起點 A 位於前左下角 (0, 0, W)，終點 B 位於後右上角 (L, H, 0)。
 *      三條表面展開路徑：
 *        - front_right：兩股 (L + W, H)，共用摺痕為高 (H)，交點比例 crossingRatio = L / (L + W)
 *        - front_top  ：兩股 (L, H + W)，共用摺痕為長 (L)，交點比例 crossingRatio = H / (H + W)
 *        - right_top  ：兩股 (W, L + H)，共用摺痕為寬 (W)，交點比例 crossingRatio = H / (L + H)
 *    - 圓柱（cylinder）：半徑 radius (r)、高 height (h)，預設 arcFraction = 0.5（底面起點到頂面直徑對側，
 *      側面展開寬度為完整圓周 2πr，最短路徑水平股為半圓周 πr、垂直股為 h）。
 */

// ============================================================================
// 1. 基礎幾何與探究狀態列舉型別
// ============================================================================

export type ShapeType = 'cuboid' | 'cylinder';

export type ReportShapeScope = ShapeType | 'mixed';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced';

export type InquiryStage =
  | 'observe_3d'
  | 'select_net'
  | 'unfold_compare'
  | 'calculate_path'
  | 'reflect';

/**
 * 提示深度分級：
 * - 1：空間觀察引導（防爆雷）
 * - 2：展開與邊長對應引導（防爆雷）
 * - 3：畢氏定理公式支架（防爆雷，不揭露最終數值）
 * - 4：完成探究或已答對後之完整統整（可揭露最終數值與公式）
 */
export type HintLevel = 1 | 2 | 3 | 4;

export type CuboidPathId = 'front_right' | 'front_top' | 'right_top';

export type CylinderPathId = 'cylinder_half' | 'cylinder_full';

export type PathOverlayId =
  | CuboidPathId
  | CylinderPathId
  | 'interior_chord'
  | 'manhattan_edges';

export type FaceId =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'lateral'
  | 'top_cap'
  | 'bottom_cap';

export type EdgeId =
  | 'length_x'
  | 'height_y'
  | 'width_z'
  | 'front_right_crease'
  | 'front_top_crease'
  | 'right_top_crease'
  | 'cylinder_rim_top'
  | 'cylinder_rim_bottom'
  | 'cylinder_seam';

export type HighlightColor = 'primary' | 'warning' | 'success' | 'danger';

export type CameraPreset = 'isometric' | 'front' | 'top' | 'side' | 'net_2d';

export interface Point2D {
  x: number;
  y: number;
}

/** 2D 網格展開圖之單一方格座標（整數列、欄） */
export interface NetCell {
  row: number;
  col: number;
}

export interface CuboidDimensions {
  length: number;
  width: number;
  height: number;
}

export interface CylinderDimensions {
  radius: number;
  height: number;
  /** 沿圓周跨過的圓周比例；預設 0.5（直徑對側、半圓周 πr），1.0 代表繞行一圈 2πr */
  arcFraction?: number;
}

// ============================================================================
// 2. Three.js 3D 場景控制指令協議（SceneAction）
// ============================================================================

export type SceneAction =
  | {
      type: 'set_unfold';
      /** 0 = 完全折合 3D 立體，1 = 完全展開 2D 平面 */
      progress: number;
      durationMs?: number;
    }
  | {
      type: 'select_unfold_mode';
      pathId: CuboidPathId | 'cylinder_lateral';
    }
  | {
      type: 'highlight_faces';
      faces: FaceId[];
      color?: HighlightColor;
    }
  | {
      type: 'highlight_edge';
      edge: EdgeId;
      label?: string;
    }
  | {
      type: 'show_path';
      pathId: PathOverlayId;
      style?: 'solid' | 'dashed';
      color?: HighlightColor;
    }
  | {
      type: 'compare_paths';
      pathIds: PathOverlayId[];
    }
  | {
      type: 'highlight_net_cells';
      cells: NetCell[];
      status: 'valid' | 'overlap' | 'disconnected';
    }
  | {
      type: 'focus_camera';
      preset: CameraPreset;
    }
  | {
      type: 'toggle_dimension_labels';
      visible: boolean;
    }
  | {
      type: 'reset_view';
    };

// ============================================================================
// 3. 幾何分析 API：POST /api/geometry/analyze
// ============================================================================

export interface CuboidAnalyzeRequest {
  shape: 'cuboid';
  dimensions: CuboidDimensions;
  /** 選填：若傳入 2D 展開圖格點座標，後端將以 3D 折疊模擬檢核是否合法或重疊 */
  netCells?: NetCell[];
}

export interface CylinderAnalyzeRequest {
  shape: 'cylinder';
  dimensions: CylinderDimensions;
}

export type GeometryAnalyzeRequest = CuboidAnalyzeRequest | CylinderAnalyzeRequest;

export type NetValidationReason =
  | 'VALID'
  | 'INVALID_FACE_COUNT'
  | 'DISCONNECTED_NET'
  | 'OVERLAPPING_NET'
  | 'DUPLICATE_CELL';

export interface NetValidationResult {
  isValid: boolean;
  reason: NetValidationReason;
  faceCount: number;
  coveredFaces: FaceId[];
  overlappingCells: NetCell[];
  message: string;
}

export interface CuboidUnfoldPath {
  pathId: CuboidPathId;
  label: string;
  legA: number;
  legB: number;
  legAExpression: string;
  legBExpression: string;
  squaredDistance: number;
  distance: number;
  symbolicLatex: string;
  substitutedLatex: string;
  isOptimal: boolean;
  rank: 1 | 2 | 3;
  sharedEdgeAxis: 'length' | 'width' | 'height';
  traversedFaces: [FaceId, FaceId];
  equivalentFacePair: [FaceId, FaceId];
  /** 路徑跨越共用摺痕邊之正規化比例 (0..1) */
  crossingRatio: number;
  unfoldedStart2D: Point2D;
  unfoldedEnd2D: Point2D;
  creaseCrossing2D: Point2D;
}

export interface CuboidAnalysisResult {
  shape: 'cuboid';
  dimensions: CuboidDimensions;
  paths: CuboidUnfoldPath[];
  optimalPathId: CuboidPathId;
  /** 正方體或正四角柱可能有多條等長最佳展開，全部列於此陣列 */
  optimalPathIds: CuboidPathId[];
  hasTie: boolean;
  optimalDistance: number;
  optimalSquaredDistance: number;
  optimalLatex: string;
  generalRuleLatex: string;
  /** 穿過立體內部之空間對角線 √(L² + W² + H²)（供迷思比對） */
  spaceDiagonal: number;
  spaceDiagonalLatex: string;
  /** 沿稜邊行走距離 L + W + H（供迷思比對） */
  manhattanDistance: number;
  netValidation?: NetValidationResult;
}

export interface CylinderAnalysisResult {
  shape: 'cylinder';
  dimensions: Required<CylinderDimensions>;
  /** 完整底面圓周長 2πr */
  circumference: number;
  /** 目標跨弧長度（預設半圓周 πr） */
  arcLength: number;
  /** 以 π ≈ 3.14 估算之弧長 */
  arcLengthApprox314: number;
  exactSquaredDistance: number;
  exactDistance: number;
  /** 以 π ≈ 3.14 計算之表面最短路徑近似值 */
  approx314Distance: number;
  /** 常見迷思對照：誤用完整圓周長 2πr 之斜邊 √((2πr)² + h²) */
  fullCircumferenceDistance: number;
  /** 常見迷思對照：穿過圓柱內部直徑之弦長 √((2r)² + h²) */
  interiorChordDistance: number;
  /** 常見迷思對照：誤用半徑 r 之斜邊 √(r² + h²) */
  radiusLegDistance: number;
  /** 常見迷思對照：沿弧線加高 πr + h */
  manhattanDistance: number;
  symbolicLatex: string;
  substitutedLatex: string;
  approx314Latex: string;
  unfoldedRect: {
    width: number;
    height: number;
    startPoint2D: Point2D;
    endPoint2D: Point2D;
  };
}

export type GeometryAnalyzeResponse = CuboidAnalysisResult | CylinderAnalysisResult;

// ============================================================================
// 4. 確定性迷思診斷型別
// ============================================================================

export type MisconceptionCode =
  | 'NONE_CORRECT'
  | 'EXPLORATION_IN_PROGRESS'
  | 'CUBOID_SUBOPTIMAL_UNFOLD'
  | 'CUBOID_3D_SPACE_DIAGONAL'
  | 'CUBOID_MANHATTAN_EDGE_WALK'
  | 'CYLINDER_USED_FULL_CIRCUMFERENCE'
  | 'CYLINDER_USED_DIAMETER'
  | 'CYLINDER_USED_RADIUS'
  | 'CYLINDER_MANHATTAN_WALK'
  | 'FORGOT_SQUARE_ROOT'
  | 'NET_OVERLAPPING_FACES'
  | 'NET_INVALID_STRUCTURE'
  | 'ARITHMETIC_OR_ROUNDING_ERROR'
  | 'OFF_TOPIC_OR_INJECTION';

export type MisconceptionSeverity = 'none' | 'minor' | 'conceptual';

export interface MisconceptionDiagnosis {
  code: MisconceptionCode;
  severity: MisconceptionSeverity;
  detected: boolean;
  title: string;
  evidence: string;
  expectedConcept: string;
  recommendedSceneActions: SceneAction[];
}

// ============================================================================
// 5. 共用回應 Meta、健康檢查與錯誤格式
// ============================================================================

export type AiExecutionMode = 'live' | 'mock';

export interface ResponseMeta {
  mode: AiExecutionMode;
  fallbackUsed: boolean;
  model: string;
  latencyMs: number;
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'BAD_JSON'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

export interface HealthResponse {
  status: 'ok';
  service: 'unfold-math-backend';
  aiMode: AiExecutionMode;
  model: string;
  timestamp: string;
}

// ============================================================================
// 6. 蘇格拉底教練 API：POST /api/coach/respond
// ============================================================================

export interface ConversationTurn {
  role: 'student' | 'coach';
  content: string;
}

export interface StudentAttempt {
  selectedPathId?: CuboidPathId;
  numericAnswer?: number;
  formulaText?: string;
  selectedNetCells?: NetCell[];
}

export interface SceneStateSnapshot {
  unfoldProgress: number;
  activePathId?: PathOverlayId;
  cameraPreset?: CameraPreset;
}

export interface CoachRespondBaseRequest {
  sessionId?: string;
  stage: InquiryStage;
  studentMessage: string;
  studentAttempt?: StudentAttempt;
  hintLevel?: HintLevel;
  conversationHistory?: ConversationTurn[];
  sceneState?: SceneStateSnapshot;
}

export interface CuboidCoachRespondRequest extends CoachRespondBaseRequest {
  shape: 'cuboid';
  dimensions: CuboidDimensions;
}

export interface CylinderCoachRespondRequest extends CoachRespondBaseRequest {
  shape: 'cylinder';
  dimensions: CylinderDimensions;
}

export type CoachRespondRequest = CuboidCoachRespondRequest | CylinderCoachRespondRequest;

export interface CoachRespondResponse {
  reply: string;
  guidingQuestion: string;
  misconception: MisconceptionDiagnosis;
  hintLevelUsed: HintLevel;
  spoilerGuarded: boolean;
  formulaHintLatex?: string;
  sceneActions: SceneAction[];
  quickReplies: string[];
  meta: ResponseMeta;
}

// ============================================================================
// 7. 素養情境出題 API：POST /api/challenge/generate
// ============================================================================

export interface ChallengeGenerateRequest {
  shape: ShapeType;
  difficulty: DifficultyLevel;
  targetMisconception?: MisconceptionCode;
  themePreference?: string;
}

export interface InquiryTaskItem {
  step: number;
  prompt: string;
  expectedConcept: string;
}

export interface ChallengeGenerateBaseResponse {
  challengeId: string;
  title: string;
  storyContext: string;
  difficulty: DifficultyLevel;
  inquiryTasks: InquiryTaskItem[];
  initialSceneActions: SceneAction[];
  meta: ResponseMeta;
}

export interface CuboidChallengeGenerateResponse extends ChallengeGenerateBaseResponse {
  shape: 'cuboid';
  dimensions: CuboidDimensions;
  geometryAnalysis: CuboidAnalysisResult;
}

export interface CylinderChallengeGenerateResponse extends ChallengeGenerateBaseResponse {
  shape: 'cylinder';
  dimensions: Required<CylinderDimensions>;
  geometryAnalysis: CylinderAnalysisResult;
}

export type ChallengeGenerateResponse =
  | CuboidChallengeGenerateResponse
  | CylinderChallengeGenerateResponse;

// ============================================================================
// 8. 數學素養學習診斷報告 API：POST /api/report/summary
// ============================================================================

export interface LearningEvent {
  stage: InquiryStage;
  shape?: ShapeType;
  selectedPathId?: CuboidPathId;
  numericAnswer?: number;
  misconceptionCode: MisconceptionCode;
  hintLevelUsed: HintLevel;
  isCorrect: boolean;
  timestampMs?: number;
}

export interface ReportSummaryRequest {
  studentName?: string;
  shape: ReportShapeScope;
  durationSeconds?: number;
  events: LearningEvent[];
}

export interface CompetencyScores {
  /** 空間視覺與展開轉換 (0..100) */
  spatialVisualization: number;
  /** 展開策略與最佳路徑比較 (0..100) */
  strategyComparison: number;
  /** 畢氏定理建模與計算 (0..100) */
  pythagoreanModeling: number;
  /** 迷思修正與探究反思 (0..100) */
  selfCorrection: number;
}

export interface MisconceptionBreakdownItem {
  code: MisconceptionCode;
  count: number;
  overcome: boolean;
}

export interface ReportMetrics {
  totalAttempts: number;
  correctAttempts: number;
  accuracyRate: number;
  averageHintLevel: number;
  misconceptionBreakdown: MisconceptionBreakdownItem[];
  overcomeMisconceptions: MisconceptionCode[];
  competencyScores: CompetencyScores;
}

export interface NextChallengeRecommendation {
  shape: ShapeType;
  difficulty: DifficultyLevel;
  focusMisconception?: MisconceptionCode;
  reason: string;
}

export interface ReportSummaryResponse {
  metrics: ReportMetrics;
  headline: string;
  strengths: string[];
  growthAreas: string[];
  conceptualTakeaway: string;
  nextChallengeRecommendation: NextChallengeRecommendation;
  teacherNote: string;
  meta: ResponseMeta;
}
