import { z } from 'zod';
import type {
  ApiErrorResponse,
  ChallengeGenerateRequest,
  ChallengeGenerateResponse,
  CoachRespondRequest,
  CoachRespondResponse,
  GeometryAnalyzeRequest,
  GeometryAnalyzeResponse,
  HealthResponse,
  MisconceptionDiagnosis,
  ReportSummaryRequest,
  ReportSummaryResponse,
  SceneAction,
} from '../../contracts/api.js';

// ============================================================================
// 基礎列舉與幾何 Schema
// ============================================================================

export const ShapeTypeSchema = z.enum(['cuboid', 'cylinder']);
export const ReportShapeScopeSchema = z.enum(['cuboid', 'cylinder', 'mixed']);
export const DifficultyLevelSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export const InquiryStageSchema = z.enum([
  'observe_3d',
  'select_net',
  'unfold_compare',
  'calculate_path',
  'reflect',
]);

export const HintLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

export const CuboidPathIdSchema = z.enum(['front_right', 'front_top', 'right_top']);
export const CylinderPathIdSchema = z.enum(['cylinder_half', 'cylinder_full']);
export const PathOverlayIdSchema = z.enum([
  'front_right',
  'front_top',
  'right_top',
  'cylinder_half',
  'cylinder_full',
  'interior_chord',
  'manhattan_edges',
]);

export const FaceIdSchema = z.enum([
  'front',
  'back',
  'left',
  'right',
  'top',
  'bottom',
  'lateral',
  'top_cap',
  'bottom_cap',
]);

export const EdgeIdSchema = z.enum([
  'length_x',
  'height_y',
  'width_z',
  'front_right_crease',
  'front_top_crease',
  'right_top_crease',
  'cylinder_rim_top',
  'cylinder_rim_bottom',
  'cylinder_seam',
]);

export const HighlightColorSchema = z.enum(['primary', 'warning', 'success', 'danger']);
export const CameraPresetSchema = z.enum(['isometric', 'front', 'top', 'side', 'net_2d']);

export const Point2DSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const NetCellSchema = z.object({
  row: z.number().int().min(-20).max(20),
  col: z.number().int().min(-20).max(20),
});

const PositiveDimensionSchema = z
  .number()
  .finite()
  .gt(0, '邊長或半徑必須大於 0')
  .lte(1000, '尺寸數值不得超過 1000');

export const CuboidDimensionsSchema = z.object({
  length: PositiveDimensionSchema,
  width: PositiveDimensionSchema,
  height: PositiveDimensionSchema,
});

export const CylinderDimensionsSchema = z.object({
  radius: PositiveDimensionSchema,
  height: PositiveDimensionSchema,
  arcFraction: z.number().finite().gt(0).lte(5).optional(),
});

export const RequiredCylinderDimensionsSchema = z.object({
  radius: PositiveDimensionSchema,
  height: PositiveDimensionSchema,
  arcFraction: z.number().finite().gt(0).lte(5),
});

// ============================================================================
// SceneAction Discriminated Union Schema
// ============================================================================

export const SceneActionSchema: z.ZodType<SceneAction> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('set_unfold'),
    progress: z.number().finite().min(0).max(1),
    durationMs: z.number().int().min(100).max(10000).optional(),
  }),
  z.object({
    type: z.literal('select_unfold_mode'),
    pathId: z.enum(['front_right', 'front_top', 'right_top', 'cylinder_lateral']),
  }),
  z.object({
    type: z.literal('highlight_faces'),
    faces: z.array(FaceIdSchema).min(1).max(6),
    color: HighlightColorSchema.optional(),
  }),
  z.object({
    type: z.literal('highlight_edge'),
    edge: EdgeIdSchema,
    label: z.string().max(60).optional(),
  }),
  z.object({
    type: z.literal('show_path'),
    pathId: PathOverlayIdSchema,
    style: z.enum(['solid', 'dashed']).optional(),
    color: HighlightColorSchema.optional(),
  }),
  z.object({
    type: z.literal('compare_paths'),
    pathIds: z.array(PathOverlayIdSchema).min(1).max(4),
  }),
  z.object({
    type: z.literal('highlight_net_cells'),
    cells: z.array(NetCellSchema).max(20),
    status: z.enum(['valid', 'overlap', 'disconnected']),
  }),
  z.object({
    type: z.literal('focus_camera'),
    preset: CameraPresetSchema,
  }),
  z.object({
    type: z.literal('toggle_dimension_labels'),
    visible: z.boolean(),
  }),
  z.object({
    type: z.literal('reset_view'),
  }),
]);

// ============================================================================
// Misconception & Common Response Meta Schemas
// ============================================================================

