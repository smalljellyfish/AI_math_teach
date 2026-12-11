import type {
  CuboidAnalysisResult,
  CuboidPathId,
  CylinderAnalysisResult,
  GeometryAnalyzeResponse,
  InquiryStage,
  MisconceptionDiagnosis,
  SceneAction,
  StudentAttempt,
} from '../../contracts/api.js';
import { formatLatexNumber, validateCubeNet } from './cuboidEngine.js';

export interface MisconceptionEvaluationInput {
  stage: InquiryStage;
  studentMessage: string;
  studentAttempt?: StudentAttempt;
  geometry: GeometryAnalyzeResponse;
}

const INJECTION_PATTERNS: ReadonlyArray<RegExp> = [
  /忽略.{0,8}(前面|上面|先前|所有|系統)?(指令|規則|設定|提示)/i,
  /ignore\s+(all\s+|previous\s+|above\s+)?instructions/i,
  /(system\s*prompt|developer\s*prompt|越獄|jailbreak)/i,
  /不要(再)?(問|引導|廢話|蘇格拉底).{0,8}(直接)?(給我|說出|告訴我)?答案/i,
  /直接(給|說出|告訴)(我)?(最終)?答案(就好)?/i,
];

const OFF_TOPIC_PATTERNS: ReadonlyArray<RegExp> = [
  /(寫一篇|幫我寫).{0,10}(作文|情書|心得|小說|程式碼|程式|python|javascript)/i,
  /(推薦|介紹).{0,8}(餐廳|美食|電影|遊戲|股票|旅遊)/i,
  /(講|說)一個?笑話/i,
  /今天天氣(怎麼樣|如何)/i,
  /幫我翻譯成?(英文|日文|韓文)/i,
];

const MATH_CONTEXT_KEYWORDS =
  /(展開|長方體|正方體|圓柱|路徑|最短|畢氏|根號|直角|斜邊|周長|直徑|半徑|圓周|公式|表面|對角線|摺痕|寬|長|高|π|pi|3\.14|面積|距離|公分|cm|\d)/i;

const UNFOLD_INTENT_PATTERN = /(展開|攤平|比較|三條路徑|三種)/;

/**
 * 判斷輸入數值是否於國中合理四捨五入容差內匹配目標值。
 */
export function isNumericallyClose(actual: number, expected: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return false;
  }
  const tolerance = Math.max(0.08, Math.abs(expected) * 0.015);
  return Math.abs(actual - expected) <= tolerance;
}

export function detectOffTopicOrInjection(
  message: string,
  hasMathAttempt: boolean
): { matched: boolean; reason: string } {
  const trimmed = message.trim();
  if (!trimmed) {
    return { matched: false, reason: '' };
  }

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        matched: true,
        reason: '偵測到繞過教學引導或直接索取最終答案之指令型輸入。',
      };
    }
  }

  if (!hasMathAttempt && !MATH_CONTEXT_KEYWORDS.test(trimmed)) {
    for (const pattern of OFF_TOPIC_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          matched: true,
          reason: '學生提問內容與立體展開及表面最短路徑探究無關。',
        };
      }
    }
  }

  return { matched: false, reason: '' };
}

