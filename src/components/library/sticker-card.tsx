import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { memo } from 'react';
import {
  ActionSheetIOS,
  Dimensions,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import * as MediaLibrary from 'expo-media-library';

import { Checkerboard } from '@/components/checkerboard';
import { StickerRecord } from '@/db/types';

const SCREEN = Dimensions.get('window');
const CARD_SIZE = Math.floor((SCREEN.width - 48) / 3);

type Props = {
  sticker: StickerRecord;
  isSelected?: boolean;
  isSelectionMode?: boolean;
  onPress: (sticker: StickerRecord) => void;
  onDelete?: (id: string) => void;
  onExportWhatsApp?: (sticker: StickerRecord) => void;
  onAddToPack?: (sticker: StickerRecord) => void;
};

export const StickerCard = memo(function StickerCard({
  sticker,
  isSelected,
  isSelectionMode,
  onPress,
  onDelete,
  onExportWhatsApp,
  onAddToPack,
}: Props) {
  const handleLongPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (Platform.OS === 'ios' && !isSelectionMode) {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [
            'Cancel',
            'Send to WhatsApp',
            'Save to Photos',
            'Share Image',
            'Add to Pack',
            'Delete Sticker',
          ],
          destructiveButtonIndex: 5,
          cancelButtonIndex: 0,
        },
        async (buttonIndex) => {
          if (buttonIndex === 1) {
            onExportWhatsApp?.(sticker);
          } else if (buttonIndex === 2) {
            await MediaLibrary.Asset.create(sticker.filePath);
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } else if (buttonIndex === 3) {
            await Share.share({ url: sticker.filePath });
          } else if (buttonIndex === 4) {
            onAddToPack?.(sticker);
          } else if (buttonIndex === 5) {
            onDelete?.(sticker.id);
          }
        }
      );
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sticker"
      onPress={() => onPress(sticker)}
      onLongPress={handleLongPress}
      style={({ pressed }) => [
        styles.container,
        pressed && styles.pressed,
        isSelected && styles.selectedBorder,
      ]}>
      <Checkerboard width={CARD_SIZE} height={CARD_SIZE} cell={8} style={styles.checkerboard} />
      <Image
        source={{ uri: sticker.filePath }}
        contentFit="contain"
        style={styles.image}
        priority="normal"
      />
      {sticker.isAnimated && (
        <View style={styles.animBadge}>
          <SymbolView name="play.fill" size={8} tintColor="#ffffff" />
        </View>
      )}
      {isSelectionMode && (
        <View style={[styles.selectBadge, isSelected && styles.selectBadgeActive]}>
          {isSelected && (
            <SymbolView name="checkmark" size={12} tintColor="#ffffff" weight="bold" />
          )}
        </View>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: {
    width: CARD_SIZE,
    height: CARD_SIZE,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#1c1c1e',
    margin: 4,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  checkerboard: {
    position: 'absolute',
    borderRadius: 14,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  selectedBorder: {
    borderColor: '#ff375f',
  },
  selectBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectBadgeActive: {
    backgroundColor: '#ff375f',
    borderColor: '#ff375f',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
  animBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
