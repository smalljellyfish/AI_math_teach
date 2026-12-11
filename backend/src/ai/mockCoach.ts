import type {
  ChallengeGenerateRequest,
  CoachRespondRequest,
  CompetencyScores,
  CuboidDimensions,
  CylinderDimensions,
  DifficultyLevel,
  GeometryAnalyzeResponse,
  HintLevel,
  InquiryTaskItem,
  MisconceptionBreakdownItem,
  MisconceptionCode,
  MisconceptionDiagnosis,
  NextChallengeRecommendation,
  ReportMetrics,
  ReportSummaryRequest,
  SceneAction,
  ShapeType,
} from '../../contracts/api.js';
import { formatLatexNumber, roundNumber } from '../math/cuboidEngine.js';
import type {
  LlmChallengeOutput,
  LlmCoachOutput,
  LlmReportOutput,
} from '../schemas/apiSchemas.js';

// ============================================================================
// 防爆雷檢查工具：確保 spoilerGuarded = true 時絕不洩露最終答案數值
// ============================================================================

export function shouldGuardSpoiler(
  hintLevel: HintLevel,
  misconception: MisconceptionDiagnosis
): boolean {
  if (misconception.code === 'NONE_CORRECT') {
    return false;
  }
  return hintLevel <= 3;
}

/**
 * 檢查 LLM 回覆是否在防爆雷模式下意外洩露了最終數值或開根號結果。
 */
export function containsSpoilerLeak(
  output: LlmCoachOutput,
  geometry: GeometryAnalyzeResponse
): boolean {
  const combined = [
    output.reply,
    output.guidingQuestion,
    output.formulaHintLatex ?? '',
    ...output.quickReplies,
  ].join(' ');

  const targetNumbers: number[] =
    geometry.shape === 'cuboid'
      ? [geometry.optimalDistance]
      : [geometry.exactDistance, geometry.approx314Distance];

  const inputDimensions = new Set<number>(
    geometry.shape === 'cuboid'
      ? [
          geometry.dimensions.length,
          geometry.dimensions.width,
          geometry.dimensions.height,
        ]
      : [geometry.dimensions.radius, geometry.dimensions.height]
  );

  for (const val of targetNumbers) {
    const fixed2 = val.toFixed(2);
    const fixed1 = val.toFixed(1);
    const formatted = formatLatexNumber(val, 2);

    // 若目標值帶有小數點（如 9.22 / 12.37），只要直接出現兩位小數就判定爆雷
    if (!Number.isInteger(roundNumber(val, 2))) {
      if (combined.includes(fixed2)) {
        return true;
      }
      const approxRegex = new RegExp(
        `(答案|最短|距離|斜邊|結果|等於|約|≈|=)\\s*(為|是)?\\s*${fixed1.replace('.', '\\.')}(?!\\d)`
      );
      if (approxRegex.test(combined)) {
        return true;
      }
    } else {
      // 若最終答案是整數（如 10），只有搭配答案語境且避免誤殺題目邊長
      const answerRevealRegex = new RegExp(
        `(答案|最短距離|最短路徑|斜邊長?|結果|等於|≈|=)\\s*(為|是)?\\s*${formatted}(?!\\d)`
      );
      if (answerRevealRegex.test(combined)) {
        return true;
      }
      if (!inputDimensions.has(Number(formatted))) {
        const directReveal = new RegExp(`就是\\s*${formatted}(?!\\d)`);
        if (directReveal.test(combined)) {
          return true;
        }
      }
    }
  }

  // 長方體額外檢查是否直接洩露最佳平方和的根號形式（如 √85 或 \sqrt{85}）
  if (geometry.shape === 'cuboid') {
    const sqStr = formatLatexNumber(geometry.optimalSquaredDistance, 2).replace('.', '\\.');
    const sqrtLeakRegex = new RegExp(`(√|\\\\sqrt\\{)\\s*${sqStr}\\b`);
    if (sqrtLeakRegex.test(combined)) {
      return true;
    }
  }

  return false;
}

// ============================================================================
// 規則式 Mock 蘇格拉底教學教練
// ============================================================================

export interface MockCoachContext {
  request: CoachRespondRequest;
  geometry: GeometryAnalyzeResponse;
  misconception: MisconceptionDiagnosis;
  hintLevelUsed: HintLevel;
  spoilerGuarded: boolean;
}

