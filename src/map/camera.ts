import { height, width } from './projection';

export interface Point { x: number; y: number }
export interface Viewport { width: number; height: number }
export interface Camera extends Point { k: number }

export const home: Camera = { x: width / 2, y: height / 2, k: 1 };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function constrain(camera: Camera, viewport: Viewport): Camera {
  const k = clamp(camera.k, 1, 8);
  function center(value: number, size: number, span: number) {
    const edge = Math.min(size / 2, span / (2 * k));
    return clamp(value, edge, size - edge);
  }
  return { k, x: center(camera.x, width, viewport.width), y: center(camera.y, height, viewport.height) };
}

// The same world point should move from the old finger midpoint to the new one.
// from and to are in root SVG coordinates, before the camera transform.
export function navigate(camera: Camera, from: Point, to: Point, factor: number, viewport: Viewport): Camera {
  const k = clamp(camera.k * factor, 1, 8);
  return constrain({
    k,
    x: camera.x + (from.x - home.x) / camera.k - (to.x - home.x) / k,
    y: camera.y + (from.y - home.y) / camera.k - (to.y - home.y) / k,
  }, viewport);
}

export function transform(camera: Camera) {
  return 'translate(' + (home.x - camera.x * camera.k) + ' ' + (home.y - camera.y * camera.k) + ') scale(' + camera.k + ')';
}
