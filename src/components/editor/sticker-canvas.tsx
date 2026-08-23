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
 * with GPU-accelerated Reanimated transforms and full-canvas gesture detection.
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
  const deltaTx = useSharedValue(0);
  const deltaTy = useSharedValue(0);
  const deltaScale = useSharedValue(1);
  const deltaRot = useSharedValue(0);
  const activeGestures = useSharedValue(0);

  const baseTx = transform.tx * size;
  const baseTy = transform.ty * size;
  const baseScale = transform.scale;
  const baseRot = transform.rotation;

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
        const nextScale = Math.min(
          Math.max(baseScale * deltaScale.value, EDITOR_LIMITS.scaleMin),
          EDITOR_LIMITS.scaleMax
        );
        runOnJS(onCommit)({
          tx: (baseTx + deltaTx.value) / size,
          ty: (baseTy + deltaTy.value) / size,
          scale: nextScale,
          rotation: baseRot + deltaRot.value,
        });
      }
      deltaTx.value = 0;
      deltaTy.value = 0;
      deltaScale.value = 1;
      deltaRot.value = 0;
    }
  };

  const pan = Gesture.Pan()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      deltaTx.value = event.translationX;
      deltaTy.value = event.translationY;
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const pinch = Gesture.Pinch()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      deltaScale.value = event.scale;
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const rotate = Gesture.Rotation()
    .enabled(interactive)
    .onStart(() => {
      'worklet';
      notifyStart();
    })
    .onUpdate((event) => {
      'worklet';
      deltaRot.value = event.rotation;
    })
    .onEnd(() => {
      'worklet';
      notifyEnd();
    });

  const gesture = Gesture.Simultaneous(pan, pinch, rotate);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: baseTx + deltaTx.value },
      { translateY: baseTy + deltaTy.value },
      { scale: baseScale * deltaScale.value },
      { rotate: `${baseRot + deltaRot.value}rad` },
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

  return (
    <View style={[styles.container, { width: size, height: size }, containerStyle]}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View style={[styles.layer, animatedStyle, shadowStyle]}>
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
    flex: 1,
  },
  image: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    bottom: 12,
  },
});
