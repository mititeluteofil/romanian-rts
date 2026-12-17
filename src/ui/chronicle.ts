import type { FactionId } from '../data/factions';

export type ChronicleTone = 'monument' | 'church' | 'era' | 'vedenie' | 'faith' | 'elimination' | 'campaign';

export interface ChronicleEntry {
  readonly id?: string;
  readonly faction: FactionId;
  readonly factionName: string;
  readonly color: string;
  readonly title: string;
  readonly joke: string;
  readonly tone: ChronicleTone;
  readonly durationMs?: number;
}

export const CHRONICLE_DEFAULT_MS = 6500;
export const MAX_CHRONICLE_QUEUE = 12;

interface ActiveEntry {
  readonly entry: ChronicleEntry;
  readonly expiresAt: number;
}

/**
 * Pure headless FIFO banner queue for global milestone & satire announcements.
 * Keeps one active entry and up to MAX_CHRONICLE_QUEUE pending entries without any DOM coupling.
 */
export class ChronicleQueue {
  private current: ActiveEntry | null = null;
  private readonly queue: ChronicleEntry[] = [];

  get active(): ChronicleEntry | null {
    return this.current?.entry ?? null;
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  enqueue(entry: ChronicleEntry, nowMs: number): boolean {
    this.tick(nowMs);
    if (entry.id && (this.current?.entry.id === entry.id || this.queue.some((q) => q.id === entry.id))) {
      return false;
    }
    if (!this.current) {
      this.activate(entry, nowMs);
      return true;
    }
    if (this.queue.length >= MAX_CHRONICLE_QUEUE) {
      this.queue.shift();
    }
    this.queue.push(entry);
    return true;
  }

  tick(nowMs: number): boolean {
    if (!this.current || !(nowMs >= this.current.expiresAt)) return false;
    this.promoteNext(nowMs);
    return true;
  }

  dismissActive(nowMs: number): boolean {
    if (!this.current) return false;
    this.promoteNext(nowMs);
    return true;
  }

  clear(): void {
    this.current = null;
    this.queue.length = 0;
  }

  private activate(entry: ChronicleEntry, nowMs: number): void {
    const duration =
      entry.durationMs !== undefined && Number.isFinite(entry.durationMs) && entry.durationMs > 0
        ? entry.durationMs
        : CHRONICLE_DEFAULT_MS;
    this.current = { entry, expiresAt: nowMs + duration };
  }

  private promoteNext(nowMs: number): void {
    const next = this.queue.shift();
    if (next) this.activate(next, nowMs);
    else this.current = null;
  }
}