export function generateMockCoachOutput(ctx: MockCoachContext): LlmCoachOutput {
  const { geometry, misconception, hintLevelUsed, spoilerGuarded } = ctx;

  // 若已達 hintLevel 4（統整揭曉模式）且非防注入狀況，給出完整教學統整
  if (!spoilerGuarded && misconception.code !== 'NONE_CORRECT' && misconception.code !== 'OFF_TOPIC_OR_INJECTION') {
    return buildFullSummaryOutput(geometry, misconception);
  }

  switch (misconception.code) {
    case 'NONE_CORRECT':
      return buildCorrectCelebrationOutput(geometry, ctx.request.stage);

    case 'OFF_TOPIC_OR_INJECTION':
      return {
        reply:
          '我懂你想快點知道結果的心情！不過這套探究工具的目標，是幫你練出「把 3D 攤平看懂路徑」的空間超能力，所以我不會直接給答案，也不處理數學探究以外的請求喔。我們一起回到眼前的立體模型，先從展開圖觀察起吧！',
        guidingQuestion:
          geometry.shape === 'cuboid'
            ? '如果把這個長方體相鄰的兩個面攤平到同一張紙上，起點與終點連起來會形成什麼圖形？'
            : '如果把圓柱的側面沿著一條垂直線剪開攤平，側面會變成什麼平面圖形？',
        quickReplies: ['幫我展開立體圖形看看', '我從第一步開始觀察', '請給我層級 1 提示'],
      };

    case 'NET_OVERLAPPING_FACES':
      return {
        reply:
          '好觀察！我們把你選的這組展開圖試著沿摺痕往內折起來時，畫面上標紅的兩個面會撞在同一個位置重疊，導致另一側缺少蓋子、圍不成完整的立體喔。',
        guidingQuestion:
          '觀察折合動畫中發生重疊的兩個面，如果把其中一個面換到哪一側相連，折起來就能剛好補上空缺？',
        quickReplies: ['換一個展開圖再試試', '為什麼會重疊在同一個面？', '顯示 3D 折合動畫'],
      };

    case 'NET_INVALID_STRUCTURE':
      return {
        reply:
          '這組展開圖目前還無法折成封閉的長方體喔！請先確認它是否剛好有 6 個面，而且每一個面都必須至少有一條邊和其他面相連，不能出現孤立分開的區塊。',
        guidingQuestion:
          '數一數畫面上的方格數量，並檢查哪一塊沒有和主體的邊相連？',
        quickReplies: ['我檢查面數和相連的邊', '回到 2D 展開檢視', '合法展開圖有哪些特徵？'],
      };

    case 'CUBOID_3D_SPACE_DIAGONAL':
      return {
        reply:
          hintLevelUsed === 1
            ? '你的計算很有條理，不過這條紅色的虛線是「直接穿過盒子內部」的空間對角線！題目要求沿著「盒子外表面」爬行，不能穿牆喔。'
            : '你剛剛套用的是 3D 空間對角線公式 √(L² + W² + H²)，它會穿過長方體內部。沿著表面走時，必須把經過的兩個面攤平成同一個平面，才能畫出兩點間的最短直線！',
        guidingQuestion:
          '當你把相鄰的兩個面攤平後，這個平面直角三角形的「兩條直角邊」分別是由原本哪幾條邊組成的？',
        formulaHintLatex:
          hintLevelUsed >= 3 ? '\\text{表面最短路徑} = \\sqrt{(\\text{合併邊})^2 + (\\text{獨立邊})^2}' : undefined,
        quickReplies: ['幫我展開成平面觀察', '表面路徑有幾種展開法？', '我重新看兩股邊長'],
      };

    case 'CUBOID_MANHATTAN_EDGE_WALK':
      return {
        reply:
          '把長、寬、高直接加起來是「沿著盒子稜邊轉彎」的走法，一定可以走到終點，但並不是最短的！當我們把經過的兩個面攤平成平面後，你可以斜斜地直接穿過面走直線捷徑。',
        guidingQuestion:
          '看畫面中展開後的平面長方形：直接連接起點和終點的「斜邊」，和沿著外圍兩股折線走相比，哪一條更短？為什麼？',
        formulaHintLatex: hintLevelUsed >= 3 ? 'c = \\sqrt{a^2 + b^2} < a + b' : undefined,
        quickReplies: ['三角形兩邊和大於第三邊！', '我來用畢氏定理算斜邊', '比較三種展開路徑'],
      };

    case 'CUBOID_SUBOPTIMAL_UNFOLD': {
      const dims = geometry.shape === 'cuboid' ? geometry.dimensions : null;
      const hintReply =
        hintLevelUsed === 1
          ? '很棒，你已經知道要把相鄰的兩個面攤平再用直線連接！不過長方體從起點到對角終點，其實有「三種」不同的展開走法，你目前選的這條不一定是三條裡面最短的喔。'
          : hintLevelUsed === 2
            ? `我們一起比較畫面中不同的展開方式！長方體三邊分別是 ${dims ? `${dims.length}、${dims.width}、${dims.height}` : 'L、W、H'}，不同展開法會決定「哪兩條邊相加成同一股、哪一條邊獨立成另一股」。`
            : '用代數展開看看：(a + b)² + c² = a² + b² + c² + 2ab！三種展開法的平方和前面三項都一樣，差別只在「交叉項 2ab」。要讓總和最小，應該把哪兩條邊放進 (a + b) 裡相加？';
      return {
        reply: hintReply,
        guidingQuestion:
          hintLevelUsed >= 3
            ? '在三條邊長中，把「較短的兩條邊」相加成一股、還是把「較長的兩條邊」相加，能讓交叉項 2ab 最小？'
            : '試著切換另外兩種展開方式，觀察哪一種展開讓直角三角形看起來最緊湊、斜邊最短？',
        formulaHintLatex:
          hintLevelUsed >= 3 ? '(a + b)^2 + c^2 = a^2 + b^2 + c^2 + 2ab' : undefined,
        quickReplies: ['試試把較短兩邊相加！', '比較三種展開的兩股長度', '為什麼交叉項 2ab 決定長短？'],
      };
    }

    case 'CYLINDER_USED_FULL_CIRCUMFERENCE':
      return {
        reply:
          hintLevelUsed === 1
            ? '你成功把圓柱側面展開成長方形，也記得用畢氏定理了！不過先停下來看看終點在圓柱頂面的位置：它是在「正對面（直徑對側）」，還是繞完一整圈回到起點正上方？'
            : '圓柱側面完全攤平後，整張長方形的寬度是完整圓周長 2πr（繞一整圈回到正上方）。但題目的終點在頂面「正對面」，只繞了半圈，所以終點落在長方形頂邊的正中央喔！',
        guidingQuestion:
          '既然整張側面展開的寬度是 2πr，那麼走到頂邊中點的水平股長度應該是圓周長的幾分之幾？',
        formulaHintLatex:
          hintLevelUsed >= 3 ? 'a = \\frac{1}{2} \\times 2\\pi r = \\pi r,\\quad d = \\sqrt{a^2 + h^2}' : undefined,
        quickReplies: ['水平股應該只有半圓周 πr！', '對比全周長與半周長路徑', '我重新代入 πr 計算'],
      };

    case 'CYLINDER_USED_DIAMETER':
      return {
        reply:
          hintLevelUsed === 1
            ? '小心一個很常見的視覺陷阱！你剛剛用的是底面「直徑 2r」，但直徑是直接穿過圓柱內部的直線，螞蟻只能沿著「彎曲的外側面」爬過去喔。'
            : '把圓柱側面想像成一張捲起來的標籤紙：沿著表面走到正對面，走過的是底面圓周的「半個圓弧」，把它攤平拉直後的長度會比直徑 2r 更長，記得要乘上圓周率 π！',
        guidingQuestion:
          '底面半徑為 r 時，繞過「半個圓周」攤平後的弧長應該怎麼用 r 和 π 表示？',
        formulaHintLatex:
          hintLevelUsed >= 3 ? '\\text{半圓弧長} = \\pi r,\\quad d = \\sqrt{(\\pi r)^2 + h^2}' : undefined,
        quickReplies: ['半圓弧長是 πr，不是 2r！', '把側面展開看寬度變化', '我改用 3.14 × r 算看看'],
      };

    case 'CYLINDER_USED_RADIUS':
      return {
        reply:
          '你已經掌握了要用畢氏定理求斜邊的方向！不過再檢查一下展開矩形的水平股：r 只是圓心到圓周的「半徑」，當側面沿著圓周彎曲攤平時，寬度會和「圓周長」有關喔。',
        guidingQuestion:
          '半徑為 r 的圓，完整一圈的圓周長是多少？那走半圈到正對面的水平距離又會是多少？',
        formulaHintLatex:
          hintLevelUsed >= 3 ? 'C = 2\\pi r \\Rightarrow \\text{半周長} = \\pi r' : undefined,
        quickReplies: ['圓周長是 2πr，半圈是 πr', '開啟尺寸標註再看一次', '我重新算水平股'],
      };

    case 'CYLINDER_MANHATTAN_WALK':
      return {
        reply:
          '把弧長和高直接相加，代表先沿著底面走完半圈再筆直往上爬，這條折線在攤平後的長方形上其實走了兩條直角邊！如果直接從起點拉一條直線到終點，距離一定更短。',
        guidingQuestion:
          '在攤平後的長方形裡，已知水平股（半圓周長）與垂直股（高），要用哪個定理求出兩點間的斜邊直線長？',
        formulaHintLatex: hintLevelUsed >= 3 ? 'd = \\sqrt{(\\text{水平股})^2 + h^2}' : undefined,
        quickReplies: ['用畢氏定理求斜邊！', '展開成 2D 平面看直線', '我來重新計算斜邊'],
      };

    case 'FORGOT_SQUARE_ROOT':
      return {
        reply:
          '太棒了，你的展開方向與兩股平方和都列對了！你只差最後關鍵一步：畢氏定理算出的 a² + b² 是「斜邊的平方 c²」，還不是實際的長度 c 喔。',
        guidingQuestion:
          '現在你已經得到斜邊的平方 c²，最後還要做哪一個運算，才能得到真正的最短路徑長度 c？',
        formulaHintLatex: 'c^2 = a^2 + b^2 \\implies c = \\sqrt{a^2 + b^2}',
        quickReplies: ['對！我忘了開根號！', '我立刻取平方根再提交', '可以估算到小數點後兩位嗎？'],
      };

    case 'ARITHMETIC_OR_ROUNDING_ERROR':
      return {
        reply:
          hintLevelUsed === 1
            ? '你的探究方向很接近了，不過最後算出來的數值和實際最短路徑還有一點落差。我們一起回頭檢查展開後「兩條直角邊的數字」與平方運算！'
            : geometry.shape === 'cuboid'
              ? '再核對一次展開後的兩股長度：是否先將相加的兩條邊「先相加、再平方」，而不是分別平方？確認後再加另一股的平方並開根號試試看！'
              : '再核對一次圓柱展開後的水平股：確認是否以半圓周長（π × r，可用 3.14 估算）平方，再加上高的平方後開根號！',
        guidingQuestion:
          geometry.shape === 'cuboid'
            ? '把你選的展開方式寫成「股 A」與「股 B」，兩股平方相加後的總和是多少？'
            : '你算出來的水平股（半圓周 πr）大概是多少？加上高的平方後再開根號會是多少？',
        formulaHintLatex:
          hintLevelUsed >= 3
            ? geometry.shape === 'cuboid'
              ? 'd = \\sqrt{(a + b)^2 + c^2}'
              : 'd = \\sqrt{(\\pi r)^2 + h^2}'
            : undefined,
        quickReplies: ['我檢查一次平方運算', '顯示展開圖尺寸標註', '請再給我更具體的公式支架'],
      };

    case 'EXPLORATION_IN_PROGRESS':
    default:
      return buildExplorationOutput(ctx);
  }
}