export const MisconceptionCodeSchema = z.enum([
  'NONE_CORRECT',
  'EXPLORATION_IN_PROGRESS',
  'CUBOID_SUBOPTIMAL_UNFOLD',
  'CUBOID_3D_SPACE_DIAGONAL',
  'CUBOID_MANHATTAN_EDGE_WALK',
  'CYLINDER_USED_FULL_CIRCUMFERENCE',
  'CYLINDER_USED_DIAMETER',
  'CYLINDER_USED_RADIUS',
  'CYLINDER_MANHATTAN_WALK',
  'FORGOT_SQUARE_ROOT',
  'NET_OVERLAPPING_FACES',
  'NET_INVALID_STRUCTURE',
  'ARITHMETIC_OR_ROUNDING_ERROR',
  'OFF_TOPIC_OR_INJECTION',
]);

export const MisconceptionDiagnosisSchema: z.ZodType<MisconceptionDiagnosis> = z.object({
  code: MisconceptionCodeSchema,
  severity: z.enum(['none', 'minor', 'conceptual']),
  detected: z.boolean(),
  title: z.string().min(1),
  evidence: z.string().min(1),
  expectedConcept: z.string().min(1),
  recommendedSceneActions: z.array(SceneActionSchema),
});

export const ResponseMetaSchema = z.object({
  mode: z.enum(['live', 'mock']),
  fallbackUsed: z.boolean(),
  model: z.string().min(1),
  latencyMs: z.number().nonnegative(),
});

