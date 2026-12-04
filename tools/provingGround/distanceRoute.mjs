// Native walking advances by whole game frames. A 35 cm envelope across the full traversal also catches a detour
// ending at the same spot. The tolerance is in world metres and does not expand with the route's length.
const tolerance = 0.35;
const validPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const gap = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);

export function distanceRouteError(row, metres, reference) {
  const t = row?.routeTiming;
  if (!Number.isFinite(metres) || metres <= 0 || !Number.isFinite(t?.walked) || t.walked < metres ||
      t.walked - metres > tolerance || !(t.simulationMs > 0 && t.wallMs + 0.001 >= t.simulationMs) ||
      !Number.isInteger(row.start?.frame) || !Number.isInteger(row.frames) || row.frames < 1 ||
      row.end?.frame - row.start.frame !== row.frames) return 'invalid measured distance route';
  const points = t.checkpoints;
  if (!Array.isArray(points) || points.length !== 33 || !points.every(validPoint) ||
      !validPoint(row.start?.pos) || !validPoint(row.end?.pos) ||
      gap(row.start.pos, points[0]) > 0.001 || gap(row.end.pos, points.at(-1)) > tolerance) return 'incomplete distance route trace';
  if (reference) {
    const error = distanceRouteError(reference, metres);
    if (error) return 'invalid reference: ' + error;
    if (gap(row.end.pos, reference.end.pos) > tolerance) return 'different distance route endpoint';
    const index = points.findIndex((p,i) => gap(p,reference.routeTiming.checkpoints[i]) > tolerance);
    if (index >= 0) return 'different distance route at metre ' + (metres * index / 32).toFixed(2);
  }
  return null;
}
