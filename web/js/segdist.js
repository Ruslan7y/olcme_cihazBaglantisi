/** Noktanın doğru parçasına uzaklığı ve izdüşüm oranı. */
export function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}
