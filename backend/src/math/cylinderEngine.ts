import type {
  CylinderAnalysisResult,
  CylinderDimensions,
} from '../../contracts/api.js';
import { formatLatexNumber, roundNumber } from './cuboidEngine.js';

const PI_APPROX_314 = 3.14;

/**
 * 計算圓柱側面展開之表面最短路徑（預設 arcFraction = 0.5，即底面起點到頂面直徑對側之半圓周 πr 與高 h 構成直角三角形）
 * 同時提供精確 π 值與國中常用 π ≈ 3.14 近似值，及常見迷思對照值。
 */
export function analyzeCylinder(
  dimensions: CylinderDimensions
): CylinderAnalysisResult {
  const { radius: r, height: h } = dimensions;
  const arcFraction = dimensions.arcFraction ?? 0.5;

  if (
    r <= 0 ||
    h <= 0 ||
    arcFraction <= 0 ||
    !Number.isFinite(r) ||
    !Number.isFinite(h) ||
    !Number.isFinite(arcFraction)
  ) {
    throw new RangeError(
      'Cylinder dimensions (radius, height, arcFraction) must be positive finite numbers.'
    );
  }

  const circumference = 2 * Math.PI * r;
  const arcLength = arcFraction * circumference;
  const arcLengthApprox314 = arcFraction * 2 * PI_APPROX_314 * r;

  const exactSquaredDistance = arcLength * arcLength + h * h;
  const exactDistance = Math.hypot(arcLength, h);
  const approx314Distance = Math.hypot(arcLengthApprox314, h);

  // 常見迷思對照距離
  const fullCircumferenceDistance = Math.hypot(circumference, h);
  const interiorChordDistance = Math.hypot(2 * r, h);
  const radiusLegDistance = Math.hypot(r, h);
  const manhattanDistance = arcLength + h;

  const rStr = formatLatexNumber(r, 3);
  const hStr = formatLatexNumber(h, 3);
  const exactStr = formatLatexNumber(exactDistance, 2);
  const approx314Str = formatLatexNumber(approx314Distance, 2);

  // 組合符合國中課本習慣之 LaTeX 公式
  const piCoeff = 2 * arcFraction;
  const isHalfTurn = Math.abs(arcFraction - 0.5) < 1e-9;
  const isFullTurn = Math.abs(arcFraction - 1) < 1e-9;

  let symbolicLatex: string;
  let substitutedLatex: string;
  let approx314Latex: string;

  if (isHalfTurn) {
    const rPiTerm = r === 1 ? '\\pi' : `${rStr}\\pi`;
    symbolicLatex = '\\sqrt{(\\pi r)^2 + h^2}';
    substitutedLatex = `\\sqrt{(${rPiTerm})^2 + ${hStr}^2} \\approx ${exactStr}`;
    approx314Latex = `\\sqrt{(3.14 \\times ${rStr})^2 + ${hStr}^2} \\approx ${approx314Str}`;
  } else if (isFullTurn) {
    const twoRStr = formatLatexNumber(2 * r, 3);
    symbolicLatex = '\\sqrt{(2\\pi r)^2 + h^2}';
    substitutedLatex = `\\sqrt{(${twoRStr}\\pi)^2 + ${hStr}^2} \\approx ${exactStr}`;
    approx314Latex = `\\sqrt{(2 \\times 3.14 \\times ${rStr})^2 + ${hStr}^2} \\approx ${approx314Str}`;
  } else {
    const coeffStr = formatLatexNumber(piCoeff, 3);
    const arcPiCoeffStr = formatLatexNumber(piCoeff * r, 3);
    symbolicLatex = `\\sqrt{(${coeffStr}\\pi r)^2 + h^2}`;
    substitutedLatex = `\\sqrt{(${arcPiCoeffStr}\\pi)^2 + ${hStr}^2} \\approx ${exactStr}`;
    approx314Latex = `\\sqrt{(${arcPiCoeffStr} \\times 3.14)^2 + ${hStr}^2} \\approx ${approx314Str}`;
  }

  return {
    shape: 'cylinder',
    dimensions: {
      radius: roundNumber(r),
      height: roundNumber(h),
      arcFraction: roundNumber(arcFraction),
    },
    circumference: roundNumber(circumference),
    arcLength: roundNumber(arcLength),
    arcLengthApprox314: roundNumber(arcLengthApprox314),
    exactSquaredDistance: roundNumber(exactSquaredDistance),
    exactDistance: roundNumber(exactDistance),
    approx314Distance: roundNumber(approx314Distance),
    fullCircumferenceDistance: roundNumber(fullCircumferenceDistance),
    interiorChordDistance: roundNumber(interiorChordDistance),
    radiusLegDistance: roundNumber(radiusLegDistance),
    manhattanDistance: roundNumber(manhattanDistance),
    symbolicLatex,
    substitutedLatex,
    approx314Latex,
    unfoldedRect: {
      width: roundNumber(circumference),
      height: roundNumber(h),
      startPoint2D: { x: 0, y: 0 },
      endPoint2D: { x: roundNumber(arcLength), y: roundNumber(h) },
    },
  };
}
