import type { Point } from './camera';

export const TAP_DISTANCE = 8;
export const TAP_DURATION = 300;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

interface Contact {
  start: Point;
  last: Point;
  time: number;
  maxDistance: number;
  moved: boolean;
}

export class Gestures {
  private contacts = new Map<number, Contact>();
  constructor(private motion: (from: Point, to: Point, scale: number) => void) {}

  down(id: number, point: Point, time: number) {
    if (this.contacts.has(id)) return;
    this.contacts.set(id, { start: point, last: point, time, maxDistance: 0, moved: false });
    if (this.contacts.size > 1) for (const contact of this.contacts.values()) contact.moved = true;
  }

  move(id: number, point: Point) {
    const contact = this.contacts.get(id);
    if (!contact) return;
    const previous = contact.last;
    contact.last = point;
    contact.maxDistance = Math.max(contact.maxDistance, distance(point, contact.start));
    if (distance(previous, point) === 0) return;
    if (this.contacts.size === 1) {
      if (!contact.moved && contact.maxDistance <= TAP_DISTANCE) return;
      this.motion(contact.moved ? previous : contact.start, point, 1);
      contact.moved = true;
      return;
    }
    const [a, b] = this.contacts.values();
    if (!a || !b || (contact !== a && contact !== b)) return;
    const other = contact === a ? b.last : a.last;
    const before = distance(previous, other);
    const after = distance(point, other);
    this.motion(midpoint(previous, other), midpoint(point, other), before > 0 && after > 0 ? after / before : 1);
  }

  up(id: number, point: Point, time: number): boolean {
    this.move(id, point);
    const contact = this.contacts.get(id);
    this.contacts.delete(id);
    return !!contact && !contact.moved && time - contact.time <= TAP_DURATION;
  }

  cancel(id: number) { return this.contacts.delete(id); }
  reset() { this.contacts.clear(); }
}