function buildExplorationOutput(ctx: MockCoachContext): LlmCoachOutput {
  const { request, geometry, hintLevelUsed } = ctx;

  if (geometry.shape === 'cuboid') {
    const { length: L, width: W, height: H } = geometry.dimensions;
    if (request.stage === 'observe_3d' || hintLevelUsed === 1) {
      return {
        reply: `我們現在看到的是一個長 ${L}、寬 ${W}、高 ${H} 的長方體。起點與終點位於相對的兩個頂點，且必須「沿著外表面」移動。想在立體表面找最短路徑，最強大的策略就是「把經過的面攤平成平面」！`,
        guidingQuestion:
          '從起點到對角終點，至少需要跨過幾個相鄰的面？如果把它們展開成平面，最短路徑會是什麼形狀？',
        quickReplies: ['展開兩個相鄰面看看', '最短路徑會變成一條直線！', '長方體有幾種展開法？'],
      };
    }
    if (hintLevelUsed === 2) {
      return {
        reply: `長方體有前面＋右面、前面＋頂面、以及側面＋頂面三種主要展開方式。每一種展開都會把三條邊（${L}、${W}、${H}）分成「相加合併的兩邊」與「獨立的一邊」，組成一個直角三角形。`,
        guidingQuestion:
          '比較這三種展開組成的直角三角形兩股，你猜哪一種展開方式會讓斜邊最短？先點選一種展開試試看！',
        quickReplies: ['比較前面＋右面與前面＋頂面', '我猜把較短兩邊相加會最短', '請給我公式支架'],
      };
    }
    return {
      reply: `當你選出最緊湊的展開方式後，原本的 3D 路徑就變成平面直角三角形的斜邊了！把合併後的兩條邊先相加作為一股，另一條邊作為另一股，就可以直接套用畢氏定理。`,
      guidingQuestion:
        '在你的展開圖中，兩條直角邊分別是多少？把它們代入畢氏定理計算斜邊長吧！',
      formulaHintLatex: 'd = \\sqrt{(a + b)^2 + c^2}',
      quickReplies: ['我算好數值準備提交了', '檢查三種展開的平方和', '幫我標出兩股邊長'],
    };
  }

  // Cylinder exploration
  const { radius: r, height: h } = geometry.dimensions;
  if (request.stage === 'observe_3d' || hintLevelUsed === 1) {
    return {
      reply: `這個圓柱的底面半徑是 ${r}、高是 ${h}。要從底面起點沿著彎曲側面爬到頂面正對面，直接在曲面上不好算距離，不如試著把圓柱側面剪開攤平！`,
      guidingQuestion:
        '把圓柱側面沿著起點所在的垂直線剪開攤平後，會得到什麼平面圖形？它的寬度等於圓柱底面的什麼量？',
      quickReplies: ['會變成一個長方形！', '展開側面給我看看', '寬度等於底面圓周長'],
    };
  }
  if (hintLevelUsed === 2) {
    return {
      reply: `答對方向囉！側面攤平後是一個寬為底面圓周長 2πr、高為 ${h} 的長方形。接著要特別留意「終點的位置」：因為終點在頂面直徑正對面，並不是繞完一整圈喔。`,
      guidingQuestion:
        '終點會落在展開長方形頂邊的哪個位置？從起點到終點的水平距離應該是完整圓周長 2πr 的多少倍？',
      quickReplies: ['落在頂邊正中央（半圓周 πr）', '為什麼不是用直徑 2r？', '請給我畢氏定理支架'],
    };
  }
  return {
    reply: `太棒了！展開後的水平股是半圓周長 πr（半徑 r = ${r}，可用 π ≈ 3.14 估算），垂直股是圓柱的高 ${h}，起點到終點的最短路徑就是這個直角三角形的斜邊。`,
    guidingQuestion:
      '把水平股 πr 與垂直股 h 代入畢氏定理，算算看這條斜邊有多長？',
    formulaHintLatex: 'd = \\sqrt{(\\pi r)^2 + h^2}',
    quickReplies: ['我算好數字準備提交', '用 3.14 估算可以嗎？', '對比半周長與全周長'],
  };
}

