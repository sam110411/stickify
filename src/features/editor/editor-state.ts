export interface StickerTransform {
  /** Horizontal offset as a fraction of the output canvas side. */
  tx: number;
  /** Vertical offset as a fraction of the output canvas side, down-positive. */
  ty: number;
  scale: number;
  /** Radians, clockwise-positive on screen. */
  rotation: number;
}

export interface StickerStyle {
  /** Outline stroke width as a fraction of the output canvas side (0 disables). */
  outlineWidth: number;
  outlineColor: string;
  /** Soft glow radius as a fraction of the output canvas side (0 disables). */
  glowRadius: number;
  glowColor: string;
  glowOpacity: number;
  shadowOn: boolean;
  shadowOpacity: number;
  shadowBlur: number;
}

export interface EditableStickerState {
  transform: StickerTransform;
  style: StickerStyle;
}

export const EDITOR_LIMITS = {
  scaleMin: 0.2,
  scaleMax: 5,
  offsetMax: 1,
  outlineMax: 0.08,
  glowRadiusMax: 0.08,
  shadowBlurMax: 0.06,
} as const;

export const EXPORT_SIZE = 1024;
export const PREVIEW_SIZE = 640;

export function createDefaultEditableState(): EditableStickerState {
  return {
    transform: { tx: 0, ty: 0, scale: 1, rotation: 0 },
    style: {
      outlineWidth: 0,
      outlineColor: '#ffffff',
      glowRadius: 0,
      glowColor: '#ffffff',
      glowOpacity: 0.85,
      shadowOn: false,
      shadowOpacity: 0.45,
      shadowBlur: 0.02,
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min <= 0 && max >= 0 ? 0 : min;
  }
  return Math.min(Math.max(value, min), max);
}

export function clampTransform(transform: StickerTransform): StickerTransform {
  return {
    tx: clamp(transform.tx, -EDITOR_LIMITS.offsetMax, EDITOR_LIMITS.offsetMax),
    ty: clamp(transform.ty, -EDITOR_LIMITS.offsetMax, EDITOR_LIMITS.offsetMax),
    scale: clamp(transform.scale, EDITOR_LIMITS.scaleMin, EDITOR_LIMITS.scaleMax),
    rotation: Number.isFinite(transform.rotation)
      ? transform.rotation
      : 0,
  };
}

export function clampStyle(style: StickerStyle): StickerStyle {
  return {
    outlineWidth: clamp(style.outlineWidth, 0, EDITOR_LIMITS.outlineMax),
    outlineColor: /^#[0-9a-fA-F]{6}$/.test(style.outlineColor)
      ? style.outlineColor.toLowerCase()
      : '#ffffff',
    glowRadius: clamp(style.glowRadius, 0, EDITOR_LIMITS.glowRadiusMax),
    glowColor: /^#[0-9a-fA-F]{6}$/.test(style.glowColor)
      ? style.glowColor.toLowerCase()
      : '#ffffff',
    glowOpacity: clamp(style.glowOpacity, 0, 1),
    shadowOn: Boolean(style.shadowOn),
    shadowOpacity: clamp(style.shadowOpacity, 0, 1),
    shadowBlur: clamp(style.shadowBlur, 0, EDITOR_LIMITS.shadowBlurMax),
  };
}

const MAX_HISTORY_ENTRIES = 50;

/**
 * Undo/redo container with batched mutations so continuous gestures and
 * sliders produce one history entry per interaction instead of one per frame.
 */
export class EditorHistory {
  private past: EditableStickerState[] = [];
  private future: EditableStickerState[] = [];
  private batchStart: EditableStickerState | null = null;

  constructor(private presentState: EditableStickerState) {}

  get current(): EditableStickerState {
    return this.presentState;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get isBatching(): boolean {
    return this.batchStart !== null;
  }

  beginBatch(): void {
    if (this.batchStart === null) {
      this.batchStart = structuredClone(this.presentState);
    }
  }

  mutateLive(next: EditableStickerState): void {
    this.presentState = next;
  }

  cancelBatch(): void {
    this.batchStart = null;
  }

  endBatch(): void {
    const start = this.batchStart;
    this.batchStart = null;
    if (!start || JSON.stringify(start) === JSON.stringify(this.presentState)) {
      return;
    }
    this.past.push(start);
    if (this.past.length > MAX_HISTORY_ENTRIES) {
      this.past.shift();
    }
    this.future = [];
  }

  commit(next: EditableStickerState): void {
    this.beginBatch();
    this.mutateLive(next);
    this.endBatch();
  }

  undo(): EditableStickerState | null {
    const previous = this.past.pop();
    if (!previous) {
      return null;
    }
    this.future.push(this.presentState);
    this.presentState = previous;
    return this.presentState;
  }

  redo(): EditableStickerState | null {
    const next = this.future.pop();
    if (!next) {
      return null;
    }
    this.past.push(this.presentState);
    this.presentState = next;
    return this.presentState;
  }
}
