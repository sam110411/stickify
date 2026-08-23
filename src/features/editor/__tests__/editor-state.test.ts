import {
  EDITOR_LIMITS,
  EditorHistory,
  clampStyle,
  clampTransform,
  createDefaultEditableState,
} from '../editor-state';

describe('clampTransform', () => {
  it('clamps offsets and scale to limits', () => {
    const result = clampTransform({ tx: 9, ty: -9, scale: 99, rotation: Math.PI });
    expect(result.tx).toBe(EDITOR_LIMITS.offsetMax);
    expect(result.ty).toBe(-EDITOR_LIMITS.offsetMax);
    expect(result.scale).toBe(EDITOR_LIMITS.scaleMax);
    expect(result.rotation).toBe(Math.PI);
  });

  it('sanitizes non-finite values', () => {
    const result = clampTransform({ tx: NaN, ty: Infinity, scale: NaN, rotation: NaN });
    expect(result.tx).toBe(0);
    expect(result.ty).toBe(0);
    expect(result.scale).toBe(EDITOR_LIMITS.scaleMin);
    expect(result.rotation).toBe(0);
  });
});

describe('clampStyle', () => {
  it('clamps widths, glow, and blur', () => {
    const result = clampStyle({
      outlineWidth: 5,
      outlineColor: '#FF375F',
      glowRadius: 5,
      glowColor: '#0A84FF',
      glowOpacity: 2,
      shadowOn: true,
      shadowOpacity: 2,
      shadowBlur: 9,
    });
    expect(result.outlineWidth).toBe(EDITOR_LIMITS.outlineMax);
    expect(result.outlineColor).toBe('#ff375f');
    expect(result.glowRadius).toBe(EDITOR_LIMITS.glowRadiusMax);
    expect(result.glowColor).toBe('#0a84ff');
    expect(result.glowOpacity).toBe(1);
    expect(result.shadowOpacity).toBe(1);
    expect(result.shadowBlur).toBe(EDITOR_LIMITS.shadowBlurMax);
  });

  it('falls back to white for invalid colors', () => {
    const result = clampStyle({
      outlineWidth: 0,
      outlineColor: 'red',
      glowRadius: 0,
      glowColor: 'invalid',
      glowOpacity: 0.5,
      shadowOn: false,
      shadowOpacity: 0,
      shadowBlur: 0,
    });
    expect(result.outlineColor).toBe('#ffffff');
    expect(result.glowColor).toBe('#ffffff');
  });
});

describe('EditorHistory', () => {
  const stateA = createDefaultEditableState();
  const stateB: ReturnType<typeof createDefaultEditableState> = {
    transform: { tx: 0.1, ty: 0, scale: 1.5, rotation: 0.2 },
    style: { ...stateA.style, outlineWidth: 0.04 },
  };

  it('starts with no undo or redo available', () => {
    const history = new EditorHistory(stateA);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();
  });

  it('commit enables undo and clears redo', () => {
    const history = new EditorHistory(stateA);
    history.commit(stateB);
    expect(history.current.transform.tx).toBeCloseTo(0.1);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);

    const undone = history.undo();
    expect(undone?.transform.scale).toBe(1);
    expect(history.canRedo).toBe(true);

    const redone = history.redo();
    expect(redone?.transform.scale).toBeCloseTo(1.5);
  });

  it('batched mutations produce a single undo entry only when changed', () => {
    const history = new EditorHistory(stateA);
    history.beginBatch();
    history.mutateLive(stateB);
    history.mutateLive({
      transform: stateB.transform,
      style: { ...stateB.style, shadowOn: true },
    });
    history.endBatch();

    expect(history.canUndo).toBe(true);
    expect(history.undo()?.style.outlineWidth).toBe(0);
    expect(history.canUndo).toBe(false);

    const unchanged = new EditorHistory(stateA);
    unchanged.beginBatch();
    unchanged.mutateLive(stateA);
    unchanged.endBatch();
    expect(unchanged.canUndo).toBe(false);
  });

  it('cancelBatch discards the pending entry', () => {
    const history = new EditorHistory(stateA);
    history.beginBatch();
    history.mutateLive(stateB);
    history.cancelBatch();
    history.endBatch();
    expect(history.canUndo).toBe(false);
  });

  it('caps stored history entries', () => {
    const history = new EditorHistory(stateA);
    for (let i = 0; i < 60; i++) {
      history.commit({
        transform: { tx: i / 100, ty: 0, scale: 1, rotation: 0 },
        style: stateA.style,
      });
    }
    let steps = 0;
    while (history.undo() !== null) {
      steps++;
    }
    expect(steps).toBeLessThanOrEqual(50);
  });
});