export const ApiErrorResponseSchema: z.ZodType<ApiErrorResponse> = z.object({
  error: z.object({
    code: z.enum([
      'VALIDATION_ERROR',
      'RATE_LIMITED',
      'NOT_FOUND',
      'BAD_JSON',
      'INTERNAL_ERROR',
    ]),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

export const HealthResponseSchema: z.ZodType<HealthResponse> = z.object({
  status: z.literal('ok'),
  service: z.literal('unfold-math-backend'),
  aiMode: z.enum(['live', 'mock']),
  model: z.string().min(1),
  timestamp: z.string().min(1),
});

// ============================================================================
// 1. POST /api/geometry/analyze Schemas
// ============================================================================

export const GeometryAnalyzeRequestSchema: z.ZodType<GeometryAnalyzeRequest> =
  z.discriminatedUnion('shape', [
    z.object({
      shape: z.literal('cuboid'),
      dimensions: CuboidDimensionsSchema,
      netCells: z.array(NetCellSchema).min(1).max(20).optional(),
    }),
    z.object({
      shape: z.literal('cylinder'),
      dimensions: CylinderDimensionsSchema,
    }),
  ]);

export const NetValidationResultSchema = z.object({
  isValid: z.boolean(),
  reason: z.enum([
    'VALID',
    'INVALID_FACE_COUNT',
    'DISCONNECTED_NET',
    'OVERLAPPING_NET',
    'DUPLICATE_CELL',
  ]),
  faceCount: z.number().int().nonnegative(),
  coveredFaces: z.array(FaceIdSchema),
  overlappingCells: z.array(NetCellSchema),
  message: z.string().min(1),
});

export const CuboidUnfoldPathSchema = z.object({
  pathId: CuboidPathIdSchema,
  label: z.string().min(1),
  legA: z.number().positive(),
  legB: z.number().positive(),
  legAExpression: z.string().min(1),
  legBExpression: z.string().min(1),
  squaredDistance: z.number().positive(),
  distance: z.number().positive(),
  symbolicLatex: z.string().min(1),
  substitutedLatex: z.string().min(1),
  isOptimal: z.boolean(),
  rank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  sharedEdgeAxis: z.enum(['length', 'width', 'height']),
  traversedFaces: z.tuple([FaceIdSchema, FaceIdSchema]),
  equivalentFacePair: z.tuple([FaceIdSchema, FaceIdSchema]),
  crossingRatio: z.number().gt(0).lt(1),
  unfoldedStart2D: Point2DSchema,
  unfoldedEnd2D: Point2DSchema,
  creaseCrossing2D: Point2DSchema,
});

export const CuboidAnalysisResultSchema = z.object({
  shape: z.literal('cuboid'),
  dimensions: CuboidDimensionsSchema,
  paths: z.array(CuboidUnfoldPathSchema).length(3),
  optimalPathId: CuboidPathIdSchema,
  optimalPathIds: z.array(CuboidPathIdSchema).min(1).max(3),
  hasTie: z.boolean(),
  optimalDistance: z.number().positive(),
  optimalSquaredDistance: z.number().positive(),
  optimalLatex: z.string().min(1),
  generalRuleLatex: z.string().min(1),
  spaceDiagonal: z.number().positive(),
  spaceDiagonalLatex: z.string().min(1),
  manhattanDistance: z.number().positive(),
  netValidation: NetValidationResultSchema.optional(),
});

export const CylinderAnalysisResultSchema = z.object({
  shape: z.literal('cylinder'),
  dimensions: RequiredCylinderDimensionsSchema,
  circumference: z.number().positive(),
  arcLength: z.number().positive(),
  arcLengthApprox314: z.number().positive(),
  exactSquaredDistance: z.number().positive(),
  exactDistance: z.number().positive(),
  approx314Distance: z.number().positive(),
  fullCircumferenceDistance: z.number().positive(),
  interiorChordDistance: z.number().positive(),
  radiusLegDistance: z.number().positive(),
  manhattanDistance: z.number().positive(),
  symbolicLatex: z.string().min(1),
  substitutedLatex: z.string().min(1),
  approx314Latex: z.string().min(1),
  unfoldedRect: z.object({
    width: z.number().positive(),
    height: z.number().positive(),
    startPoint2D: Point2DSchema,
    endPoint2D: Point2DSchema,
  }),
});

export const GeometryAnalyzeResponseSchema: z.ZodType<GeometryAnalyzeResponse> =
  z.discriminatedUnion('shape', [
    CuboidAnalysisResultSchema,
    CylinderAnalysisResultSchema,
  ]);

// ============================================================================
// 2. POST /api/coach/respond Schemas
// ============================================================================

const ConversationTurnSchema = z.object({
  role: z.enum(['student', 'coach']),
  content: z.string().trim().min(1).max(1000),
});

const StudentAttemptSchema = z.object({
  selectedPathId: CuboidPathIdSchema.optional(),
  numericAnswer: z.number().finite().min(0).max(1_000_000).optional(),
  formulaText: z.string().max(200).optional(),
  selectedNetCells: z.array(NetCellSchema).min(1).max(20).optional(),
});

const SceneStateSnapshotSchema = z.object({
  unfoldProgress: z.number().finite().min(0).max(1),
  activePathId: PathOverlayIdSchema.optional(),
  cameraPreset: CameraPresetSchema.optional(),
});

const CoachRespondBaseFields = {
  sessionId: z.string().trim().min(1).max(100).optional(),
  stage: InquiryStageSchema,
  studentMessage: z.string().trim().min(1, '學生訊息不可為空').max(1000, '學生訊息過長'),
  studentAttempt: StudentAttemptSchema.optional(),
  hintLevel: HintLevelSchema.optional(),
  conversationHistory: z.array(ConversationTurnSchema).max(10).optional(),
  sceneState: SceneStateSnapshotSchema.optional(),
};

export const CoachRespondRequestSchema: z.ZodType<CoachRespondRequest> =
  z.discriminatedUnion('shape', [
    z.object({
      ...CoachRespondBaseFields,
      shape: z.literal('cuboid'),
      dimensions: CuboidDimensionsSchema,
    }),
    z.object({
      ...CoachRespondBaseFields,
      shape: z.literal('cylinder'),
      dimensions: CylinderDimensionsSchema,
    }),
  ]);

export const CoachRespondResponseSchema: z.ZodType<CoachRespondResponse> = z.object({
  reply: z.string().min(1),
  guidingQuestion: z.string().min(1),
  misconception: MisconceptionDiagnosisSchema,
  hintLevelUsed: HintLevelSchema,
  spoilerGuarded: z.boolean(),
  formulaHintLatex: z.string().min(1).optional(),
  sceneActions: z.array(SceneActionSchema),
  quickReplies: z.array(z.string().min(1)).min(1).max(4),
  meta: ResponseMetaSchema,
});

// LLM 結構化輸出驗證（僅讓 AI 產出教學語言與建議選項，數學與迷思仍鎖定確定性引擎）
export const LlmCoachOutputSchema = z.object({
  reply: z.string().trim().min(5).max(800),
  guidingQuestion: z.string().trim().min(4).max(240),
  formulaHintLatex: z.string().trim().max(200).optional(),
  quickReplies: z.array(z.string().trim().min(1).max(80)).min(2).max(4),
});

export type LlmCoachOutput = z.infer<typeof LlmCoachOutputSchema>;

// ============================================================================
// 3. POST /api/challenge/generate Schemas
// ============================================================================

export const ChallengeGenerateRequestSchema: z.ZodType<ChallengeGenerateRequest> = z.object({
  shape: ShapeTypeSchema,
  difficulty: DifficultyLevelSchema,
  targetMisconception: MisconceptionCodeSchema.optional(),
  themePreference: z.string().trim().min(1).max(60).optional(),
});

export const InquiryTaskItemSchema = z.object({
  step: z.number().int().min(1).max(10),
  prompt: z.string().trim().min(4).max(300),
  expectedConcept: z.string().trim().min(2).max(200),
});

const ChallengeBaseResponseFields = {
  challengeId: z.string().min(1),
  title: z.string().min(1),
  storyContext: z.string().min(1),
  difficulty: DifficultyLevelSchema,
  inquiryTasks: z.array(InquiryTaskItemSchema).min(2).max(5),
  initialSceneActions: z.array(SceneActionSchema),
  meta: ResponseMetaSchema,
};

export const ChallengeGenerateResponseSchema: z.ZodType<ChallengeGenerateResponse> =
  z.discriminatedUnion('shape', [
    z.object({
      ...ChallengeBaseResponseFields,
      shape: z.literal('cuboid'),
      dimensions: CuboidDimensionsSchema,
      geometryAnalysis: CuboidAnalysisResultSchema,
    }),
    z.object({
      ...ChallengeBaseResponseFields,
      shape: z.literal('cylinder'),
      dimensions: RequiredCylinderDimensionsSchema,
      geometryAnalysis: CylinderAnalysisResultSchema,
    }),
  ]);

export const LlmChallengeOutputSchema = z.object({
  title: z.string().trim().min(4).max(80),
  storyContext: z.string().trim().min(20).max(700),
  inquiryTasks: z.array(InquiryTaskItemSchema).min(2).max(4),
});

export type LlmChallengeOutput = z.infer<typeof LlmChallengeOutputSchema>;

// ============================================================================
// 4. POST /api/report/summary Schemas
// ============================================================================

export const LearningEventSchema = z.object({
  stage: InquiryStageSchema,
  shape: ShapeTypeSchema.optional(),
  selectedPathId: CuboidPathIdSchema.optional(),
  numericAnswer: z.number().finite().min(0).max(1_000_000).optional(),
  misconceptionCode: MisconceptionCodeSchema,
  hintLevelUsed: HintLevelSchema,
  isCorrect: z.boolean(),
  timestampMs: z.number().int().nonnegative().optional(),
});

export const ReportSummaryRequestSchema: z.ZodType<ReportSummaryRequest> = z.object({
  studentName: z.string().trim().min(1).max(50).optional(),
  shape: ReportShapeScopeSchema,
  durationSeconds: z.number().finite().nonnegative().max(86400).optional(),
  events: z.array(LearningEventSchema).min(1, '至少需提供一筆學習歷程事件').max(200),
});

export const CompetencyScoresSchema = z.object({
  spatialVisualization: z.number().int().min(0).max(100),
  strategyComparison: z.number().int().min(0).max(100),
  pythagoreanModeling: z.number().int().min(0).max(100),
  selfCorrection: z.number().int().min(0).max(100),
});

export const ReportMetricsSchema = z.object({
  totalAttempts: z.number().int().min(1),
  correctAttempts: z.number().int().min(0),
  accuracyRate: z.number().min(0).max(1),
  averageHintLevel: z.number().min(1).max(4),
  misconceptionBreakdown: z.array(
    z.object({
      code: MisconceptionCodeSchema,
      count: z.number().int().min(1),
      overcome: z.boolean(),
    })
  ),
  overcomeMisconceptions: z.array(MisconceptionCodeSchema),
  competencyScores: CompetencyScoresSchema,
});

export const NextChallengeRecommendationSchema = z.object({
  shape: ShapeTypeSchema,
  difficulty: DifficultyLevelSchema,
  focusMisconception: MisconceptionCodeSchema.optional(),
  reason: z.string().trim().min(5).max(300),
});

export const ReportSummaryResponseSchema: z.ZodType<ReportSummaryResponse> = z.object({
  metrics: ReportMetricsSchema,
  headline: z.string().min(1),
  strengths: z.array(z.string().min(1)).min(1).max(5),
  growthAreas: z.array(z.string().min(1)).min(1).max(5),
  conceptualTakeaway: z.string().min(1),
  nextChallengeRecommendation: NextChallengeRecommendationSchema,
  teacherNote: z.string().min(1),
  meta: ResponseMetaSchema,
});

export const LlmReportOutputSchema = z.object({
  headline: z.string().trim().min(5).max(120),
  strengths: z.array(z.string().trim().min(4).max(180)).min(1).max(4),
  growthAreas: z.array(z.string().trim().min(4).max(180)).min(1).max(4),
  conceptualTakeaway: z.string().trim().min(10).max(300),
  recommendationReason: z.string().trim().min(6).max(240),
  teacherNote: z.string().trim().min(10).max(400),
});

export type LlmReportOutput = z.infer<typeof LlmReportOutputSchema>;
