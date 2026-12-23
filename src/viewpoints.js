// The same views at the same moments, so pictures can be compared from stage to stage.
const PI = Math.PI;
export const VIEWPOINTS = {
  'beach-afternoon': { time: 60, x: -9, y: 1.7, z: 7, yaw: PI + 0.35, pitch: -0.06 },
  'beach-golden': { time: 520, x: 3, y: 1.6, z: 8, yaw: PI + 0.42, pitch: -0.03 },
  'sitting-down': { time: 560, x: -3.4, y: 1.45, z: 4.9, yaw: PI + 0.06, pitch: -0.02, fov: 44 },
  'beach-sunset': { time: 690, x: -5, y: 1.5, z: 7.4, yaw: PI + 0.5, pitch: -0.02 },
  'camp-golden': { time: 480, x: 9, y: 1.9, z: 11, yaw: 0.72, pitch: -0.05, fire: 3 },
  'forest-afternoon': { time: 200, x: 4, y: 1.7, z: -9, yaw: 0.25, pitch: 0.04 },
  'forest-deep': { time: 380, x: -9, y: 1.6, z: -27, yaw: 2.5, pitch: -0.05 },
  'cliff-side': { time: 430, x: 28, y: 1.6, z: 3, yaw: -1.35, pitch: 0.06, fov: 58 },
  'whole-cove': { time: 500, x: -30, y: 14, z: 44, yaw: -0.55, pitch: -0.2, fov: 58 },
  'shore-close': { time: 420, x: 16, y: 1.2, z: 13.2, yaw: PI + 1.05, pitch: -0.16 },
  'camp-dusk': { time: 775, x: 6, y: 1.8, z: 7.5, yaw: 0.68, pitch: -0.06, fire: 4 },
  'camp-storm': { time: 900, x: 5.5, y: 1.8, z: 6.5, yaw: 0.68, pitch: -0.07, fire: 4 },
  'starry-night': { time: 1440 + 900, x: -4, y: 1.5, z: 6.6, yaw: PI + 0.12, pitch: 0.2, fov: 62 },
  'camp-stars': { time: 1440 + 905, x: 6.5, y: 1.7, z: 8, yaw: 0.68, pitch: 0.05, fire: 4 },
  'cold-night': { time: 1440 + 930, x: 2.4, y: 1.5, z: 12.2, yaw: 1.15, pitch: -0.02, fov: 34, warmth: 8, standing: true },
  'late-morning': { time: 1260, x: -9, y: 1.7, z: 7, yaw: PI + 0.35, pitch: -0.05 },
  'beach-dawn': { time: 1076, x: -2, y: 1.6, z: 8, yaw: PI - 0.5, pitch: -0.02 },
};