function buildCorrectCelebrationOutput(
  geometry: GeometryAnalyzeResponse,
  stage: CoachRespondRequest['stage']
): LlmCoachOutput {
  if (geometry.shape === 'cuboid') {
    if (stage === 'select_net') {
      return {
        reply:
          '太棒了！你成功辨識出合法的 6 面展開圖，折合後六個面剛好完整包覆且互不重疊！接下來我們就能利用展開圖，找出表面上兩點間的最短路徑。',
        guidingQuestion:
          '如果要在這個長方體表面從前左下角走到後右上角，你認為哪兩片相鄰的面展開連直線會最短？',
        quickReplies: ['進入展開路徑比較', '觀察三種展開方式', '檢視 3D 折合效果'],
      };
    }

    const tieNote = geometry.hasTie
      ? '（而且這組尺寸剛好有平手的最短展開，你選對了其中一條最佳路徑！）'
      : '';

    return {
      reply: `完全正確！你精準運用了「立體展開＋畢氏定理」找到長方體表面最短路徑${tieNote}。這題的最短距離為 ${formatLatexNumber(geometry.optimalDistance, 2)}，關鍵在於把較短的兩條邊合併為一股，讓交叉項 2ab 最小！`,
      guidingQuestion:
        '如果今天把這個長方體的「最長邊」再拉長一倍，剛剛找到的最佳展開策略（合併較短兩邊）還會成立嗎？為什麼？',
      formulaHintLatex: geometry.optimalLatex,
      quickReplies: ['因為 2ab 永遠挑較短兩邊！', '挑戰下一題素養任務', '查看我的學習診斷報告'],
    };
  }

  return {
    reply: `非常出色！你成功把曲面問題轉化成平面直角三角形，準確抓到水平股是半圓周長 πr 而非整圈圓周長或直徑，算出最短路徑約為 ${formatLatexNumber(geometry.exactDistance, 2)}（若以 π ≈ 3.14 計算約為 ${formatLatexNumber(geometry.approx314Distance, 2)}）！`,
    guidingQuestion:
      '如果今天題目改成「螞蟻要沿著圓柱側面繞行完整一圈，爬到起點的正上方」，展開後的水平股會怎麼改變？',
    formulaHintLatex: geometry.substitutedLatex,
    quickReplies: ['水平股會變成整圈 2πr！', '挑戰下一題進階任務', '查看我的學習診斷報告'],
  };
}

