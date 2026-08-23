import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { PackRecord } from '@/db/types';

type Props = {
  visible: boolean;
  packs: PackRecord[];
  onSelectPack: (packId: string) => void;
  onCreateNewPack: () => void;
  onClose: () => void;
};

export function AddToPackModal({
  visible,
  packs,
  onSelectPack,
  onCreateNewPack,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();

  const handleSelect = async (packId: string) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSelectPack(packId);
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
            <ThemedText type="subtitle">Add to Sticker Pack</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={16}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <SymbolView name="xmark" size={16} tintColor="#8e8e93" weight="bold" />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create New Pack"
            onPress={() => {
              onClose();
              onCreateNewPack();
            }}
            style={({ pressed }) => [styles.createRow, pressed && styles.pressed]}>
            <View style={styles.createIcon}>
              <SymbolView name="plus" size={18} tintColor="#ff375f" weight="bold" />
            </View>
            <ThemedText type="smallBold" style={{ color: '#ff375f' }}>
              Create New Pack
            </ThemedText>
          </Pressable>

          {packs.length === 0 ? (
            <View style={styles.emptyContainer}>
              <ThemedText type="small" themeColor="textSecondary">
                No sticker packs created yet.
              </ThemedText>
            </View>
          ) : (
            <FlatList
              data={packs}
              keyExtractor={(p) => p.id}
              style={styles.list}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.name}
                  onPress={() => handleSelect(item.id)}
                  style={({ pressed }) => [styles.packRow, pressed && styles.pressed]}>
                  <View style={styles.trayBox}>
                    {item.trayImagePath || (item.previewUris && item.previewUris.length > 0 && item.previewUris[0]) ? (
                      <Image
                        source={{ uri: item.trayImagePath || item.previewUris![0] }}
                        contentFit="contain"
                        style={styles.trayImage}
                      />
                    ) : (
                      <SymbolView name="square.stack.fill" size={18} tintColor="#8e8e93" />
                    )}
                  </View>
                  <View style={styles.packInfo}>
                    <ThemedText type="smallBold">{item.name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 11 }}>
                      {item.stickerCount} sticker{item.stickerCount === 1 ? '' : 's'}
                    </ThemedText>
                  </View>
                  <SymbolView name="chevron.right" size={14} tintColor="#8e8e93" />
                </Pressable>
              )}
            />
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
    maxHeight: '75%',
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.one,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  createIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 55, 95, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    marginVertical: Spacing.one,
  },
  emptyContainer: {
    paddingVertical: Spacing.four,
    alignItems: 'center',
  },
  packRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  trayBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  trayImage: {
    width: '100%',
    height: '100%',
  },
  packInfo: {
    flex: 1,
    gap: 2,
  },
  pressed: {
    opacity: 0.7,
  },
});
