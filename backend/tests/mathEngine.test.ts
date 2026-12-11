import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeCuboid, validateCubeNet } from '../src/math/cuboidEngine.js';
import { analyzeCylinder } from '../src/math/cylinderEngine.js';

describe('contracts/api.ts zero-dependency guarantee', () => {
  it('contains zero import or require statements so frontend can copy directly', () => {
    const contractPath = path.resolve(process.cwd(), 'contracts/api.ts');
    const source = fs.readFileSync(contractPath, 'utf8');
    expect(source).not.toMatch(/^\s*import\s+/m);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });
});

describe('cuboidEngine', () => {
  it('computes all three unfolding paths and ranks correctly for asymmetric cuboid (6 x 4 x 3)', () => {
    const result = analyzeCuboid({ length: 6, width: 4, height: 3 });

    expect(result.shape).toBe('cuboid');
    expect(result.paths).toHaveLength(3);
    expect(result.hasTie).toBe(false);
    expect(result.optimalPathId).toBe('front_top');
    expect(result.optimalPathIds).toEqual(['front_top']);
    expect(result.optimalSquaredDistance).toBe(85);
    expect(result.optimalDistance).toBeCloseTo(Math.sqrt(85), 5);

    const byId = Object.fromEntries(result.paths.map((p) => [p.pathId, p]));
    expect(byId.front_right!.squaredDistance).toBe(109);
    expect(byId.front_right!.rank).toBe(3);
    expect(byId.front_right!.crossingRatio).toBeCloseTo(6 / 10, 5);

    expect(byId.front_top!.squaredDistance).toBe(85);
    expect(byId.front_top!.rank).toBe(1);
    expect(byId.front_top!.isOptimal).toBe(true);
    expect(byId.front_top!.crossingRatio).toBeCloseTo(3 / 7, 5);

    expect(byId.right_top!.squaredDistance).toBe(97);
    expect(byId.right_top!.rank).toBe(2);
    expect(byId.right_top!.crossingRatio).toBeCloseTo(3 / 9, 5);

    expect(result.spaceDiagonal).toBeCloseTo(Math.sqrt(61), 5);
    expect(result.manhattanDistance).toBe(13);
    expect(result.optimalLatex).toContain('\\sqrt{85}');
  });

  it('produces exact integer LaTeX for Pythagorean-friendly beginner cuboid (8 x 4 x 2)', () => {
    const result = analyzeCuboid({ length: 8, width: 4, height: 2 });
    expect(result.optimalPathId).toBe('front_top');
    expect(result.optimalSquaredDistance).toBe(100);
    expect(result.optimalDistance).toBe(10);
    expect(result.optimalLatex).toBe('\\sqrt{8^2 + (2 + 4)^2} = \\sqrt{100} = 10');
  });

  it('handles three-way tie on a cube (4 x 4 x 4)', () => {
    const result = analyzeCuboid({ length: 4, width: 4, height: 4 });
    expect(result.hasTie).toBe(true);
    expect(result.optimalPathIds).toEqual(['front_right', 'front_top', 'right_top']);
    expect(result.paths.every((p) => p.isOptimal && p.rank === 1)).toBe(true);
    expect(result.optimalSquaredDistance).toBe(80);
  });

  it('handles two-way tie on a square prism (6 x 6 x 3)', () => {
    const result = analyzeCuboid({ length: 6, width: 6, height: 3 });
    expect(result.hasTie).toBe(true);
    expect(result.optimalPathIds).toEqual(['front_top', 'right_top']);

    const byId = Object.fromEntries(result.paths.map((p) => [p.pathId, p]));
    expect(byId.front_top!.rank).toBe(1);
    expect(byId.right_top!.rank).toBe(1);
    expect(byId.front_right!.rank).toBe(3);
  });

  it('handles unique optimal with two tied suboptimal paths (3 x 3 x 8)', () => {
    const result = analyzeCuboid({ length: 3, width: 3, height: 8 });
    expect(result.hasTie).toBe(false);
    expect(result.optimalPathIds).toEqual(['front_right']);
    const byId = Object.fromEntries(result.paths.map((p) => [p.pathId, p]));
    expect(byId.front_right!.rank).toBe(1);
    expect(byId.front_top!.rank).toBe(2);
    expect(byId.right_top!.rank).toBe(2);
  });

  it('handles decimal dimensions and rejects non-positive inputs', () => {
    const decimalResult = analyzeCuboid({ length: 2.5, width: 1.5, height: 4.2 });
    expect(decimalResult.optimalPathId).toBe('front_right');
    expect(decimalResult.optimalDistance).toBeCloseTo(Math.hypot(4, 4.2), 5);

    expect(() => analyzeCuboid({ length: 0, width: 3, height: 4 })).toThrow(RangeError);
    expect(() => analyzeCuboid({ length: -2, width: 3, height: 4 })).toThrow(RangeError);
    expect(() => analyzeCuboid({ length: Number.NaN, width: 3, height: 4 })).toThrow(RangeError);
  });
});

