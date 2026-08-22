import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Checkerboard } from '@/components/checkerboard';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Editor shell presented as a full-screen modal.
 * Phase 1 shows the selected photo on a transparency checkerboard; transform,
 * outline and export controls arrive with background removal (Phase 2/3).
 */
export default function EditorScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ uri?: string }>();
  const uri = typeof params.uri === 'string' ? params.uri : undefined;

  useEffect(() => {
    if (!uri) {
      router.replace('/(tabs)');
    }
  }, [uri, router]);

  const close = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (router.canDismiss()) {
      router.dismiss();
    } else {
      router.replace('/(tabs)');
    }
  };

  return (
    <View style={[styles.safe, { backgroundColor: theme.background }]}>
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
          {uri ? (
            <Image source={{ uri }} contentFit="contain" style={StyleSheet.absoluteFill} />
          ) : null}
        </View>
        {uri ? null : <ThemedText themeColor="textSecondary">No image selected</ThemedText>}
      </View>

      <View style={styles.footer}>
        <ThemedText themeColor="textSecondary">Your photo stays on this device.</ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    paddingTop: Platform.select({ ios: 54 }) ?? 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    minHeight: 44,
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
  footer: {
    alignItems: 'center',
    paddingBottom: Spacing.four,
  },
});