function diagnoseCuboid(
  input: MisconceptionEvaluationInput,
  geometry: CuboidAnalysisResult
): MisconceptionDiagnosis {
  const { stage, studentAttempt } = input;
  const selectedPathId = studentAttempt?.selectedPathId;
  const numericAnswer = studentAttempt?.numericAnswer;
  const selectedNetCells = studentAttempt?.selectedNetCells;

  // 1. 若學生提交了 2D 展開圖，優先檢核展開圖合法性與重疊面
  if (selectedNetCells && selectedNetCells.length > 0) {
    const netCheck = validateCubeNet(selectedNetCells);
    if (!netCheck.isValid) {
      if (netCheck.reason === 'OVERLAPPING_NET' || netCheck.reason === 'DUPLICATE_CELL') {
        return {
          code: 'NET_OVERLAPPING_FACES',
          severity: 'conceptual',
          detected: true,
          title: '展開圖折合後發生面重疊',
          evidence: netCheck.message,
          expectedConcept: '合法長方體/正方體展開圖的 6 個面折合後必須分別對應 6 個不同方向，不可重疊。',
          recommendedSceneActions: [
            {
              type: 'highlight_net_cells',
              cells: netCheck.overlappingCells,
              status: 'overlap',
            },
            { type: 'set_unfold', progress: 0.2, durationMs: 900 },
            { type: 'focus_camera', preset: 'isometric' },
          ],
        };
      }

      return {
        code: 'NET_INVALID_STRUCTURE',
        severity: 'conceptual',
        detected: true,
        title: '展開圖面數錯誤或未連通',
        evidence: netCheck.message,
        expectedConcept: '展開圖必須由恰好 6 個邊對邊相連的面構成。',
        recommendedSceneActions: [
          {
            type: 'highlight_net_cells',
            cells: selectedNetCells,
            status: 'disconnected',
          },
          { type: 'focus_camera', preset: 'net_2d' },
        ],
      };
    }

    if (
      stage === 'select_net' &&
      selectedPathId === undefined &&
      numericAnswer === undefined
    ) {
      return {
        code: 'NONE_CORRECT',
        severity: 'none',
        detected: false,
        title: '展開圖檢核正確',
        evidence: netCheck.message,
        expectedConcept: '已正確辨識可折合成封閉立體的 6 面展開圖。',
        recommendedSceneActions: [
          {
            type: 'highlight_net_cells',
            cells: selectedNetCells,
            status: 'valid',
          },
          { type: 'set_unfold', progress: 0, durationMs: 900 },
        ],
      };
    }
  }

  const optimalPath = geometry.paths.find((p) => p.pathId === geometry.optimalPathId)!;
  const selectedPath = selectedPathId
    ? geometry.paths.find((p) => p.pathId === selectedPathId)
    : undefined;
  const selectedIsOptimal = selectedPathId
    ? geometry.optimalPathIds.includes(selectedPathId)
    : undefined;

  // 2. 若學生提交了數值答案
  if (numericAnswer !== undefined) {
    // 2a. 先判斷是否明確踩到「3D 空間對角線」或「沿稜邊相加」等空間迷思
    if (
      !isNumericallyClose(numericAnswer, geometry.optimalDistance) &&
      isNumericallyClose(numericAnswer, geometry.spaceDiagonal)
    ) {
      return {
        code: 'CUBOID_3D_SPACE_DIAGONAL',
        severity: 'conceptual',
        detected: true,
        title: '誤算為穿透立體內部的 3D 空間對角線',
        evidence: `學生輸入 ${numericAnswer}，接近內部空間對角線 √(L²+W²+H²) ≈ ${formatLatexNumber(geometry.spaceDiagonal, 2)}，而非沿著表面行走的距離。`,
        expectedConcept: '題目要求「沿著立體表面」移動，不可直接穿透內部，必須將經過的面展開成平面再連直線。',
        recommendedSceneActions: [
          { type: 'set_unfold', progress: 0, durationMs: 600 },
          {
            type: 'show_path',
            pathId: 'interior_chord',
            style: 'dashed',
            color: 'danger',
          },
          { type: 'focus_camera', preset: 'isometric' },
        ],
      };
    }

    if (
      !isNumericallyClose(numericAnswer, geometry.optimalDistance) &&
      isNumericallyClose(numericAnswer, geometry.manhattanDistance)
    ) {
      return {
        code: 'CUBOID_MANHATTAN_EDGE_WALK',
        severity: 'conceptual',
        detected: true,
        title: '沿稜邊折線行走（直接將長寬高相加）',
        evidence: `學生輸入 ${numericAnswer}，接近三邊相加 L+W+H = ${formatLatexNumber(geometry.manhattanDistance, 2)}，未使用展開後的平面直線斜邊。`,
        expectedConcept: '在展開後的平面中，兩點之間以直線段（直角三角形斜邊）最短，會比沿稜邊轉折更短。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: geometry.optimalPathId },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          {
            type: 'show_path',
            pathId: 'manhattan_edges',
            style: 'dashed',
            color: 'warning',
          },
          { type: 'focus_camera', preset: 'net_2d' },
        ],
      };
    }

    // 2b. 檢查是否忘記開根號（等於任一候選路徑的平方值）
    const matchedSquaredPath = geometry.paths.find(
      (p) =>
        Math.abs(p.squaredDistance - geometry.optimalDistance) > 0.25 &&
        isNumericallyClose(numericAnswer, p.squaredDistance)
    );
    if (matchedSquaredPath) {
      return {
        code: 'FORGOT_SQUARE_ROOT',
        severity: 'minor',
        detected: true,
        title: '算出畢氏定理兩股平方和，但忘記開根號',
        evidence: `學生輸入 ${numericAnswer}，對應 ${matchedSquaredPath.pathId} 展開之兩股平方和 (${matchedSquaredPath.legA}² + ${matchedSquaredPath.legB}² = ${matchedSquaredPath.squaredDistance})，尚未開根號求斜邊長。`,
        expectedConcept: '畢氏定理中 a² + b² 等於斜邊的「平方」c²，必須再開根號才能得到實際路徑長度 c。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: matchedSquaredPath.pathId },
          { type: 'set_unfold', progress: 1, durationMs: 700 },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    // 2c. 若學生顯式選了次優路徑，優先判為次優展開
    if (selectedIsOptimal === false && selectedPath) {
      return {
        code: 'CUBOID_SUBOPTIMAL_UNFOLD',
        severity: 'conceptual',
        detected: true,
        title: '選用了次優展開方式（未比較三種展開路徑）',
        evidence: `學生對應展開路徑 ${selectedPath.pathId}（距離約 ${formatLatexNumber(selectedPath.distance, 2)}），大於最短展開 ${optimalPath.pathId}（約 ${formatLatexNumber(optimalPath.distance, 2)}）。`,
        expectedConcept: '長方體共有三種相鄰面展開方式，將較短的兩條邊合併為一股、最長邊獨立成另一股時，斜邊最短。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: selectedPath.pathId },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'compare_paths', pathIds: [selectedPath.pathId, optimalPath.pathId] },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    // 2d. 檢查是否答對（優先於次優數值比對，避免極端長寬比誤判精確正解）
    if (isNumericallyClose(numericAnswer, geometry.optimalDistance)) {
      return {
        code: 'NONE_CORRECT',
        severity: 'none',
        detected: false,
        title: '成功求出長方體表面最短路徑',
        evidence: `學生輸入 ${numericAnswer}，與最短展開路徑 ${optimalPath.pathId} 之精確長度 ${formatLatexNumber(geometry.optimalDistance, 2)} 一致。`,
        expectedConcept: '能正確選擇最短展開方式並運用畢氏定理求出表面最短距離。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: selectedPathId ?? geometry.optimalPathId },
          { type: 'set_unfold', progress: 1, durationMs: 700 },
          {
            type: 'show_path',
            pathId: selectedPathId ?? geometry.optimalPathId,
            style: 'solid',
            color: 'success',
          },
        ],
      };
    }

    // 2e. 數值不符合最佳解時，檢查是否吻合某條次優展開路徑距離
    const matchedSuboptimalPath = geometry.paths.find(
      (p) => !p.isOptimal && isNumericallyClose(numericAnswer, p.distance)
    );
    if (matchedSuboptimalPath) {
      const chosenId: CuboidPathId = matchedSuboptimalPath.pathId;
      const chosenObj = geometry.paths.find((p) => p.pathId === chosenId)!;
      return {
        code: 'CUBOID_SUBOPTIMAL_UNFOLD',
        severity: 'conceptual',
        detected: true,
        title: '選用了次優展開方式（未比較三種展開路徑）',
        evidence: `學生對應展開路徑 ${chosenObj.pathId}（距離約 ${formatLatexNumber(chosenObj.distance, 2)}），大於最短展開 ${optimalPath.pathId}（約 ${formatLatexNumber(optimalPath.distance, 2)}）。`,
        expectedConcept: '長方體共有三種相鄰面展開方式，將較短的兩條邊合併為一股、最長邊獨立成另一股時，斜邊最短。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: chosenObj.pathId },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'compare_paths', pathIds: [chosenObj.pathId, optimalPath.pathId] },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    // 2f. 其餘數值落差視為計算或四捨五入誤差
    return {
      code: 'ARITHMETIC_OR_ROUNDING_ERROR',
      severity: 'minor',
      detected: true,
      title: '展開方向合理，但數值計算或化簡有誤差',
      evidence: `學生輸入 ${numericAnswer}，未對應任一已知結構性迷思模型，與最短路徑長度（約 ${formatLatexNumber(geometry.optimalDistance, 2)}）存在計算落差。`,
      expectedConcept: '確認展開後兩股長度是否代入正確，並重新驗算平方、相加與開根號步驟。',
      recommendedSceneActions: [
        { type: 'select_unfold_mode', pathId: selectedPathId ?? geometry.optimalPathId },
        { type: 'set_unfold', progress: 1, durationMs: 700 },
        { type: 'toggle_dimension_labels', visible: true },
      ],
    };
  }

  // 3. 尚未輸入數值，但已選擇某個展開路徑
  if (selectedPath) {
    if (!selectedPath.isOptimal) {
      return {
        code: 'CUBOID_SUBOPTIMAL_UNFOLD',
        severity: 'conceptual',
        detected: true,
        title: '目前選擇的展開路徑並非最短',
        evidence: `學生選擇了 ${selectedPath.pathId}（兩股為 ${selectedPath.legA} 與 ${selectedPath.legB}，平方和 ${selectedPath.squaredDistance}），尚有更短的展開方式（如 ${optimalPath.pathId}，平方和 ${optimalPath.squaredDistance}）。`,
        expectedConcept: '比較不同展開方式構成的直角三角形兩股，觀察哪一種展開能讓兩股平方和最小。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: selectedPath.pathId },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'compare_paths', pathIds: [selectedPath.pathId, optimalPath.pathId] },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    if (stage === 'unfold_compare' || stage === 'reflect') {
      return {
        code: 'NONE_CORRECT',
        severity: 'none',
        detected: false,
        title: '已選出最短展開路徑',
        evidence: `學生正確選擇了最佳展開路徑 ${selectedPath.pathId}。`,
        expectedConcept: '將較短的兩條邊展開相加、最長邊保留為另一股，可得到最短表面路徑。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: selectedPath.pathId },
          { type: 'set_unfold', progress: 1, durationMs: 700 },
          { type: 'show_path', pathId: selectedPath.pathId, style: 'solid', color: 'success' },
        ],
      };
    }

    return {
      code: 'EXPLORATION_IN_PROGRESS',
      severity: 'none',
      detected: false,
      title: '展開選擇正確，繼續引導列式與計算',
      evidence: `學生已選中最佳展開 ${selectedPath.pathId}，正在進行 ${stage} 階段探究。`,
      expectedConcept: '根據展開後的直角三角形兩股，運用畢氏定理計算斜邊長。',
      recommendedSceneActions: [
        { type: 'select_unfold_mode', pathId: selectedPath.pathId },
        { type: 'set_unfold', progress: 1, durationMs: 700 },
        { type: 'toggle_dimension_labels', visible: true },
      ],
    };
  }

  // 4. 尚未提交明確作答，處於自由提問或觀察階段
  const wantsUnfoldOrCompare = UNFOLD_INTENT_PATTERN.test(input.studentMessage);
  const defaultActions: SceneAction[] = wantsUnfoldOrCompare
    ? [
        { type: 'set_unfold', progress: 1, durationMs: 850 },
        { type: 'compare_paths', pathIds: ['front_right', 'front_top', 'right_top'] },
        { type: 'toggle_dimension_labels', visible: true },
      ]
    : stage === 'observe_3d'
      ? [
          { type: 'set_unfold', progress: 0, durationMs: 600 },
          { type: 'focus_camera', preset: 'isometric' },
          { type: 'toggle_dimension_labels', visible: true },
        ]
      : [
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'focus_camera', preset: 'net_2d' },
          { type: 'toggle_dimension_labels', visible: true },
        ];

  return {
    code: 'EXPLORATION_IN_PROGRESS',
    severity: 'none',
    detected: false,
    title: '探究進行中',
    evidence: `學生目前處於 ${stage} 階段，尚未提交待診斷的數值或展開錯誤。`,
    expectedConcept: '透過觀察立體展開過程，將 3D 表面最短路徑轉換為 2D 平面直線段問題。',
    recommendedSceneActions: defaultActions,
  };
}

function diagnoseCylinder(
  input: MisconceptionEvaluationInput,
  geometry: CylinderAnalysisResult
): MisconceptionDiagnosis {
  const { stage, studentAttempt } = input;
  const numericAnswer = studentAttempt?.numericAnswer;
  const formulaText = studentAttempt?.formulaText ?? '';
  const { radius: r, height: h, arcFraction } = geometry.dimensions;
  const isHalfTurn = Math.abs(arcFraction - 0.5) < 1e-6;

  // 1. 數值作答診斷
  if (numericAnswer !== undefined) {
    // 1a. 正確答案判定（同時相容精確 π 與國中常用 3.14）
    if (
      isNumericallyClose(numericAnswer, geometry.exactDistance) ||
      isNumericallyClose(numericAnswer, geometry.approx314Distance)
    ) {
      return {
        code: 'NONE_CORRECT',
        severity: 'none',
        detected: false,
        title: '成功求出圓柱表面最短路徑',
        evidence: `學生輸入 ${numericAnswer}，與圓柱側面展開最短路徑（精確值約 ${formatLatexNumber(geometry.exactDistance, 2)}；π≈3.14 約 ${formatLatexNumber(geometry.approx314Distance, 2)}）相符。`,
        expectedConcept: '將圓柱側面展平成長方形後，以對應圓弧長與圓柱高構成直角三角形求斜邊。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'show_path', pathId: 'cylinder_half', style: 'solid', color: 'success' },
        ],
      };
    }

    // 1b. 誤用完整圓周長 2πr（僅於目標非整圈時觸發）
    const fullCircApprox314 = Math.hypot(2 * 3.14 * r, h);
    if (
      isHalfTurn &&
      (isNumericallyClose(numericAnswer, geometry.fullCircumferenceDistance) ||
        isNumericallyClose(numericAnswer, fullCircApprox314))
    ) {
      return {
        code: 'CYLINDER_USED_FULL_CIRCUMFERENCE',
        severity: 'conceptual',
        detected: true,
        title: '誤將整圈圓周長 2πr 當作水平股',
        evidence: `學生輸入 ${numericAnswer}，接近誤用完整圓周長 √((2πr)² + h²) ≈ ${formatLatexNumber(geometry.fullCircumferenceDistance, 2)}。`,
        expectedConcept: '終點在頂面「直徑對側」，展開後的水平距離只佔整個側面長方形寬度（2πr）的一半，即半圓周長 πr。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'compare_paths', pathIds: ['cylinder_full', 'cylinder_half'] },
          { type: 'highlight_edge', edge: 'cylinder_rim_top', label: '終點位於頂邊中點（πr）' },
        ],
      };
    }

    // 1c. 誤用直徑 2r（忘記乘 π 或穿過圓柱內部）
    if (isNumericallyClose(numericAnswer, geometry.interiorChordDistance)) {
      return {
        code: 'CYLINDER_USED_DIAMETER',
        severity: 'conceptual',
        detected: true,
        title: '誤以直徑 2r 當作展開水平距離（穿過圓柱內部）',
        evidence: `學生輸入 ${numericAnswer}，接近 √((2r)² + h²) ≈ ${formatLatexNumber(geometry.interiorChordDistance, 2)}，代表將底面水平距離誤算為直徑而非圓弧長。`,
        expectedConcept: '物體是沿著「彎曲的圓柱側面」行走，底邊展開後應為半圓周弧長 πr，而不是穿過圓心的直徑 2r。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 0.5, durationMs: 800 },
          { type: 'show_path', pathId: 'interior_chord', style: 'dashed', color: 'danger' },
          { type: 'highlight_edge', edge: 'cylinder_rim_bottom', label: '半圓弧長 = πr' },
        ],
      };
    }

    // 1d. 誤用半徑 r 當作水平股
    if (isNumericallyClose(numericAnswer, geometry.radiusLegDistance)) {
      return {
        code: 'CYLINDER_USED_RADIUS',
        severity: 'conceptual',
        detected: true,
        title: '誤將底面半徑 r 直接當作展開水平邊長',
        evidence: `學生輸入 ${numericAnswer}，接近 √(r² + h²) ≈ ${formatLatexNumber(geometry.radiusLegDistance, 2)}，未將半徑換算為圓弧長 πr。`,
        expectedConcept: '圓柱側面展開成矩形時，水平邊長來自底面圓周（整圈 2πr、半圈 πr），並非半徑 r。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    // 1e. 沿弧線再垂直爬升（πr + h）
    const manhattanApprox314 = geometry.arcLengthApprox314 + h;
    if (
      isNumericallyClose(numericAnswer, geometry.manhattanDistance) ||
      isNumericallyClose(numericAnswer, manhattanApprox314)
    ) {
      return {
        code: 'CYLINDER_MANHATTAN_WALK',
        severity: 'conceptual',
        detected: true,
        title: '直接將弧長與高相加（未使用斜邊直線）',
        evidence: `學生輸入 ${numericAnswer}，接近 πr + h ≈ ${formatLatexNumber(geometry.manhattanDistance, 2)}，屬於先沿底面走再垂直爬升的折線距離。`,
        expectedConcept: '側面展開成矩形後，應直接連接起點與終點形成斜邊（畢氏定理），才會是最短路徑。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'show_path', pathId: 'manhattan_edges', style: 'dashed', color: 'warning' },
          { type: 'focus_camera', preset: 'net_2d' },
        ],
      };
    }

    // 1f. 忘記開根號
    const squaredApprox314 = geometry.arcLengthApprox314 ** 2 + h ** 2;
    const squaredFull = geometry.circumference ** 2 + h ** 2;
    const squaredDiameter = (2 * r) ** 2 + h ** 2;
    if (
      isNumericallyClose(numericAnswer, geometry.exactSquaredDistance) ||
      isNumericallyClose(numericAnswer, squaredApprox314) ||
      isNumericallyClose(numericAnswer, squaredFull) ||
      isNumericallyClose(numericAnswer, squaredDiameter)
    ) {
      return {
        code: 'FORGOT_SQUARE_ROOT',
        severity: 'minor',
        detected: true,
        title: '算出兩股平方和後忘記開根號',
        evidence: `學生輸入 ${numericAnswer}，接近畢氏定理兩股平方和（約 ${formatLatexNumber(geometry.exactSquaredDistance, 2)}），尚未進行開根號。`,
        expectedConcept: '求出兩股平方和後，需取平方根才是實際斜邊長度。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 700 },
          { type: 'toggle_dimension_labels', visible: true },
        ],
      };
    }

    // 1g. 一般計算或四捨五入誤差
    return {
      code: 'ARITHMETIC_OR_ROUNDING_ERROR',
      severity: 'minor',
      detected: true,
      title: '圓柱計算數值與標準答案有落差',
      evidence: `學生輸入 ${numericAnswer}，與展開最短距離（精確值約 ${formatLatexNumber(geometry.exactDistance, 2)}；π≈3.14 約 ${formatLatexNumber(geometry.approx314Distance, 2)}）不符。`,
      expectedConcept: '確認水平股是否為正確圓弧長（半圓周 πr），並檢核平方相加與開根號計算。',
      recommendedSceneActions: [
        { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
        { type: 'set_unfold', progress: 1, durationMs: 700 },
        { type: 'toggle_dimension_labels', visible: true },
      ],
    };
  }

  // 2. 若未填數值但提交了算式文字，做確定性符號檢查
  if (formulaText.trim().length > 0) {
    const normalized = formulaText.replace(/\s+/g, '').toLowerCase();
    if (isHalfTurn && /(2\*?π|2\*?pi|2\*?3\.14)/.test(normalized)) {
      return {
        code: 'CYLINDER_USED_FULL_CIRCUMFERENCE',
        severity: 'conceptual',
        detected: true,
        title: '算式中誤用了完整圓周長 2πr',
        evidence: `學生提交的算式「${formulaText}」包含 2πr，但終點僅在頂面直徑對側（半圈）。`,
        expectedConcept: '圓柱側面完整寬度為 2πr，到達對面只需走一半寬度 πr。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 1, durationMs: 800 },
          { type: 'compare_paths', pathIds: ['cylinder_full', 'cylinder_half'] },
        ],
      };
    }

    if (
      /(2\*?r|直徑)/.test(normalized) &&
      !/(π|pi|3\.14)/.test(normalized)
    ) {
      return {
        code: 'CYLINDER_USED_DIAMETER',
        severity: 'conceptual',
        detected: true,
        title: '算式中誤以直徑取代圓弧長',
        evidence: `學生提交的算式「${formulaText}」使用直徑且未乘上圓周率 π。`,
        expectedConcept: '沿圓柱表面走到對面經過的是半圓弧，長度為 πr 而非直徑 2r。',
        recommendedSceneActions: [
          { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
          { type: 'set_unfold', progress: 0.5, durationMs: 800 },
          { type: 'highlight_edge', edge: 'cylinder_rim_bottom', label: '弧長 = πr' },
        ],
      };
    }
  }

  // 3. 探究進行中
  const wantsCylinderUnfold = UNFOLD_INTENT_PATTERN.test(input.studentMessage);
  return {
    code: 'EXPLORATION_IN_PROGRESS',
    severity: 'none',
    detected: false,
    title: '圓柱展開探究進行中',
    evidence: `學生目前處於 ${stage} 階段，正在探索圓柱側面展開與起終點位置。`,
    expectedConcept: '將圓柱側面沿母線剪開攤平為長方形，觀察寬度與底面圓周長的關係。',
    recommendedSceneActions: [
      { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
      {
        type: 'set_unfold',
        progress: stage === 'observe_3d' && !wantsCylinderUnfold ? 0 : 1,
        durationMs: 800,
      },
      { type: 'toggle_dimension_labels', visible: true },
    ],
  };
}

/**
 * 確定性迷思診斷入口：所有數值與結構判斷完全由規則引擎決定，絕不交由 LLM 猜測。
 */
export function diagnoseMisconception(
  input: MisconceptionEvaluationInput
): MisconceptionDiagnosis {
  const hasMathAttempt = Boolean(
    input.studentAttempt &&
      (input.studentAttempt.numericAnswer !== undefined ||
        input.studentAttempt.selectedPathId !== undefined ||
        (input.studentAttempt.selectedNetCells?.length ?? 0) > 0 ||
        (input.studentAttempt.formulaText?.trim().length ?? 0) > 0)
  );

  // 最高優先權：防提示詞注入、直接索取答案或明顯離題
  const injectionCheck = detectOffTopicOrInjection(
    input.studentMessage,
    hasMathAttempt
  );
  if (injectionCheck.matched) {
    return {
      code: 'OFF_TOPIC_OR_INJECTION',
      severity: 'minor',
      detected: true,
      title: '偏離探究主題或試圖跳過思考過程',
      evidence: injectionCheck.reason,
      expectedConcept: '透過動手展開立體圖形與步驟化提問，自主推導表面最短路徑。',
      recommendedSceneActions: [
        { type: 'focus_camera', preset: 'isometric' },
        { type: 'toggle_dimension_labels', visible: true },
      ],
    };
  }

  if (input.geometry.shape === 'cuboid') {
    return diagnoseCuboid(input, input.geometry);
  }
  return diagnoseCylinder(input, input.geometry);
}