describe('validateCubeNet (3D folding simulation)', () => {
  it('validates standard 1-4-1 cross cube net', () => {
    const crossNet = [
      { row: 0, col: 1 },
      { row: 1, col: 0 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 2, col: 1 },
      { row: 3, col: 1 },
    ];
    const res = validateCubeNet(crossNet);
    expect(res.isValid).toBe(true);
    expect(res.reason).toBe('VALID');
    expect(res.coveredFaces).toHaveLength(6);
    expect(res.overlappingCells).toHaveLength(0);
  });

  it('validates 2-2-2 staircase cube net', () => {
    const staircaseNet = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 2, col: 2 },
      { row: 2, col: 3 },
    ];
    const res = validateCubeNet(staircaseNet);
    expect(res.isValid).toBe(true);
    expect(res.coveredFaces).toHaveLength(6);
  });

  it('detects overlapping 2x3 block net and reports exact colliding cells', () => {
    const block2x3 = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 1, col: 0 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
    ];
    const res = validateCubeNet(block2x3);
    expect(res.isValid).toBe(false);
    expect(res.reason).toBe('OVERLAPPING_NET');
    expect(res.overlappingCells.length).toBeGreaterThanOrEqual(2);
  });

  it('detects 5-in-a-row overlapping strip net', () => {
    const strip5 = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 0, col: 3 },
      { row: 0, col: 4 },
      { row: 1, col: 0 },
    ];
    const res = validateCubeNet(strip5);
    expect(res.isValid).toBe(false);
    expect(res.reason).toBe('OVERLAPPING_NET');
  });

  it('rejects wrong face count, disconnected net, and duplicate coordinates', () => {
    expect(
      validateCubeNet([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
        { row: 0, col: 3 },
        { row: 1, col: 0 },
      ]).reason
    ).toBe('INVALID_FACE_COUNT');

    expect(
      validateCubeNet([
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
        { row: 3, col: 3 },
        { row: 3, col: 4 },
        { row: 3, col: 5 },
      ]).reason
    ).toBe('DISCONNECTED_NET');

    expect(
      validateCubeNet([
        { row: 0, col: 0 },
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
        { row: 1, col: 1 },
        { row: 2, col: 1 },
      ]).reason
    ).toBe('DUPLICATE_CELL');
  });
});

describe('cylinderEngine', () => {
  it('computes half-circumference unfolding accurately (r = 3, h = 8)', () => {
    const result = analyzeCylinder({ radius: 3, height: 8 });

    expect(result.shape).toBe('cylinder');
    expect(result.dimensions.arcFraction).toBe(0.5);
    expect(result.circumference).toBeCloseTo(6 * Math.PI, 5);
    expect(result.arcLength).toBeCloseTo(3 * Math.PI, 5);
    expect(result.arcLengthApprox314).toBeCloseTo(9.42, 5);
    expect(result.exactDistance).toBeCloseTo(Math.hypot(3 * Math.PI, 8), 5);
    expect(result.approx314Distance).toBeCloseTo(Math.hypot(9.42, 8), 5);
    expect(result.fullCircumferenceDistance).toBeCloseTo(Math.hypot(6 * Math.PI, 8), 5);
    expect(result.interiorChordDistance).toBeCloseTo(Math.hypot(6, 8), 5);
    expect(result.radiusLegDistance).toBeCloseTo(Math.hypot(3, 8), 5);
    expect(result.manhattanDistance).toBeCloseTo(3 * Math.PI + 8, 5);
    expect(result.symbolicLatex).toBe('\\sqrt{(\\pi r)^2 + h^2}');
    expect(result.unfoldedRect.startPoint2D).toEqual({ x: 0, y: 0 });
    expect(result.unfoldedRect.endPoint2D.x).toBeCloseTo(3 * Math.PI, 5);
    expect(result.unfoldedRect.endPoint2D.y).toBe(8);
  });

  it('supports full-turn wrap (arcFraction = 1) and rejects invalid inputs', () => {
    const result = analyzeCylinder({ radius: 2, height: 5, arcFraction: 1 });
    expect(result.arcLength).toBeCloseTo(4 * Math.PI, 5);
    expect(result.exactDistance).toBeCloseTo(Math.hypot(4 * Math.PI, 5), 5);
    expect(result.symbolicLatex).toBe('\\sqrt{(2\\pi r)^2 + h^2}');

    expect(() => analyzeCylinder({ radius: 0, height: 5 })).toThrow(RangeError);
    expect(() => analyzeCylinder({ radius: 2, height: -1 })).toThrow(RangeError);
    expect(() => analyzeCylinder({ radius: 2, height: 5, arcFraction: 0 })).toThrow(RangeError);
  });
});
