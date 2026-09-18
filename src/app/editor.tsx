import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Checkerboard } from '@/components/checkerboard';
import { CropModal } from '@/components/editor/crop-modal';
import { EditorControls } from '@/components/editor/editor-controls';
import { StickerCanvas } from '@/components/editor/sticker-canvas';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  EXPORT_SIZE,
  type EditableStickerState,
  type StickerStyle,
  type StickerTransform,
  clampStyle,
  clampTransform,
  createDefaultEditableState,
  EditorHistory,
} from '@/features/editor/editor-state';
import { StickerRepository } from '@/db/sticker-repository';
import { StickerRecord } from '@/db/types';
import { ExportPromptModal } from '@/components/export/export-prompt-modal';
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
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ uri?: string }>();
  const initialSourceUri = typeof params.uri === 'string' ? params.uri : undefined;
  const [sourceImageUri, setSourceImageUri] = useState<string | undefined>(initialSourceUri);
  const [cutoutUri, setCutoutUri] = useState<string | null>(null);

  const [busyRemoving, setBusyRemoving] = useState(false);
  const [busySaving, setBusySaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [visionReady] = useState(isBackgroundRemovalAvailable);
  const [cropModalVisible, setCropModalVisible] = useState(false);

  const historyRef = useRef<EditorHistory>(new EditorHistory(createDefaultEditableState()));
  const [editable, setEditable] = useState<EditableStickerState>(createDefaultEditableState);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const activeImageUri = cutoutUri || sourceImageUri;

  useEffect(() => {
    if (!initialSourceUri) {
      router.replace('/(tabs)');
    }
  }, [initialSourceUri, router]);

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

  const renderOptions = useCallback((state: EditableStickerState, size: number) => {
    if (!activeImageUri) {
      return null;
    }
    return {
      uri: activeImageUri,
      size,
      translationX: state.transform.tx,
      translationYDown: state.transform.ty,
      scale: state.transform.scale,
      rotationRadians: state.transform.rotation,
      outlineWidth: state.style.outlineWidth,
      outlineColorHex: state.style.outlineColor,
      glowRadius: state.style.glowRadius,
      glowColorHex: state.style.glowColor,
      glowOpacity: state.style.glowOpacity,
      shadowOpacity: state.style.shadowOn ? state.style.shadowOpacity : 0,
      shadowBlur: state.style.shadowBlur,
    };
  }, [activeImageUri]);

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

  const handleTransformCommit = useCallback(
    (nextTransform: StickerTransform) => {
      const base = historyRef.current.current;
      historyRef.current.beginBatch();
      applyLiveChange({
        transform: clampTransform(nextTransform),
        style: base.style,
      });
      sealChange();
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

  const [historyToken, setHistoryToken] = useState(0);

  const undo = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const restored = historyRef.current.undo();
    if (restored) {
      setEditable(restored);
      syncHistoryFlags();
      setHistoryToken((n) => n + 1);
    }
  }, [syncHistoryFlags]);

  const redo = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const restored = historyRef.current.redo();
    if (restored) {
      setEditable(restored);
      syncHistoryFlags();
      setHistoryToken((n) => n + 1);
    }
  }, [syncHistoryFlags]);

  const resetAll = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSourceImageUri(initialSourceUri);
    setCutoutUri(null);
    historyRef.current.commit(createDefaultEditableState());
    setEditable(historyRef.current.current);
    syncHistoryFlags();
    setHistoryToken((n) => n + 1);
  }, [initialSourceUri, syncHistoryFlags]);

  const revertToOriginal = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCutoutUri(null);
    setHistoryToken((n) => n + 1);
  }, []);

  const handleCropApply = useCallback((croppedUri: string) => {
    if (cutoutUri) {
      setCutoutUri(croppedUri);
    } else {
      setSourceImageUri(croppedUri);
    }
    setCropModalVisible(false);
    setHistoryToken((n) => n + 1);
  }, [cutoutUri]);

  const removeBackground = useCallback(async () => {
    const target = sourceImageUri;
    if (busyRemoving || !target || !visionReady) {
      return;
    }
    const requestId = `bg-${Date.now()}`;
    setBusyRemoving(true);
    setErrorText(null);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const result = await StickerVision.removeBackground(target, { requestId });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCutoutUri(result.uri);
      setHistoryToken((n) => n + 1);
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
  }, [busyRemoving, sourceImageUri, visionReady]);

  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportedSticker, setExportedSticker] = useState<StickerRecord | null>(null);

  const handleExport = useCallback(async () => {
    if (busySaving || !activeImageUri) {
      return;
    }
    setBusySaving(true);
    setErrorText(null);
    try {
      const options = renderOptions(historyRef.current.current, EXPORT_SIZE);
      if (!options) {
        return;
      }
      const rendered = await StickerVision.renderSticker(options);
      let saved: StickerRecord | null = null;
      try {
        saved = await StickerRepository.saveSticker({
          filePath: rendered.uri,
          width: rendered.width || EXPORT_SIZE,
          height: rendered.height || EXPORT_SIZE,
          emojis: [],
          isAnimated: false,
        });
      } catch (repoErr) {
        console.warn('[Editor] Failed to save sticker to local library:', repoErr);
      }

      setExportedSticker(
        saved ?? {
          id: `local-${Date.now()}`,
          filePath: rendered.uri,
          width: rendered.width || EXPORT_SIZE,
          height: rendered.height || EXPORT_SIZE,
          emojis: [],
          packId: null,
          createdAt: Date.now(),
          isAnimated: false,
        }
      );

      setExportModalVisible(true);
    } catch (error) {
      console.error('[Editor] Render / Export failed:', error);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const code = parseVisionErrorCode(extractNativeMessage(error));
      if (code === 'UNSUPPORTED_OS') {
        setErrorText('Rendering is not available in this build.');
      } else {
        const msg = error instanceof Error ? error.message : String(error);
        setErrorText(`Couldn't render sticker: ${msg}`);
      }
    } finally {
      setBusySaving(false);
    }
  }, [busySaving, activeImageUri, renderOptions]);

  const handleExportWhatsApp = useCallback(
    async (packName: string, authorName: string) => {
      if (!exportedSticker) return;
      const canOpen = await Linking.canOpenURL('whatsapp://');
      if (!canOpen) {
        Alert.alert('WhatsApp Not Installed', 'WhatsApp is not installed on this device.');
        return;
      }
      await StickerVision.exportToWhatsApp({
        identifier: exportedSticker.id,
        name: packName.trim() || 'Stickify Sticker',
        publisher: authorName.trim() || 'Stickify',
        trayImageUri: exportedSticker.filePath,
        stickerUris: [exportedSticker.filePath],
        animated: false,
      });
    },
    [exportedSticker]
  );

  const handleSavePhotos = useCallback(async () => {
    if (!exportedSticker) return;
    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted && permission.status !== 'granted') {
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
    await MediaLibrary.Asset.create(exportedSticker.filePath);
  }, [exportedSticker]);

  const close = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (router.canDismiss()) {
      router.dismiss();
    } else {
      router.replace('/(tabs)');
    }
  };

  const topPadding = Math.max(insets.top, 44);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background, paddingTop: topPadding }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close editor"
          hitSlop={16}
          onPress={close}
          style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
          <SymbolView name="xmark" size={18} tintColor={theme.text} weight="semibold" />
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
          {activeImageUri ? (
            <StickerCanvas
              key={historyToken}
              imageUri={activeImageUri}
              transform={editable.transform}
              style={editable.style}
              size={CANVAS_SIDE}
              onCommit={handleTransformCommit}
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

        {cutoutUri ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Revert to original"
            onPress={revertToOriginal}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name="arrow.uturn.backward"
              size={17}
              tintColor={theme.text}
              weight="semibold"
            />
            <ThemedText type="smallBold">Revert to Original</ThemedText>
          </Pressable>
        ) : visionReady && sourceImageUri ? (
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
        onCrop={() => setCropModalVisible(true)}
        onSave={handleExport}
      />

      <View style={[styles.footerSpacer, { paddingBottom: insets.bottom }]} />

      {activeImageUri && (
        <CropModal
          visible={cropModalVisible}
          imageUri={activeImageUri}
          onApply={handleCropApply}
          onCancel={() => setCropModalVisible(false)}
        />
      )}

      <ExportPromptModal
        visible={exportModalVisible}
        stickerUri={exportedSticker?.filePath ?? null}
        isAnimated={false}
        onExportWhatsApp={handleExportWhatsApp}
        onSaveInApp={() => {
          setExportModalVisible(false);
          close();
        }}
        onSavePhotos={handleSavePhotos}
        onClose={() => {
          setExportModalVisible(false);
          close();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    minHeight: 48,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(120,120,128,0.24)',
  },
  pressed: {
    opacity: 0.55,
  },
  headerSpacer: {
    width: 40,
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
    minHeight: Spacing.two,
  },
});