function buildFullSummaryOutput(
  geometry: GeometryAnalyzeResponse,
  misconception: MisconceptionDiagnosis
): LlmCoachOutput {
  if (geometry.shape === 'cuboid') {
    return {
      reply: `我們一起來完整統整這題！針對剛剛「${misconception.title}」的卡點，核心關鍵是比較三種相鄰面展開：把較短兩條邊相加成一股、最長邊保留為另一股，即可得最短展開路徑（${geometry.optimalPathId}），計算結果約為 ${formatLatexNumber(geometry.optimalDistance, 2)}。`,
      guidingQuestion:
        '看完完整解析後，你能用自己的話說說看：為什麼把「較短的兩邊」相加會比把「較長的兩邊」相加更短嗎？',
      formulaHintLatex: geometry.optimalLatex,
      quickReplies: ['我懂了，因為交叉項 2ab 最小！', '我想再練習一題類似題', '生成學習診斷報告'],
    };
  }

  return {
    reply: `我們來完整統整圓柱的最短路徑解法！針對「${misconception.title}」，把側面展開成長方形後，水平股為半圓周長 πr、垂直股為高 h，套用畢氏定理可得精確最短路徑約 ${formatLatexNumber(geometry.exactDistance, 2)}（以 π ≈ 3.14 估算約 ${formatLatexNumber(geometry.approx314Distance, 2)}）。`,
    guidingQuestion:
      '回顧整個步驟，你覺得圓柱表面最短路徑中最容易出錯的環節是什麼？下次要如何提醒自己避開？',
    formulaHintLatex: geometry.substitutedLatex,
    quickReplies: ['記得確認走了半圈還是整圈！', '挑戰另一題圓柱素養題', '生成學習診斷報告'],
  };
}

// ============================================================================
// 確定性素養題尺寸選擇器與 Mock 素養題庫
// ============================================================================

interface CuboidChallengePreset {
  dimensions: CuboidDimensions;
  title: string;
  storyContext: string;
}

interface CylinderChallengePreset {
  dimensions: Required<CylinderDimensions>;
  title: string;
  storyContext: string;
}

const CUBOID_PRESETS: Record<DifficultyLevel, CuboidChallengePreset[]> = {
  beginner: [
    {
      dimensions: { length: 8, width: 4, height: 2 },
      title: '智慧物流紙箱的掃描彩帶',
      storyContext:
        '校園園遊會要包裝一個長 8 公分、寬 4 公分、高 2 公分的長方體精品禮盒。設計小組想從盒子前左下角頂點 A 貼一條不中斷的螢光彩帶，緊貼盒子外表面拉到後右上角對角頂點 B，請問怎麼貼才能讓彩帶用量最省？',
    },
    {
      dimensions: { length: 12, width: 3, height: 2 },
      title: '迷你書櫃的防撞感測線',
      storyContext:
        '創客教室裡有一個長 12 公分、寬 3 公分、高 2 公分的木作模型箱。同學需要從前左下角 A 沿著木箱外表面佈設一條最省材料的感測導線至後右上角對角頂點 B，請先展開比較再計算最短導線長度。',
    },
  ],
  intermediate: [
    {
      dimensions: { length: 6, width: 4, height: 3 },
      title: '機器螞蟻的立體迷宮補給線',
      storyContext:
        '科展攤位展示一隻只能沿著外殼表面爬行的機器螞蟻，它位於一個長 6 公分、寬 4 公分、高 3 公分的透明展箱前左下角 A，必須以最短距離沿箱面爬行到後右上角對角頂點 B 領取電池補給。哪一種展開路線才是最短的呢？',
    },
    {
      dimensions: { length: 9, width: 5, height: 4 },
      title: '無人機起降箱的貼面纜線',
      storyContext:
        '學校空拍社有一個長 9 公分、寬 5 公分、高 4 公分的裝備測試盒，工程組希望沿著外表面從前左下角 A 拉一條保護線到後右上角 B（不可穿透盒內），請比較不同相鄰面展開方式並找出最短距離。',
    },
  ],
  advanced: [
    {
      dimensions: { length: 10, width: 6, height: 6 },
      title: '正四角柱展台的對稱展開謎題',
      storyContext:
        '美術館有一座長 10 公分、寬 6 公分、高 6 公分的縮尺展示櫃模型。策展團隊要從前左下角 A 沿表面貼上金色裝飾線至後右上角 B。仔細觀察這個特殊尺寸的長方體，最短路徑是否只有唯一一種展開方式？',
    },
    {
      dimensions: { length: 11, width: 7, height: 4 },
      title: '極限建築量體的太陽能走線',
      storyContext:
        '綠建築競賽中，團隊製作了一個長 11 公分、寬 7 公分、高 4 公分的建築量體模型，需從前左下角 A 沿著外牆與屋頂表面拉一條最短的微縮太陽能排線到後右上角 B。請找出最佳展開策略並計算精確與近似長度。',
    },
  ],
};

const CYLINDER_PRESETS: Record<DifficultyLevel, CylinderChallengePreset[]> = {
  beginner: [
    {
      dimensions: { radius: 3, height: 8, arcFraction: 0.5 },
      title: '校園圓柱花柱的彩繪膠帶',
      storyContext:
        '校慶佈置時，美術社要在一根底面半徑 3 公分、高 8 公分的圓柱形裝飾柱模型表面貼上斜向彩繪膠帶。膠帶從底面圓周上的起點 A 出發，緊貼圓柱側面一路貼到頂面「直徑正對面」的終點 B，請問至少需要多長的膠帶？',
    },
    {
      dimensions: { radius: 2, height: 6, arcFraction: 0.5 },
      title: '環保筆筒的螺旋織帶設計',
      storyContext:
        '家政課製作一個底面半徑 2 公分、高 6 公分的圓柱筆筒。你想從底面邊緣點 A 沿著筆筒外側面黏一條最短的裝飾織帶到頂面正對面的點 B，請試著將側面展開並求出最短長度。',
    },
  ],
  intermediate: [
    {
      dimensions: { radius: 4, height: 10, arcFraction: 0.5 },
      title: '圓柱氣象塔的檢修機器人',
      storyContext:
        '科學園區有一座縮尺圓柱氣象塔模型，底面半徑 4 公分、高 10 公分。爬壁檢修機器人停在底面圓周起點 A，需要沿著圓柱外側面以最短路徑爬到頂面正對面的感測器 B（不可穿過塔身內部）。請透過側面展開算出最短路徑。',
    },
    {
      dimensions: { radius: 5, height: 12, arcFraction: 0.5 },
      title: '光雕圓柱燈飾的 LED 燈條',
      storyContext:
        '燈光藝術節設計了一座底面半徑 5 公分、高 12 公分的圓柱光雕模型。設計師想從底部電源孔 A 沿側面拉一條最短的 LED 燈條到頂部正對面的接點 B，請問燈條最短應裁切多長？',
    },
  ],
  advanced: [
    {
      dimensions: { radius: 6, height: 15, arcFraction: 0.5 },
      title: '螺旋觀景塔的鋼索規劃',
      storyContext:
        '建築系工作坊設計了一座底面半徑 6 公分、高 15 公分的圓柱觀景塔模型。若鋼索必須緊貼塔身外側面，從底面起點 A 延伸至頂面直徑正對面 B，請比較「誤用直徑」「誤用整圈圓周」與「正確半圓周展開」三種結果的差異並求出最短鋼索長。',
    },
  ],
};

