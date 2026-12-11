import type {
  CuboidAnalysisResult,
  CuboidDimensions,
  CuboidPathId,
  CuboidUnfoldPath,
  FaceId,
  NetCell,
  NetValidationResult,
} from '../../contracts/api.js';

const EPSILON = 1e-9;

export function roundNumber(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatLatexNumber(value: number, maxDecimals = 2): string {
  const rounded = roundNumber(value, maxDecimals);
  if (Number.isInteger(rounded)) {
    return String(rounded);
  }
  return rounded.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

function isExactIntegerSquare(value: number): boolean {
  const roundedInt = Math.round(value);
  if (Math.abs(value - roundedInt) > 1e-7 || roundedInt < 0) {
    return false;
  }
  const root = Math.round(Math.sqrt(roundedInt));
  return root * root === roundedInt;
}

function formatSqrtLatex(
  expressionInside: string,
  squaredDistance: number,
  distance: number
): string {
  const sqStr = formatLatexNumber(squaredDistance, 4);
  if (isExactIntegerSquare(squaredDistance)) {
    const exactRoot = Math.round(Math.sqrt(Math.round(squaredDistance)));
    return `\\sqrt{${expressionInside}} = \\sqrt{${sqStr}} = ${exactRoot}`;
  }
  return `\\sqrt{${expressionInside}} = \\sqrt{${sqStr}} \\approx ${formatLatexNumber(distance, 2)}`;
}

// ============================================================================
// 2D 網格展開圖 3D 折疊模擬檢核（確定性偵測重疊、缺面、不連通）
// ============================================================================

type Vec3 = readonly [number, number, number];

interface FoldFrame {
  normal: Vec3;
  right: Vec3;
  down: Vec3;
}

function negate(v: Vec3): Vec3 {
  return [
    v[0] === 0 ? 0 : -v[0],
    v[1] === 0 ? 0 : -v[1],
    v[2] === 0 ? 0 : -v[2],
  ];
}

function normalToFaceId(n: Vec3): FaceId {
  const [x, y, z] = n;
  if (z === 1) return 'front';
  if (z === -1) return 'back';
  if (x === 1) return 'right';
  if (x === -1) return 'left';
  if (y === 1) return 'top';
  return 'bottom';
}

function stepFrame(frame: FoldFrame, dRow: number, dCol: number): FoldFrame {
  if (dCol === 1 && dRow === 0) {
    // 往右展開 (+col)：新面折向盒內 (-normal)
    return {
      normal: frame.right,
      right: negate(frame.normal),
      down: frame.down,
    };
  }
  if (dCol === -1 && dRow === 0) {
    // 往左展開 (-col)
    return {
      normal: negate(frame.right),
      right: frame.normal,
      down: frame.down,
    };
  }
  if (dRow === 1 && dCol === 0) {
    // 往下展開 (+row)
    return {
      normal: frame.down,
      right: frame.right,
      down: negate(frame.normal),
    };
  }
  // 往上展開 (-row)
  return {
    normal: negate(frame.down),
    right: frame.right,
    down: frame.normal,
  };
}

/**
 * 將 2D 網格座標透過 BFS 進行 90 度 3D 折疊模擬，確定性判斷是否可折成完整 6 面正方體/長方體。
 */
export function validateCubeNet(cells: NetCell[]): NetValidationResult {
  const cellKey = (c: NetCell): string => `${c.row},${c.col}`;

  // 1. 檢查是否有重複座標格
  const uniqueMap = new Map<string, NetCell>();
  const duplicates: NetCell[] = [];
  for (const cell of cells) {
    const key = cellKey(cell);
    if (uniqueMap.has(key)) {
      duplicates.push(cell);
    } else {
      uniqueMap.set(key, cell);
    }
  }

  if (duplicates.length > 0) {
    return {
      isValid: false,
      reason: 'DUPLICATE_CELL',
      faceCount: uniqueMap.size,
      coveredFaces: [],
      overlappingCells: duplicates,
      message: '展開圖包含重複的網格座標，請確認每個面皆位於不同格位。',
    };
  }

  // 2. 檢查面數是否為 6
  if (cells.length !== 6) {
    return {
      isValid: false,
      reason: 'INVALID_FACE_COUNT',
      faceCount: cells.length,
      coveredFaces: [],
      overlappingCells: [],
      message: `立體展開圖必須恰好包含 6 個面，目前共有 ${cells.length} 個面。`,
    };
  }

  // 3. BFS 連通性檢核 + 3D 法向量折疊模擬
  const startCell = cells[0]!;
  const startKey = cellKey(startCell);

  const initialFrame: FoldFrame = {
    normal: [0, 0, 1], // front
    right: [1, 0, 0],
    down: [0, -1, 0],
  };

  const visited = new Map<string, FoldFrame>();
  visited.set(startKey, initialFrame);

  const queue: NetCell[] = [startCell];
  const directions: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentFrame = visited.get(cellKey(current))!;

    for (const [dRow, dCol] of directions) {
      const nextKey = `${current.row + dRow},${current.col + dCol}`;
      const neighbor = uniqueMap.get(nextKey);
      if (neighbor && !visited.has(nextKey)) {
        visited.set(nextKey, stepFrame(currentFrame, dRow, dCol));
        queue.push(neighbor);
      }
    }
  }

  if (visited.size < cells.length) {
    const covered = Array.from(
      new Set(Array.from(visited.values()).map((f) => normalToFaceId(f.normal)))
    );
    return {
      isValid: false,
      reason: 'DISCONNECTED_NET',
      faceCount: cells.length,
      coveredFaces: covered,
      overlappingCells: [],
      message: '展開圖中存在未相連的孤立面，無法沿摺痕連續折合成一個立體。',
    };
  }

  // 4. 檢查折疊後是否有兩個以上的格位落於同一 3D 面（重疊）
  const faceToCells = new Map<FaceId, NetCell[]>();
  for (const cell of cells) {
    const frame = visited.get(cellKey(cell))!;
    const faceId = normalToFaceId(frame.normal);
    const list = faceToCells.get(faceId) ?? [];
    list.push(cell);
    faceToCells.set(faceId, list);
  }

  const overlappingCells: NetCell[] = [];
  for (const [, mappedCells] of faceToCells.entries()) {
    if (mappedCells.length > 1) {
      overlappingCells.push(...mappedCells);
    }
  }

  const coveredFaces = Array.from(faceToCells.keys());

  if (overlappingCells.length > 0 || coveredFaces.length < 6) {
    return {
      isValid: false,
      reason: 'OVERLAPPING_NET',
      faceCount: cells.length,
      coveredFaces,
      overlappingCells,
      message: `此展開圖折合後會發生面重疊，僅覆蓋 ${coveredFaces.length} 個不同方向的面，無法圍成封閉立體。`,
    };
  }

  return {
    isValid: true,
    reason: 'VALID',
    faceCount: 6,
    coveredFaces,
    overlappingCells: [],
    message: '此展開圖六個面連通且折合後互不重疊，為合法展開圖。',
  };
}

// ============================================================================
// 長方體三種表面展開最短路徑計算引擎
// ============================================================================

/**
 * 計算長方體對角頂點間三種表面展開路徑（front_right / front_top / right_top）、
 * 最佳路徑集合（含正方體/正四角柱平手處理）、摺痕交點與 LaTeX 公式。
 */
export function analyzeCuboid(
  dimensions: CuboidDimensions,
  netCells?: NetCell[]
): CuboidAnalysisResult {
  const { length: L, width: W, height: H } = dimensions;

  if (L <= 0 || W <= 0 || H <= 0 || !Number.isFinite(L) || !Number.isFinite(W) || !Number.isFinite(H)) {
    throw new RangeError('Cuboid dimensions (length, width, height) must be positive finite numbers.');
  }

  const lStr = formatLatexNumber(L, 3);
  const wStr = formatLatexNumber(W, 3);
  const hStr = formatLatexNumber(H, 3);

  interface RawPathSpec {
    pathId: CuboidPathId;
    label: string;
    legA: number;
    legB: number;
    legAExpression: string;
    legBExpression: string;
    symbolicLatex: string;
    substitutedInside: string;
    sharedEdgeAxis: 'length' | 'width' | 'height';
    traversedFaces: [FaceId, FaceId];
    equivalentFacePair: [FaceId, FaceId];
    crossingRatio: number;
    creaseCrossing2D: { x: number; y: number };
  }

  const rawSpecs: RawPathSpec[] = [
    {
      pathId: 'front_right',
      label: '前面＋右面展開（跨過「高 H」摺痕）',
      legA: L + W,
      legB: H,
      legAExpression: 'L + W',
      legBExpression: 'H',
      symbolicLatex: '\\sqrt{(L + W)^2 + H^2}',
      substitutedInside: `(${lStr} + ${wStr})^2 + ${hStr}^2`,
      sharedEdgeAxis: 'height',
      traversedFaces: ['front', 'right'],
      equivalentFacePair: ['left', 'back'],
      crossingRatio: L / (L + W),
      creaseCrossing2D: { x: L, y: (H * L) / (L + W) },
    },
    {
      pathId: 'front_top',
      label: '前面＋頂面展開（跨過「長 L」摺痕）',
      legA: L,
      legB: H + W,
      legAExpression: 'L',
      legBExpression: 'H + W',
      symbolicLatex: '\\sqrt{L^2 + (H + W)^2}',
      substitutedInside: `${lStr}^2 + (${hStr} + ${wStr})^2`,
      sharedEdgeAxis: 'length',
      traversedFaces: ['front', 'top'],
      equivalentFacePair: ['bottom', 'back'],
      crossingRatio: H / (H + W),
      creaseCrossing2D: { x: (L * H) / (H + W), y: H },
    },
    {
      pathId: 'right_top',
      label: '左面＋頂面展開（等效底面＋右面，跨過「寬 W」摺痕）',
      legA: W,
      legB: L + H,
      legAExpression: 'W',
      legBExpression: 'L + H',
      symbolicLatex: '\\sqrt{W^2 + (L + H)^2}',
      substitutedInside: `${wStr}^2 + (${lStr} + ${hStr})^2`,
      sharedEdgeAxis: 'width',
      traversedFaces: ['left', 'top'],
      equivalentFacePair: ['bottom', 'right'],
      crossingRatio: H / (L + H),
      creaseCrossing2D: { x: (W * H) / (L + H), y: H },
    },
  ];

  const computedRaw = rawSpecs.map((spec) => {
    const squaredDistance = spec.legA * spec.legA + spec.legB * spec.legB;
    const distance = Math.hypot(spec.legA, spec.legB);
    return { spec, squaredDistance, distance };
  });

  const minSquared = Math.min(...computedRaw.map((item) => item.squaredDistance));
  const tieTolerance = EPSILON * Math.max(1, minSquared);

  const paths: CuboidUnfoldPath[] = computedRaw.map(({ spec, squaredDistance, distance }) => {
    const isOptimal = Math.abs(squaredDistance - minSquared) <= tieTolerance;
    const strictlyShorterCount = computedRaw.filter(
      (other) => other.squaredDistance < squaredDistance - tieTolerance
    ).length;
    const rank = (strictlyShorterCount + 1) as 1 | 2 | 3;

    return {
      pathId: spec.pathId,
      label: spec.label,
      legA: roundNumber(spec.legA),
      legB: roundNumber(spec.legB),
      legAExpression: spec.legAExpression,
      legBExpression: spec.legBExpression,
      squaredDistance: roundNumber(squaredDistance),
      distance: roundNumber(distance),
      symbolicLatex: spec.symbolicLatex,
      substitutedLatex: formatSqrtLatex(spec.substitutedInside, squaredDistance, distance),
      isOptimal,
      rank,
      sharedEdgeAxis: spec.sharedEdgeAxis,
      traversedFaces: spec.traversedFaces,
      equivalentFacePair: spec.equivalentFacePair,
      crossingRatio: roundNumber(spec.crossingRatio),
      unfoldedStart2D: { x: 0, y: 0 },
      unfoldedEnd2D: { x: roundNumber(spec.legA), y: roundNumber(spec.legB) },
      creaseCrossing2D: {
        x: roundNumber(spec.creaseCrossing2D.x),
        y: roundNumber(spec.creaseCrossing2D.y),
      },
    };
  });

  const optimalPaths = paths.filter((p) => p.isOptimal);
  const primaryOptimal = optimalPaths[0]!;
  const optimalPathIds = optimalPaths.map((p) => p.pathId);

  const spaceSquared = L * L + W * W + H * H;
  const spaceDiagonal = Math.sqrt(spaceSquared);
  const manhattanDistance = L + W + H;

  const result: CuboidAnalysisResult = {
    shape: 'cuboid',
    dimensions: {
      length: roundNumber(L),
      width: roundNumber(W),
      height: roundNumber(H),
    },
    paths,
    optimalPathId: primaryOptimal.pathId,
    optimalPathIds,
    hasTie: optimalPathIds.length > 1,
    optimalDistance: primaryOptimal.distance,
    optimalSquaredDistance: primaryOptimal.squaredDistance,
    optimalLatex: primaryOptimal.substitutedLatex,
    generalRuleLatex:
      'd_{\\min} = \\sqrt{(a + b)^2 + c^2},\\quad a \\le b \\le c',
    spaceDiagonal: roundNumber(spaceDiagonal),
    spaceDiagonalLatex: formatSqrtLatex(
      `${lStr}^2 + ${wStr}^2 + ${hStr}^2`,
      spaceSquared,
      spaceDiagonal
    ),
    manhattanDistance: roundNumber(manhattanDistance),
  };

  if (netCells && netCells.length > 0) {
    result.netValidation = validateCubeNet(netCells);
  }

  return result;
}
