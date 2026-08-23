import { Image } from 'expo-image';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import {
  EDITOR_LIMITS,
  type StickerStyle,
  type StickerTransform,
} from '@/features/editor/editor-state';

type Props = {
  imageUri: string;
  transform: StickerTransform;
  style?: StickerStyle;
  size?: number;
  interactive?: boolean;
  onInteractStart?: () => void;
  onInteractEnd?: () => void;
  onCommit?: (transform: StickerTransform) => void;
  containerStyle?: ViewStyle;
};

/**
 * Live sticker canvas. Renders the full-resolution source image directly
 * with GPU-accelerated Reanimated transforms, live outline/shadow, and full-canvas gesture detection.
 */
export function StickerCanvas({
  imageUri,
  transform,
  style: stickerStyle,
  size = 320,
  interactive = true,
  onInteractStart,
  onInteractEnd,
  onCommit,
  containerStyle,
}: Props) {
  const currentTx = useSharedValue(transform.tx * size);
  const currentTy = useSharedValue(transform.ty * size);
  const currentScale = useSharedValue(transform.scale);
  const currentRot = useSharedValue(transform.rotation);

  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startRot = useSharedValue(0);
  const activeGestures = useSharedValue(0);

  const notifyStart = () => {
    'worklet';
    if (activeGestures.value === 0 && onInteractStart) {
      runOnJS(onInteractStart)();
    }
    activeGestures.value += 1;
  };

  const notifyEnd = () => {
    'worklet';
    activeGestures.value = Math.max(0, activeGestures.value - 1);
    if (activeGestures.value === 0) {
      if (onInteractEnd) {
        runOnJS(onInteractEnd)();
      }
      if (onCommit) {
        runOnJS(onCommit)({
          tx: currentTx.value / size,
          ty: currentTy.value / size,
          scale: currentScale.value,
          rotation: currentRot.value,
        });
      }
    }
  };

  const pan = Gesture.Pan()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      startTx.value = currentTx.value;
      startTy.value = currentTy.value;
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      currentTx.value = startTx.value + event.translationX;
      currentTy.value = startTy.value + event.translationY;
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const pinch = Gesture.Pinch()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      startScale.value = currentScale.value;
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      currentScale.value = Math.min(
        Math.max(startScale.value * event.scale, EDITOR_LIMITS.scaleMin),
        EDITOR_LIMITS.scaleMax
      );
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const rotate = Gesture.Rotation()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      startRot.value = currentRot.value;
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      currentRot.value = startRot.value + event.rotation;
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const gesture = Gesture.Simultaneous(pan, pinch, rotate);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: currentTx.value },
      { translateY: currentTy.value },
      { scale: currentScale.value },
      { rotate: `${currentRot.value}rad` },
    ],
  }));

  const shadowStyle = stickerStyle?.shadowOn
    ? {
        shadowColor: '#000000',
        shadowOffset: {
          width: 0,
          height: (stickerStyle.shadowBlur ?? 0.02) * size * 0.6,
        },
        shadowOpacity: stickerStyle.shadowOpacity ?? 0.45,
        shadowRadius: (stickerStyle.shadowBlur ?? 0.02) * size * 1.5,
      }
    : undefined;

  const glowStyle =
    stickerStyle?.glowRadius && stickerStyle.glowRadius > 0
      ? {
          shadowColor: stickerStyle.glowColor || '#ffffff',
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: stickerStyle.glowOpacity ?? 0.85,
          shadowRadius: stickerStyle.glowRadius * size * 0.9,
        }
      : undefined;

  const outlineOffsets = (() => {
    if (!stickerStyle?.outlineWidth || stickerStyle.outlineWidth <= 0) {
      return [];
    }
    const r = (stickerStyle.outlineWidth * size) / 2;
    const diag = r * 0.7071;
    return [
      { x: r, y: 0 },
      { x: -r, y: 0 },
      { x: 0, y: r },
      { x: 0, y: -r },
      { x: diag, y: diag },
      { x: -diag, y: diag },
      { x: diag, y: -diag },
      { x: -diag, y: -diag },
    ];
  })();

  return (
    <View style={[styles.container, { width: size, height: size }, containerStyle]}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View style={[styles.layer, animatedStyle, shadowStyle]}>
            {glowStyle && (
              <View style={[styles.layer, glowStyle]}>
                <Image
                  source={{ uri: imageUri }}
                  contentFit="contain"
                  style={styles.image}
                  priority="high"
                  cachePolicy="memory-disk"
                />
              </View>
            )}

            {outlineOffsets.map((offset, i) => (
              <View
                key={i}
                style={[
                  styles.layer,
                  {
                    shadowColor: stickerStyle?.outlineColor || '#ffffff',
                    shadowOffset: { width: offset.x, height: offset.y },
                    shadowOpacity: 1,
                    shadowRadius: 0.5,
                  },
                ]}>
                <Image
                  source={{ uri: imageUri }}
                  contentFit="contain"
                  style={styles.image}
                  priority="high"
                  cachePolicy="memory-disk"
                />
              </View>
            ))}

            <Image
              source={{ uri: imageUri }}
              contentFit="contain"
              style={styles.image}
              priority="high"
              cachePolicy="memory-disk"
            />
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    borderRadius: 20,
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