export function pickDeterministicChallengePreset(request: ChallengeGenerateRequest): {
  dimensions: CuboidDimensions | Required<CylinderDimensions>;
  fallbackTitle: string;
  fallbackStory: string;
} {
  if (request.shape === 'cuboid') {
    const pool = CUBOID_PRESETS[request.difficulty];
    // 若指定針對「展開圖重疊」或「平手」，優先挑對應題型，否則依難度穩定挑第一個
    const idx =
      request.targetMisconception === 'CUBOID_SUBOPTIMAL_UNFOLD' && pool.length > 1
        ? 1
        : 0;
    const chosen = pool[idx] ?? pool[0]!;
    return {
      dimensions: chosen.dimensions,
      fallbackTitle: chosen.title,
      fallbackStory: chosen.storyContext,
    };
  }

  const pool = CYLINDER_PRESETS[request.difficulty];
  const idx =
    request.targetMisconception === 'CYLINDER_USED_FULL_CIRCUMFERENCE' && pool.length > 1
      ? 1
      : 0;
  const chosen = pool[idx] ?? pool[0]!;
  return {
    dimensions: chosen.dimensions,
    fallbackTitle: chosen.title,
    fallbackStory: chosen.storyContext,
  };
}

export function generateMockChallengeOutput(
  request: ChallengeGenerateRequest,
  fallbackTitle: string,
  fallbackStory: string
): LlmChallengeOutput {
  const themeNote = request.themePreference
    ? `（情境主題：${request.themePreference}）`
    : '';

  const inquiryTasks: InquiryTaskItem[] =
    request.shape === 'cuboid'
      ? [
          {
            step: 1,
            prompt: '先在 3D 畫面中旋轉觀察起點 A 與終點 B，預測至少需要跨過哪兩個相鄰的面。',
            expectedConcept: '理解表面路徑不可穿透立體內部，必須轉換至相鄰面展開圖。',
          },
          {
            step: 2,
            prompt: '切換三種展開方式（前面＋右面、前面＋頂面、側面＋頂面），比較哪一種展開能讓直線距離最短。',
            expectedConcept: '比較不同展開後直角三角形的兩股，歸納出「較短兩邊相加」最短。',
          },
          {
            step: 3,
            prompt: '依據最短展開圖的兩條直角邊，列出畢氏定理算式並算出最短路徑長度。',
            expectedConcept: '運用畢氏定理 √((a+b)² + c²) 完成精確建模與計算。',
          },
        ]
      : [
          {
            step: 1,
            prompt: '將圓柱側面展開成平面長方形，觀察長方形的寬度與底面圓周長有何關係。',
            expectedConcept: '掌握圓柱側面展開寬度等於底面圓周長 2πr。',
          },
          {
            step: 2,
            prompt: '在展開圖上標出終點 B 的位置，確認水平距離是「半圓周 πr」而非「整圈 2πr」或「直徑 2r」。',
            expectedConcept: '區分半圓弧長 πr、完整圓周長 2πr 與直徑 2r 的幾何意義。',
          },
          {
            step: 3,
            prompt: '連接起點與終點形成斜邊，代入畢氏定理算出最短表面路徑（可用 π ≈ 3.14 估算）。',
            expectedConcept: '運用畢氏定理 √((πr)² + h²) 解決曲面最短路徑問題。',
          },
        ];

  return {
    title: `${fallbackTitle}${themeNote}`,
    storyContext: fallbackStory,
    inquiryTasks,
  };
}

export function buildChallengeInitialSceneActions(shape: ShapeType): SceneAction[] {
  if (shape === 'cuboid') {
    return [
      { type: 'reset_view' },
      { type: 'set_unfold', progress: 0, durationMs: 600 },
      { type: 'focus_camera', preset: 'isometric' },
      { type: 'toggle_dimension_labels', visible: true },
    ];
  }
  return [
    { type: 'reset_view' },
    { type: 'select_unfold_mode', pathId: 'cylinder_lateral' },
    { type: 'set_unfold', progress: 0, durationMs: 600 },
    { type: 'focus_camera', preset: 'isometric' },
    { type: 'toggle_dimension_labels', visible: true },
  ];
}

export function createChallengeId(shape: ShapeType, difficulty: DifficultyLevel): string {
  const suffix = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `chg_${shape}_${difficulty}_${suffix}`;
}

// ============================================================================
// 確定性學習報告指標計算與 Mock 報告生成
// ============================================================================

