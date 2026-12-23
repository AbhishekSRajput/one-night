import { Fn, cross, dFdx, dFdy, dot, faceDirection, normalView, normalize, positionView } from 'three/tsl';

/** Tilts the surface to follow a height in metres, so light catches every ripple and grain. */
export const relief = Fn(([height]) => {
  const across = dFdx(positionView);
  const down = dFdy(positionView);
  const a = cross(down, normalView);
  const b = cross(normalView, across);
  const area = dot(across, a).mul(faceDirection);
  const slope = a.mul(dFdx(height)).add(b.mul(dFdy(height))).mul(area.sign());
  return normalize(normalView.mul(area.abs()).sub(slope));
});
