import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { Checkerboard } from '@/components/checkerboard';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  StickerVision,
  extractNativeMessage,
  isBackgroundRemovalAvailable,
  parseVisionErrorCode,
} from '@/modules/vision';

const SYSTEM_ERROR_RED = '#ff3b30';

/**
 * Editor shell presented as a full-screen modal.
 * Background removal runs on-device via Apple Vision; the original photo is
 * never modified and results are transparent PNGs.
 */
export default function EditorScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ uri?: string }>();
  const sourceUri = typeof params.uri === 'string' ? params.uri : undefined;

  const [cutoutUri, setCutoutUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [visionReady] = useState(isBackgroundRemovalAvailable);
  const requestRef = useRef<string | null>(null);

  useEffect(() => {
    if (!sourceUri) {
      router.replace('/(tabs)');
    }
  }, [sourceUri, router]);

  useEffect(() => {
    return () => {
      if (requestRef.current) {
        StickerVision.cancel(requestRef.current);
      }
    };
  }, []);

  const displayUri = cutoutUri ?? sourceUri;

  const removeBackground = useCallback(async () => {
    if (busy || !sourceUri || !displayUri) {
      return;
    }
    const requestId = `bg-${Date.now()}`;
    requestRef.current = requestId;
    setBusy(true);
    setErrorText(null);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const result = await StickerVision.removeBackground(displayUri, { requestId });
      if (requestRef.current !== requestId) {
        return;
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCutoutUri(result.uri);
    } catch (error) {
      if (requestRef.current !== requestId) {
        return;
      }
      const code = parseVisionErrorCode(extractNativeMessage(error));
      if (code === 'CANCELED') {
        return;
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (code === 'NO_SUBJECT_FOUND') {
        setErrorText('No clear subject was found. Try a photo with a distinct subject.');
      } else if (code === 'UNSUPPORTED_OS') {
        setErrorText('Background removal requires iOS 17 or later.');
      } else {
        setErrorText("Couldn't process this photo. Try another one.");
      }
    } finally {
      if (requestRef.current === requestId) {
        requestRef.current = null;
      }
      setBusy(false);
    }
  }, [busy, sourceUri, displayUri]);

  const cancelProcessing = useCallback(async () => {
    if (!busy || !requestRef.current) {
      return;
    }
    await StickerVision.cancel(requestRef.current);
  }, [busy]);

  const resetToOriginal = useCallback(async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCutoutUri(null);
    setErrorText(null);
  }, []);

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
        <ThemedText type="button">New Sticker</ThemedText>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.canvasArea}>
        <View style={[styles.canvas, { borderColor: theme.separator }]}>
          <Checkerboard width={320} height={320} style={styles.checker} />
          {displayUri ? (
            <Image
              source={{ uri: displayUri }}
              contentFit="contain"
              style={StyleSheet.absoluteFill}
              transition={150}
            />
          ) : null}
          {busy ? (
            <View style={[styles.busyOverlay, { backgroundColor: theme.background }]}>              <ActivityIndicator color={theme.tint} />
              <ThemedText themeColor="textSecondary" style={styles.busyLabel}>
                Removing background…
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel background removal"
                onPress={cancelProcessing}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  styles.smallButton,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="button" themeColor="textSecondary">
                  Cancel
                </ThemedText>
              </Pressable>
            </View>
          ) : null}
        </View>

        {errorText ? (
          <ThemedText type="small" style={{ color: SYSTEM_ERROR_RED }}>
            {errorText}
          </ThemedText>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {cutoutUri
              ? 'Cutout ready — transparent PNG.'
              : 'Everything stays on this iPhone.'}
          </ThemedText>
        )}
      </View>

      <View style={styles.controls}>
        {!busy && !cutoutUri && sourceUri && visionReady ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove background"
            onPress={removeBackground}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
            ]}>
            <SymbolView name="person.and.background.dotted" size={20} tintColor="#ffffff" weight="semibold" />
            <ThemedText type="button" style={{ color: '#ffffff' }}>
              Remove Background
            </ThemedText>
          </Pressable>
        ) : null}

        {!busy && !cutoutUri && !visionReady ? (
          <ThemedText type="small" themeColor="textSecondary">
            Background removal is not available in this build.
          </ThemedText>
        ) : null}

        {!busy && cutoutUri ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset to original photo"
            onPress={resetToOriginal}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
            ]}>
            <SymbolView name="arrow.counterclockwise" size={18} tintColor={theme.text} weight="semibold" />
            <ThemedText type="button">Reset</ThemedText>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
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
  canvas: {
    width: 320,
    height: 320,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  checker: {
    top: 0,
    left: 0,
    right: undefined,
    bottom: undefined,
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    opacity: 0.88,
  },
  busyLabel: {
    fontSize: 14,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingBottom: Spacing.five,
    minHeight: 56,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: 14,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    backgroundColor: '#ff375f',
    minWidth: 220,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: 14,
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    backgroundColor: 'rgba(120,120,128,0.24)',
  },
  smallButton: {
    paddingVertical: 8,
    paddingHorizontal: Spacing.three,
  },
});
