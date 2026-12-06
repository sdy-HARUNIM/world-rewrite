import { useEffect, useRef, useState } from 'react';
import { constrain, home, navigate, type Point } from './camera';
import { Gestures } from './gestures';

export function useMapCamera(onTap: (target: Element, point: Point) => void) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [camera, setCamera] = useState(home);
  const [screenScale, setScreenScale] = useState(1);
  const current = useRef(home);
  const viewport = useRef({ width: 1000, height: 500 });
  const tap = useRef(onTap);
  useEffect(() => { tap.current = onTap; }, [onTap]);

  useEffect(() => {
    const svg = svgRef.current!;
    let frame = 0;
    function paint() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; setCamera(current.current); });
    }
    function move(from: Point, to: Point, factor: number) {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const inverse = matrix.inverse();
      const root = (p: Point) => new DOMPoint(p.x, p.y).matrixTransform(inverse);
      current.current = navigate(current.current, root(from), root(to), factor, viewport.current);
      paint();
    }
    const gestures = new Gestures(move);
    const client = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
    function down(e: PointerEvent) {
      if (e.button !== 0) return;
      gestures.down(e.pointerId, client(e), e.timeStamp);
      svg.setPointerCapture(e.pointerId);
    }
    function track(e: PointerEvent) {
      for (const sample of e.getCoalescedEvents?.() ?? []) gestures.move(e.pointerId, client(sample));
      gestures.move(e.pointerId, client(e));
    }
    function up(e: PointerEvent) {
      if (gestures.up(e.pointerId, client(e), e.timeStamp)) {
        const target = document.elementFromPoint(e.clientX, e.clientY);
        if (target && svg.contains(target)) tap.current(target, client(e));
      }
      if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    }
    function cancel(e: PointerEvent) { gestures.cancel(e.pointerId); }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1;
      const anchor = { x: e.clientX, y: e.clientY };
      move(anchor, anchor, Math.exp(-Math.max(-800, Math.min(800, e.deltaY * unit)) * 0.002));
    }
    function resize() {
      const rect = svg.getBoundingClientRect();
      const scale = svg.getScreenCTM()?.a;
      if (!scale || !rect.width || !rect.height) return;
      gestures.reset();
      viewport.current = { width: rect.width / scale, height: rect.height / scale };
      current.current = constrain(current.current, viewport.current);
      setScreenScale(scale);
      paint();
    }
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', track);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', cancel);
    svg.addEventListener('lostpointercapture', cancel);
    svg.addEventListener('wheel', wheel, { passive: false });
    const observer = new ResizeObserver(resize);
    observer.observe(svg);
    resize();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      gestures.reset();
      svg.removeEventListener('pointerdown', down);
      svg.removeEventListener('pointermove', track);
      svg.removeEventListener('pointerup', up);
      svg.removeEventListener('pointercancel', cancel);
      svg.removeEventListener('lostpointercapture', cancel);
      svg.removeEventListener('wheel', wheel);
    };
  }, []);

  function zoom(factor: number) {
    current.current = navigate(current.current, home, home, factor, viewport.current);
    setCamera(current.current);
  }
  function reset() {
    current.current = home;
    setCamera(home);
  }
  return { svgRef, camera, screenScale, zoom, reset };
}