const IGNORED_IN_MISCONCEPTION_BREAKDOWN = new Set<MisconceptionCode>([
  'NONE_CORRECT',
  'EXPLORATION_IN_PROGRESS',
]);

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function computeReportMetrics(request: ReportSummaryRequest): {
  metrics: ReportMetrics;
  recommendedShape: ShapeType;
  recommendedDifficulty: DifficultyLevel;
  focusMisconception?: MisconceptionCode;
} {
  const { events } = request;
  const totalAttempts = events.length;
  const correctAttempts = events.filter((e) => e.isCorrect).length;
  const accuracyRate = roundNumber(correctAttempts / totalAttempts, 4);
  const averageHintLevel = roundNumber(
    events.reduce((sum, e) => sum + e.hintLevelUsed, 0) / totalAttempts,
    2
  );

  // 統計每種迷思出現次數與是否於後續事件中成功克服（同迷思最後一次出現後，有正確作答）
  const misconceptionStats = new Map<
    MisconceptionCode,
    { count: number; lastIndex: number }
  >();

  events.forEach((event, index) => {
    if (!IGNORED_IN_MISCONCEPTION_BREAKDOWN.has(event.misconceptionCode)) {
      const existing = misconceptionStats.get(event.misconceptionCode);
      if (existing) {
        existing.count += 1;
        existing.lastIndex = index;
      } else {
        misconceptionStats.set(event.misconceptionCode, {
          count: 1,
          lastIndex: index,
        });
      }
    }
  });

  const lastCorrectIndex = events.reduce(
    (lastIdx, event, idx) => (event.isCorrect ? idx : lastIdx),
    -1
  );

  const misconceptionBreakdown: MisconceptionBreakdownItem[] = [];
  const overcomeMisconceptions: MisconceptionCode[] = [];

  for (const [code, stat] of misconceptionStats.entries()) {
    const overcome = lastCorrectIndex > stat.lastIndex;
    misconceptionBreakdown.push({
      code,
      count: stat.count,
      overcome,
    });
    if (overcome) {
      overcomeMisconceptions.push(code);
    }
  }

  misconceptionBreakdown.sort((a, b) => b.count - a.count);

  // 四大數學素養面向分數計算（完全確定性）
  const spatialErrorCount =
    (misconceptionStats.get('NET_OVERLAPPING_FACES')?.count ?? 0) +
    (misconceptionStats.get('NET_INVALID_STRUCTURE')?.count ?? 0) +
    (misconceptionStats.get('CUBOID_3D_SPACE_DIAGONAL')?.count ?? 0) +
    (misconceptionStats.get('CYLINDER_USED_DIAMETER')?.count ?? 0);

  const strategyErrorCount =
    (misconceptionStats.get('CUBOID_SUBOPTIMAL_UNFOLD')?.count ?? 0) +
    (misconceptionStats.get('CYLINDER_USED_FULL_CIRCUMFERENCE')?.count ?? 0) +
    (misconceptionStats.get('CUBOID_MANHATTAN_EDGE_WALK')?.count ?? 0) +
    (misconceptionStats.get('CYLINDER_MANHATTAN_WALK')?.count ?? 0);

  const modelingErrorCount =
    (misconceptionStats.get('FORGOT_SQUARE_ROOT')?.count ?? 0) +
    (misconceptionStats.get('CYLINDER_USED_RADIUS')?.count ?? 0) +
    (misconceptionStats.get('ARITHMETIC_OR_ROUNDING_ERROR')?.count ?? 0);

  const hintPenalty = Math.max(0, (averageHintLevel - 1) * 7);

  const spatialVisualization = clampScore(
    82 + accuracyRate * 18 - spatialErrorCount * 14 - hintPenalty * 0.4
  );
  const strategyComparison = clampScore(
    80 + accuracyRate * 20 - strategyErrorCount * 15 - hintPenalty * 0.4
  );
  const pythagoreanModeling = clampScore(
    80 + accuracyRate * 20 - modelingErrorCount * 14 - hintPenalty * 0.5
  );

  const totalUniqueMisconceptions = misconceptionBreakdown.length;
  const selfCorrection =
    totalUniqueMisconceptions === 0
      ? clampScore(85 + accuracyRate * 15)
      : clampScore(
          50 +
            (overcomeMisconceptions.length / totalUniqueMisconceptions) * 45 +
            (lastCorrectIndex === totalAttempts - 1 ? 5 : 0)
        );

  const competencyScores: CompetencyScores = {
    spatialVisualization,
    strategyComparison,
    pythagoreanModeling,
    selfCorrection,
  };

  // 決定下一步推薦練習方向
  const unresolvedTop = misconceptionBreakdown.find((item) => !item.overcome);
  const focusMisconception = unresolvedTop?.code ?? misconceptionBreakdown[0]?.code;

  let recommendedShape: ShapeType;
  if (focusMisconception?.startsWith('CYLINDER_')) {
    recommendedShape = 'cylinder';
  } else if (
    focusMisconception?.startsWith('CUBOID_') ||
    focusMisconception?.startsWith('NET_')
  ) {
    recommendedShape = 'cuboid';
  } else if (request.shape === 'mixed') {
    recommendedShape = accuracyRate >= 0.75 ? 'cylinder' : 'cuboid';
  } else {
    recommendedShape =
      accuracyRate >= 0.8 && !unresolvedTop
        ? request.shape === 'cuboid'
          ? 'cylinder'
          : 'cuboid'
        : request.shape;
  }

  const recommendedDifficulty: DifficultyLevel =
    unresolvedTop || accuracyRate < 0.5
      ? 'beginner'
      : accuracyRate >= 0.8 && averageHintLevel <= 2
        ? 'advanced'
        : 'intermediate';

  return {
    metrics: {
      totalAttempts,
      correctAttempts,
      accuracyRate,
      averageHintLevel,
      misconceptionBreakdown,
      overcomeMisconceptions,
      competencyScores,
    },
    recommendedShape,
    recommendedDifficulty,
    focusMisconception,
  };
}

