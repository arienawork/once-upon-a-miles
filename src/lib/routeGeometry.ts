export interface RouteSamplePoint {
  x: number;
  y: number;
  t: number;
  cumLen: number;
}

export interface RouteLeg {
  index: number;
  fromIndex: number;
  toIndex: number;
  start: [number, number];
  end: [number, number];
  control: [number, number];
  distance: number;
  isSameLocation: boolean;
  samples: RouteSamplePoint[];
  totalLength: number;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
}

export interface SampledLegPosition {
  x: number;
  y: number;
  angle: number;
  t: number;
  traveledPoints: Array<[number, number]>;
}

const SAME_LOCATION_EPSILON = 1.5;
const SAMPLE_SEGMENTS = 96;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function evalQuadraticBezier(
  p0: [number, number],
  c: [number, number],
  p1: [number, number],
  t: number,
): [number, number] {
  const mt = 1 - t;
  const x = mt * mt * p0[0] + 2 * mt * t * c[0] + t * t * p1[0];
  const y = mt * mt * p0[1] + 2 * mt * t * c[1] + t * t * p1[1];
  return [x, y];
}

function evalQuadraticDerivative(
  p0: [number, number],
  c: [number, number],
  p1: [number, number],
  t: number,
): [number, number] {
  const mt = 1 - t;
  const dx = 2 * mt * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0]);
  const dy = 2 * mt * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1]);
  return [dx, dy];
}

export function buildRouteLeg(
  index: number,
  fromIndex: number,
  toIndex: number,
  start: [number, number],
  end: [number, number],
): RouteLeg {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const distance = Math.hypot(dx, dy);

  if (distance < SAME_LOCATION_EPSILON) {
    return {
      index,
      fromIndex,
      toIndex,
      start,
      end,
      control: start,
      distance: 0,
      isSameLocation: true,
      samples: [{ x: start[0], y: start[1], t: 0, cumLen: 0 }],
      totalLength: 0,
      bounds: {
        minX: start[0],
        minY: start[1],
        maxX: start[0],
        maxY: start[1],
      },
    };
  }

  const mx = (start[0] + end[0]) / 2;
  const my = (start[1] + end[1]) / 2;

  // Perpendicular unit normal; bias upward (negative Y) for graceful northward arches
  let nx = -dy / distance;
  let ny = dx / distance;
  if (Math.abs(ny) >= 0.12) {
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
  } else if (nx < 0) {
    nx = -nx;
    ny = -ny;
  }

  const archOffset = clamp(distance * 0.22, 22, 138);
  const control: [number, number] = [mx + nx * archOffset, my + ny * archOffset];

  const samples: RouteSamplePoint[] = [];
  let cumLen = 0;
  let prevX = start[0];
  let prevY = start[1];
  let minX = start[0];
  let maxX = start[0];
  let minY = start[1];
  let maxY = start[1];

  for (let i = 0; i <= SAMPLE_SEGMENTS; i += 1) {
    const t = i / SAMPLE_SEGMENTS;
    const [x, y] = evalQuadraticBezier(start, control, end, t);
    if (i > 0) {
      cumLen += Math.hypot(x - prevX, y - prevY);
    }
    samples.push({ x, y, t, cumLen });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    prevX = x;
    prevY = y;
  }

  return {
    index,
    fromIndex,
    toIndex,
    start,
    end,
    control,
    distance,
    isSameLocation: false,
    samples,
    totalLength: cumLen,
    bounds: { minX, minY, maxX, maxY },
  };
}

export function buildRouteLegs(points: Array<[number, number]>): RouteLeg[] {
  const legs: RouteLeg[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    legs.push(buildRouteLeg(i, i, i + 1, points[i], points[i + 1]));
  }
  return legs;
}

export function sampleLegAtProgress(leg: RouteLeg, rawProgress: number): SampledLegPosition {
  const u = clamp(rawProgress, 0, 1);

  if (leg.isSameLocation || leg.totalLength <= 0 || leg.samples.length < 2) {
    return {
      x: leg.start[0],
      y: leg.start[1],
      angle: 0,
      t: u,
      traveledPoints: [leg.start],
    };
  }

  const targetLen = u * leg.totalLength;
  const samples = leg.samples;

  // Binary search for segment containing targetLen
  let low = 0;
  let high = samples.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (samples[mid].cumLen <= targetLen) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const a = samples[low];
  const b = samples[high];
  const segLen = b.cumLen - a.cumLen;
  const localFrac = segLen > 1e-6 ? clamp((targetLen - a.cumLen) / segLen, 0, 1) : 0;

  const t = a.t + (b.t - a.t) * localFrac;
  const [x, y] = evalQuadraticBezier(leg.start, leg.control, leg.end, t);
  const [dx, dy] = evalQuadraticDerivative(leg.start, leg.control, leg.end, t);
  const angle = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : 0;

  const traveledPoints: Array<[number, number]> = [];
  for (let i = 0; i <= low; i += 1) {
    traveledPoints.push([samples[i].x, samples[i].y]);
  }
  if (localFrac > 0.001 || low === 0) {
    traveledPoints.push([x, y]);
  }

  return {
    x,
    y,
    angle,
    t,
    traveledPoints,
  };
}
