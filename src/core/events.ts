export type SimEventType =
  | 'founded'
  | 'roadStart'
  | 'roadGrow'
  | 'bridge'
  | 'siteStart'
  | 'layer'
  | 'buildingDone'
  | 'demolish'
  | 'milestone';

export interface SimEvent {
  type: SimEventType;
  time: number;
  x: number;
  y: number;
  z: number;
  /** Rough size/importance (e.g. building height). */
  size: number;
  label?: string;
  id?: number;
}

/** Typed sim → observers channel. Observers only read; nothing flows back. */
export class EventBus {
  private listeners: Array<(e: SimEvent) => void> = [];
  on(fn: (e: SimEvent) => void) {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((l) => l !== fn); };
  }
  emit(e: SimEvent) {
    for (const l of this.listeners) l(e);
  }
}
