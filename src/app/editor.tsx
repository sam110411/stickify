import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Checkerboard } from '@/components/checkerboard';
import { EditorControls } from '@/components/editor/editor-controls';
import { StickerCanvas, type GestureDelta } from '@/components/editor/sticker-canvas';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  EXPORT_SIZE,
  PREVIEW_SIZE,
  type EditableStickerState,
  type StickerStyle,
  clampStyle,
  clampTransform,
  createDefaultEditableState,
  EditorHistory,
} from '@/features/editor/editor-state';
import { useTheme } from '@/hooks/use-theme';
import {
  StickerVision,
  extractNativeMessage,
  isBackgroundRemovalAvailable,
  parseVisionErrorCode,
} from '@/modules/vision';

const CANVAS_SIDE = 320;
const SYSTEM_ERROR_RED = '#ff3b30';

export default function EditorScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ uri?: string }>();
  const sourceUri = typeof params.uri === 'string' ? params.uri : undefined;

  const [cutoutUri, setCutoutUri] = useState<string | null>(null);
  const [busyRemoving, setBusyRemoving] = useState(false);
  const [busySaving, setBusySaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [visionReady] = useState(isBackgroundRemovalAvailable);

  const historyRef = useRef<EditorHistory>(new EditorHistory(createDefaultEditableState()));
  const [editable, setEditable] = useState<EditableStickerState>(() =>
    createDefaultEditableState()
  );
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const renderTokenRef = useRef(0);

  useEffect(() => {
    if (!sourceUri) {
      router.replace('/(tabs)');
    }
  }, [sourceUri, router]);

  useEffect(() => {
    const history = historyRef.current;
    return () => {
      if (history.isBatching) {
        history.cancelBatch();
      }
    };
  }, []);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyRef.current.canUndo);
    setCanRedo(historyRef.current.canRedo);
  }, []);

  const editTarget = cutoutUri ?? sourceUri;

  const renderOptions = useCallback((state: EditableStickerState, size: number) => {
    if (!editTarget) {
      return null;
    }
    return {
      uri: editTarget,
      size,
      translationX: state.transform.tx,
      translationYDown: state.transform.ty,
      scale: state.transform.scale,
      rotationRadians: state.transform.rotation,
      outlineWidth: state.style.outlineWidth,
      outlineColorHex: state.style.outlineColor,
      shadowOpacity: state.style.shadowOn ? state.style.shadowOpacity : 0,
      shadowBlur: state.style.shadowBlur,
    };
  }, [editTarget]);

  useEffect(() => {
    if (!editTarget || interacting) {
      return;
    }
    const token = ++renderTokenRef.current;
    const timer = setTimeout(() => {
      const options = renderOptions(historyRef.current.current, PREVIEW_SIZE);
      if (!options) {
        return;
      }
      StickerVision.renderSticker(options)
        .then((result) => {
          if (token === renderTokenRef.current) {
            setPreviewUri(result.uri);
          }
        })
        .catch(() => {});
    }, 160);
    return () => clearTimeout(timer);
  }, [editTarget, editable, interacting, renderOptions]);

  const applyLiveChange = useCallback(
    (next: EditableStickerState) => {
      historyRef.current.mutateLive(next);
      setEditable(next);
    },
    []
  );

  const sealChange = useCallback(() => {
    historyRef.current.endBatch();
    setEditable(historyRef.current.current);
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleGestureCommit = useCallback(
    (delta: GestureDelta) => {
      const base = historyRef.current.current;
      const next: EditableStickerState = {
        transform: clampTransform({
          tx: base.transform.tx + delta.tx,
          ty: base.transform.ty + delta.ty,
          scale: base.transform.scale * delta.scale,
          rotation: base.transform.rotation + delta.rotation,
        }),
        style: base.style,
      };
      historyRef.current.beginBatch();
      applyLiveChange(clampAll(next));
      sealChange();
      setInteracting(false);
    },
    [applyLiveChange, sealChange]
  );

  const updateStylePreview = useCallback(
    (patch: Partial<StickerStyle>) => {
      historyRef.current.beginBatch();
      const current = historyRef.current.current;
      applyLiveChange({
        transform: current.transform,
        style: clampStyle({ ...current.style, ...patch }),
      });
    },
    [applyLiveChange]
  );

  const undo = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const restored = historyRef.current.undo();
    if (restored) {
      setEditable(restored);
      syncHistoryFlags();
    }
  }, [syncHistoryFlags]);

  const redo = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const restored = historyRef.current.redo();
    if (restored) {
      setEditable(restored);
      syncHistoryFlags();
    }
  }, [syncHistoryFlags]);

  const resetAll = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    historyRef.current.commit(createDefaultEditableState());
    setEditable(historyRef.current.current);
    syncHistoryFlags();
    setResetSignal((n) => n + 1);
  }, [syncHistoryFlags]);

  const removeBackground = useCallback(async () => {
    if (busyRemoving || !sourceUri || !visionReady) {
      return;
    }
    const requestId = `bg-${Date.now()}`;
    setBusyRemoving(true);
    setErrorText(null);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const result = await StickerVision.removeBackground(sourceUri, { requestId });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCutoutUri(result.uri);
      setPreviewUri(null);
    } catch (error) {
      const code = parseVisionErrorCode(extractNativeMessage(error));
      if (code !== 'CANCELED') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      if (code === 'NO_SUBJECT_FOUND') {
        setErrorText('No clear subject was found. Try a photo with a distinct subject.');
      } else if (code === 'UNSUPPORTED_OS') {
        setErrorText('Background removal requires iOS 17 or later.');
      } else if (code !== 'CANCELED') {
        setErrorText("Couldn't process this photo. Try another one.");
      }
    } finally {
      setBusyRemoving(false);
    }
  }, [busyRemoving, sourceUri, visionReady]);

  const saveToPhotos = useCallback(async () => {
    if (busySaving || !editTarget) {
      return;
    }
    setBusySaving(true);
    setErrorText(null);
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (!permission.granted) {
        Alert.alert(
          'Photos Access Is Off',
          'Stickify needs permission to add stickers to your photo library.',
          [
            { text: 'Not Now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      const options = renderOptions(historyRef.current.current, EXPORT_SIZE);
      if (!options) {
        return;
      }
      const rendered = await StickerVision.renderSticker(options);
      await MediaLibrary.Asset.create(rendered.uri);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2200);
    } catch (error) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const code = parseVisionErrorCode(extractNativeMessage(error));
      setErrorText(
        code === 'UNSUPPORTED_OS'
          ? 'Rendering is not available in this build.'
          : "Couldn't save the sticker. Try again."
      );
    } finally {
      setBusySaving(false);
    }
  }, [busySaving, editTarget, renderOptions]);

  const close = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (router.canDismiss()) {
      router.dismiss();
    } else {
      router.replace('/(tabs)');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close editor"
          hitSlop={12}
          onPress={close}
          style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
          <SymbolView name="xmark" size={17} tintColor={theme.text} weight="semibold" />
        </Pressable>
        <ThemedText type="button">Edit Sticker</ThemedText>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.canvasArea}>
        <View>
          <Checkerboard
            width={CANVAS_SIDE}
            height={CANVAS_SIDE}
            cell={16}
            style={{ borderRadius: 20, overflow: 'hidden', position: 'absolute' }}
          />
          {editTarget ? (
            <StickerCanvas
              key={resetSignal}
              imageUri={
                previewUri ??
                editTarget
              }
              size={CANVAS_SIDE}
              onInteractStart={() => setInteracting(true)}
              onInteractEnd={() => {}}
              onCommit={handleGestureCommit}
            />
          ) : (
            <View
              style={[
                styles.canvasPlaceholder,
                { width: CANVAS_SIDE, height: CANVAS_SIDE, borderColor: theme.separator },
              ]}
            />
          )}
        </View>

        {!cutoutUri && sourceUri && visionReady ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove background"
            onPress={removeBackground}
            disabled={busyRemoving}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name="person.and.background.dotted"
              size={17}
              tintColor={theme.text}
              weight="semibold"
            />
            <ThemedText type="smallBold">
              {busyRemoving ? 'Removing background…' : 'Remove Background'}
            </ThemedText>
          </Pressable>
        ) : null}

        {errorText ? (
          <ThemedText type="small" style={{ color: SYSTEM_ERROR_RED }}>
            {errorText}
          </ThemedText>
        ) : savedFlash ? (
          <ThemedText type="small" themeColor="textSecondary">
            Saved to Photos.
          </ThemedText>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Drag, pinch and rotate to place your sticker.
          </ThemedText>
        )}
      </View>

      <EditorControls
        style={editable.style}
        canUndo={canUndo}
        canRedo={canRedo}
        busy={busyRemoving || busySaving}
        onStylePreviewChange={updateStylePreview}
        onStyleCommit={sealChange}
        onUndo={undo}
        onRedo={redo}
        onResetAll={resetAll}
        onSave={saveToPhotos}
      />

      <View style={styles.footerSpacer} />
    </SafeAreaView>
  );
}

function clampAll(state: EditableStickerState): EditableStickerState {
  return {
    transform: clampTransform(state.transform),
    style: clampStyle(state.style),
  };
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    minHeight: 44 + Spacing.two,
    gap: Spacing.three,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(120,120,128,0.24)',
  },
  pressed: {
    opacity: 0.55,
  },
  headerSpacer: {
    width: 32,
  },
  canvasArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  canvasPlaceholder: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: 10,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    backgroundColor: 'rgba(120,120,128,0.24)',
  },
  footerSpacer: {
    minHeight: Spacing.three,
  },
});
