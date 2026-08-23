import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { StickerVision } from '@/modules/vision';

type Props = {
  visible: boolean;
  imageUri: string;
  onApply: (croppedUri: string) => void;
  onCancel: () => void;
};

const SCREEN = Dimensions.get('window');
const PREVIEW_SIDE = Math.min(SCREEN.width - 32, 360);
const HANDLE_SIZE = 28;
const MIN_CROP = 48;

export function CropModal({ visible, imageUri, onApply, onCancel }: Props) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);

  const cropX = useSharedValue(0.05 * PREVIEW_SIDE);
  const cropY = useSharedValue(0.05 * PREVIEW_SIDE);
  const cropW = useSharedValue(0.9 * PREVIEW_SIDE);
  const cropH = useSharedValue(0.9 * PREVIEW_SIDE);

  const startCropX = useSharedValue(0);
  const startCropY = useSharedValue(0);
  const startCropW = useSharedValue(0);
  const startCropH = useSharedValue(0);

  const boxPan = Gesture.Pan()
    .onStart(() => {
      'worklet';
      startCropX.value = cropX.value;
      startCropY.value = cropY.value;
    })
    .onUpdate((event) => {
      'worklet';
      const nextX = Math.min(
        Math.max(startCropX.value + event.translationX, 0),
        PREVIEW_SIDE - cropW.value
      );
      const nextY = Math.min(
        Math.max(startCropY.value + event.translationY, 0),
        PREVIEW_SIDE - cropH.value
      );
      cropX.value = nextX;
      cropY.value = nextY;
    });

  const tlPan = Gesture.Pan()
    .onStart(() => {
      'worklet';
      startCropX.value = cropX.value;
      startCropY.value = cropY.value;
      startCropW.value = cropW.value;
      startCropH.value = cropH.value;
    })
    .onUpdate((event) => {
      'worklet';
      const right = startCropX.value + startCropW.value;
      const bottom = startCropY.value + startCropH.value;
      const nextX = Math.min(Math.max(startCropX.value + event.translationX, 0), right - MIN_CROP);
      const nextY = Math.min(Math.max(startCropY.value + event.translationY, 0), bottom - MIN_CROP);
      cropX.value = nextX;
      cropY.value = nextY;
      cropW.value = right - nextX;
      cropH.value = bottom - nextY;
    });

  const trPan = Gesture.Pan()
    .onStart(() => {
      'worklet';
      startCropY.value = cropY.value;
      startCropW.value = cropW.value;
      startCropH.value = cropH.value;
    })
    .onUpdate((event) => {
      'worklet';
      const bottom = startCropY.value + startCropH.value;
      const nextY = Math.min(Math.max(startCropY.value + event.translationY, 0), bottom - MIN_CROP);
      const nextW = Math.min(
        Math.max(startCropW.value + event.translationX, MIN_CROP),
        PREVIEW_SIDE - cropX.value
      );
      cropY.value = nextY;
      cropW.value = nextW;
      cropH.value = bottom - nextY;
    });

  const blPan = Gesture.Pan()
    .onStart(() => {
      'worklet';
      startCropX.value = cropX.value;
      startCropW.value = cropW.value;
      startCropH.value = cropH.value;
    })
    .onUpdate((event) => {
      'worklet';
      const right = startCropX.value + startCropW.value;
      const nextX = Math.min(Math.max(startCropX.value + event.translationX, 0), right - MIN_CROP);
      const nextH = Math.min(
        Math.max(startCropH.value + event.translationY, MIN_CROP),
        PREVIEW_SIDE - cropY.value
      );
      cropX.value = nextX;
      cropW.value = right - nextX;
      cropH.value = nextH;
    });

  const brPan = Gesture.Pan()
    .onStart(() => {
      'worklet';
      startCropW.value = cropW.value;
      startCropH.value = cropH.value;
    })
    .onUpdate((event) => {
      'worklet';
      const nextW = Math.min(
        Math.max(startCropW.value + event.translationX, MIN_CROP),
        PREVIEW_SIDE - cropX.value
      );
      const nextH = Math.min(
        Math.max(startCropH.value + event.translationY, MIN_CROP),
        PREVIEW_SIDE - cropY.value
      );
      cropW.value = nextW;
      cropH.value = nextH;
    });

  const cropBoxStyle = useAnimatedStyle(() => ({
    left: cropX.value,
    top: cropY.value,
    width: cropW.value,
    height: cropH.value,
  }));

  const handleApply = async () => {
    if (busy) return;
    setBusy(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const normX = cropX.value / PREVIEW_SIDE;
    const normY = cropY.value / PREVIEW_SIDE;
    const normW = cropW.value / PREVIEW_SIDE;
    const normH = cropH.value / PREVIEW_SIDE;

    try {
      const result = await StickerVision.cropImage(imageUri, {
        x: normX,
        y: normY,
        width: normW,
        height: normH,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onApply(result.uri);
    } catch (err) {
      console.error('[CropModal] Crop failed:', err);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 44), paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel crop"
            hitSlop={16}
            onPress={onCancel}
            disabled={busy}
            style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}>
            <SymbolView name="xmark" size={18} tintColor="#ffffff" weight="semibold" />
          </Pressable>
          <ThemedText type="button" style={{ color: '#ffffff' }}>Crop Sticker</ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Apply crop"
            hitSlop={16}
            onPress={handleApply}
            disabled={busy}
            style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}>
            {busy ? (
              <ActivityIndicator size="small" color="#ff375f" />
            ) : (
              <SymbolView name="checkmark" size={18} tintColor="#ff375f" weight="bold" />
            )}
          </Pressable>
        </View>

        <View style={styles.previewContainer}>
          <View style={[styles.previewBox, { width: PREVIEW_SIDE, height: PREVIEW_SIDE }]}>
            <Image
              source={{ uri: imageUri }}
              contentFit="contain"
              style={styles.image}
              priority="high"
            />

            {/* Draggable Crop Frame */}
            <GestureDetector gesture={boxPan}>
              <Animated.View style={[styles.cropBox, cropBoxStyle]}>
                <View style={styles.gridH1} />
                <View style={styles.gridH2} />
                <View style={styles.gridV1} />
                <View style={styles.gridV2} />

                {/* Corner Handles */}
                <GestureDetector gesture={tlPan}>
                  <View style={[styles.handle, styles.handleTL]} />
                </GestureDetector>
                <GestureDetector gesture={trPan}>
                  <View style={[styles.handle, styles.handleTR]} />
                </GestureDetector>
                <GestureDetector gesture={blPan}>
                  <View style={[styles.handle, styles.handleBL]} />
                </GestureDetector>
                <GestureDetector gesture={brPan}>
                  <View style={[styles.handle, styles.handleBR]} />
                </GestureDetector>
              </Animated.View>
            </GestureDetector>
          </View>
        </View>

        <View style={styles.footer}>
          <ThemedText type="small" style={{ color: '#8e8e93', textAlign: 'center' }}>
            Drag inside to move • Drag corners to resize
          </ThemedText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    minHeight: 48,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBox: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#1c1c1e',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  gridH1: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '33.33%',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  gridH2: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '66.66%',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  gridV1: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '33.33%',
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  gridV2: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '66.66%',
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  handle: {
    position: 'absolute',
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    backgroundColor: '#ffffff',
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#ff375f',
  },
  handleTL: {
    top: -HANDLE_SIZE / 2,
    left: -HANDLE_SIZE / 2,
  },
  handleTR: {
    top: -HANDLE_SIZE / 2,
    right: -HANDLE_SIZE / 2,
  },
  handleBL: {
    bottom: -HANDLE_SIZE / 2,
    left: -HANDLE_SIZE / 2,
  },
  handleBR: {
    bottom: -HANDLE_SIZE / 2,
    right: -HANDLE_SIZE / 2,
  },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  pressed: {
    opacity: 0.6,
  },
});
