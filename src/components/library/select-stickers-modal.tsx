import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { StickerCard } from './sticker-card';
import { Spacing } from '@/constants/theme';
import { StickerRecord } from '@/db/types';

type Props = {
  visible: boolean;
  allStickers: StickerRecord[];
  currentPackStickerIds: Set<string>;
  onAddStickers: (stickerIds: string[]) => void;
  onClose: () => void;
};

export function SelectStickersModal({
  visible,
  allStickers,
  currentPackStickerIds,
  onAddStickers,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Filter out stickers already in this pack
  const availableStickers = allStickers.filter((s) => !currentPackStickerIds.has(s.id));

  const toggleSelect = (sticker: StickerRecord) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sticker.id)) {
        next.delete(sticker.id);
      } else {
        next.add(sticker.id);
      }
      return next;
    });
  };

  const handleAdd = async () => {
    if (selectedIds.size === 0) return;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onAddStickers(Array.from(selectedIds));
    setSelectedIds(new Set());
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}>
          <View style={styles.header}>
            <ThemedText type="subtitle">Select Stickers to Add</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={16}
              onPress={() => {
                setSelectedIds(new Set());
                onClose();
              }}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <SymbolView name="xmark" size={16} tintColor="#8e8e93" weight="bold" />
            </Pressable>
          </View>

          {availableStickers.length === 0 ? (
            <View style={styles.emptyContainer}>
              <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                All your saved stickers are already in this pack, or you haven&apos;t created any stickers yet.
              </ThemedText>
            </View>
          ) : (
            <>
              <FlatList
                data={availableStickers}
                numColumns={3}
                keyExtractor={(s) => s.id}
                contentContainerStyle={styles.gridContent}
                renderItem={({ item }) => (
                  <StickerCard
                    sticker={item}
                    isSelectionMode={true}
                    isSelected={selectedIds.has(item.id)}
                    onPress={toggleSelect}
                  />
                )}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add selected stickers"
                disabled={selectedIds.size === 0}
                onPress={handleAdd}
                style={({ pressed }) => [
                  styles.addBtn,
                  selectedIds.size === 0 && styles.addBtnDisabled,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="button" style={{ color: '#ffffff' }}>
                  {selectedIds.size > 0
                    ? `Add ${selectedIds.size} Sticker${selectedIds.size === 1 ? '' : 's'}`
                    : 'Select Stickers Above'}
                </ThemedText>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '80%',
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    paddingVertical: Spacing.five,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridContent: {
    paddingBottom: Spacing.three,
  },
  addBtn: {
    backgroundColor: '#ff375f',
    borderRadius: 14,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.one,
  },
  addBtnDisabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.7,
  },
});