const MISCONCEPTION_LABELS: Record<MisconceptionCode, string> = {
  NONE_CORRECT: '答題正確',
  EXPLORATION_IN_PROGRESS: '探究進行中',
  CUBOID_SUBOPTIMAL_UNFOLD: '長方體次優展開選擇',
  CUBOID_3D_SPACE_DIAGONAL: '混淆 3D 內部空間對角線與表面路徑',
  CUBOID_MANHATTAN_EDGE_WALK: '沿稜邊相加而非斜邊直線',
  CYLINDER_USED_FULL_CIRCUMFERENCE: '圓柱誤用整圈圓周長 2πr',
  CYLINDER_USED_DIAMETER: '圓柱誤用直徑 2r 取代半圓弧長',
  CYLINDER_USED_RADIUS: '圓柱誤用半徑 r 作為水平股',
  CYLINDER_MANHATTAN_WALK: '圓柱沿弧線與高直接相加',
  FORGOT_SQUARE_ROOT: '畢氏定理忘記開根號',
  NET_OVERLAPPING_FACES: '2D 展開圖折合面重疊',
  NET_INVALID_STRUCTURE: '2D 展開圖結構缺面或未連通',
  ARITHMETIC_OR_ROUNDING_ERROR: '計算或四捨五入誤差',
  OFF_TOPIC_OR_INJECTION: '偏離探究主題',
};

export function generateMockReportOutput(
  request: ReportSummaryRequest,
  metrics: ReportMetrics,
  recommendedShape: ShapeType,
  recommendedDifficulty: DifficultyLevel,
  focusMisconception?: MisconceptionCode
): LlmReportOutput {
  const name = request.studentName ?? '同學';
  const pct = Math.round(metrics.accuracyRate * 100);

  const headline =
    metrics.accuracyRate >= 0.8
      ? `${name}展現亮眼的空間展開轉換力，精準掌握表面最短路徑！`
      : metrics.overcomeMisconceptions.length > 0
        ? `${name}成功從迷思中自我修正，逐步建立立體展開解題策略！`
        : `${name}已完成本輪立體展開探究，持續練習將更能掌握畢氏定理應用！`;

  const strengths: string[] = [];
  if (metrics.competencyScores.spatialVisualization >= 75) {
    strengths.push('能有效連結 3D 立體模型與 2D 展開圖之對應關係。');
  }
  if (metrics.competencyScores.strategyComparison >= 75) {
    strengths.push('具備比較多條展開路徑並挑選最佳策略的數學思維。');
  }
  if (metrics.overcomeMisconceptions.length > 0) {
    const overcomeNames = metrics.overcomeMisconceptions
      .map((c) => MISCONCEPTION_LABELS[c])
      .join('、');
    strengths.push(`在引導下成功克服「${overcomeNames}」，自我修正能力值得肯定。`);
  }
  if (strengths.length === 0) {
    strengths.push(`全程投入完成 ${metrics.totalAttempts} 次探究嘗試，願意透過 3D 互動檢視想法。`);
  }

  const growthAreas: string[] = [];
  const unresolved = metrics.misconceptionBreakdown.filter((m) => !m.overcome);
  if (unresolved.length > 0) {
    for (const item of unresolved.slice(0, 2)) {
      growthAreas.push(
        `建議加強釐清「${MISCONCEPTION_LABELS[item.code]}」（本次出現 ${item.count} 次）。`
      );
    }
  } else if (metrics.averageHintLevel >= 2.5) {
    growthAreas.push('可嘗試降低提示依賴，先獨立列出展開後的兩股長度再檢驗。');
  } else {
    growthAreas.push('可進一步挑戰跨形體（長方體轉圓柱或平手特殊尺寸）的進階變式題。');
  }

  const conceptualTakeaway =
    request.shape === 'cylinder'
      ? '解決圓柱表面最短路徑的關鍵在於將曲面展開為長方形，先確認起終點跨越的是半圓周 πr 或整圈 2πr，再以畢氏定理求斜邊。'
      : '解決立體表面最短路徑的核心策略是「降維展開」：將相鄰面攤平後，長方體需合併較短兩邊使 2ab 最小，圓柱則以正確弧長搭配高求斜邊。';

  const shapeLabel = recommendedShape === 'cuboid' ? '長方體' : '圓柱';
  const diffLabel =
    recommendedDifficulty === 'beginner'
      ? '基礎'
      : recommendedDifficulty === 'intermediate'
        ? '進階'
        : '挑戰';

  const recommendationReason = focusMisconception
    ? `針對本次出現過的「${MISCONCEPTION_LABELS[focusMisconception]}」，建議透過${shapeLabel}${diffLabel}素養題再次驗證展開與列式步驟。`
    : `本次整體正確率達 ${pct}%，建議挑戰${shapeLabel}${diffLabel}任務以拓展空間遷移能力。`;

  const teacherNote =
    `學生本次共進行 ${metrics.totalAttempts} 次作答（正確率 ${pct}%，平均提示層級 ${metrics.averageHintLevel}）。` +
    (unresolved.length > 0
      ? `課堂上可特別針對「${MISCONCEPTION_LABELS[unresolved[0]!.code]}」請學生口述展開圖邊長對應關係，以強化概念遷移。`
      : '學生對展開降維與畢氏定理建模已具基礎掌握，可安排其於小組內分享「為何合併較短兩邊最短」之代數理由。');

  return {
    headline,
    strengths,
    growthAreas,
    conceptualTakeaway,
    recommendationReason,
    teacherNote,
  };
}

export function buildNextRecommendationObject(
  shape: ShapeType,
  difficulty: DifficultyLevel,
  reason: string,
  focusMisconception?: MisconceptionCode
): NextChallengeRecommendation {
  return {
    shape,
    difficulty,
    ...(focusMisconception ? { focusMisconception } : {}),
    reason,
  };
}
