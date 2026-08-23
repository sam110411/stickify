import { Image } from 'expo-image';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import { EDITOR_LIMITS } from '@/features/editor/editor-state';

export interface GestureDelta {
  tx: number;
  ty: number;
  scale: number;
  rotation: number;
}

type Props = {
  imageUri: string;
  size?: number;
  interactive?: boolean;
  onInteractStart?: () => void;
  onInteractEnd?: () => void;
  onCommit?: (delta: GestureDelta) => void;
  style?: ViewStyle;
};

/**
 * Live sticker preview. While the native renderer is idle this applies local
 * gesture deltas on top of the last rendered frame; committed deltas are
 * baked into the next render. Parents reset local deltas by changing `key`.
 */
export function StickerCanvas({
  imageUri,
  size = 320,
  interactive = true,
  onInteractStart,
  onInteractEnd,
  onCommit,
  style,
}: Props) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scaleV = useSharedValue(1);
  const rotV = useSharedValue(0);

  const panBaseX = useSharedValue(0);
  const panBaseY = useSharedValue(0);
  const pinchBase = useSharedValue(1);
  const rotBase = useSharedValue(0);
  const activeCount = useSharedValue(0);

  const beginInteraction = () => {
    'worklet';
    if (activeCount.value === 0 && onInteractStart) {
      runOnJS(onInteractStart)();
    }
    activeCount.value += 1;
  };

  const finishInteraction = () => {
    'worklet';
    activeCount.value = Math.max(0, activeCount.value - 1);
    if (activeCount.value === 0 && onCommit && onInteractEnd) {
      runOnJS(onInteractEnd)();
      runOnJS(onCommit)({
        tx: tx.value / size,
        ty: ty.value / size,
        scale: scaleV.value,
        rotation: rotV.value,
      });
    }
  };

  const pan = Gesture.Pan()
    .enabled(interactive)
    .onStart(() => {
      beginInteraction();
      panBaseX.value = tx.value;
      panBaseY.value = ty.value;
    })
    .onUpdate((event) => {
      tx.value = panBaseX.value + event.translationX;
      ty.value = panBaseY.value + event.translationY;
    })
    .onEnd(() => {
      finishInteraction();
    });

  const pinch = Gesture.Pinch()
    .enabled(interactive)
    .onStart(() => {
      beginInteraction();
      pinchBase.value = scaleV.value;
    })
    .onUpdate((event) => {
      scaleV.value = Math.min(
        Math.max(pinchBase.value * event.scale, EDITOR_LIMITS.scaleMin),
        EDITOR_LIMITS.scaleMax
      );
    })
    .onEnd(() => {
      finishInteraction();
    });

  const rotate = Gesture.Rotation()
    .enabled(interactive)
    .onStart(() => {
      beginInteraction();
      rotBase.value = rotV.value;
    })
    .onUpdate((event) => {
      rotV.value = rotBase.value + event.rotation;
    })
    .onEnd(() => {
      finishInteraction();
    });

  const gesture = Gesture.Simultaneous(pan, pinch, rotate);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scaleV.value },
      { rotate: `${rotV.value}rad` },
    ],
  }));

  return (
    <View style={[styles.container, { width: size, height: size }, style]}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.layer, animatedStyle]}>
          <Image
            source={{ uri: imageUri }}
            contentFit="contain"
            style={styles.image}
            transition={100}
          />
        </Animated.View>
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
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
