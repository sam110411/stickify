import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActionSheetIOS,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { StickerCard } from '@/components/library/sticker-card';
import { SelectStickersModal } from '@/components/library/select-stickers-modal';
import { Spacing } from '@/constants/theme';
import { StickerRepository } from '@/db/sticker-repository';
import { PackRecord, StickerRecord } from '@/db/types';
import { useLibrary } from '@/hooks/use-library';

export default function PackDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [pack, setPack] = useState<PackRecord | null>(null);
  const [stickers, setStickers] = useState<StickerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [addModalVisible, setAddModalVisible] = useState(false);

  const {
    stickers: allLibraryStickers,
    exportPackToWhatsApp,
    removeStickerFromPack,
    addStickersToPack,
    deletePack,
    exportSingleStickerToWhatsApp,
    deleteSticker,
  } = useLibrary();

  const loadPackData = useCallback(async () => {
    if (!id) return;
    try {
      const [packData, packStickers] = await Promise.all([
        StickerRepository.getPackById(id),
        StickerRepository.getStickers(id),
      ]);
      setPack(packData);
      setStickers(packStickers);
    } catch (err) {
      console.warn('[PackDetail] Failed to load pack:', err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let isMounted = true;
    if (id) {
      Promise.all([
        StickerRepository.getPackById(id),
        StickerRepository.getStickers(id),
      ])
        .then(([packData, packStickers]) => {
          if (isMounted) {
            setPack(packData);
            setStickers(packStickers);
            setLoading(false);
          }
        })
        .catch((err) => {
          console.warn('[PackDetail] Load failed:', err);
          if (isMounted) setLoading(false);
        });
    }
    return () => {
      isMounted = false;
    };
  }, [id]);

  const handleExport = async () => {
    if (!pack) return;
    if (stickers.length === 0) {
      Alert.alert('Empty Pack', 'Please add stickers to this pack before exporting to WhatsApp.');
      return;
    }
    await exportPackToWhatsApp(pack, stickers);
  };

  const handleAddStickers = async (selectedStickerIds: string[]) => {
    if (!pack) return;
    await addStickersToPack(pack.id, selectedStickerIds);
    await loadPackData();
  };

  const handleMoreOptions = () => {
    if (Platform.OS === 'ios' && pack) {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['Cancel', 'Add Stickers to Pack', 'Export to WhatsApp', 'Delete Pack'],
          destructiveButtonIndex: 3,
          cancelButtonIndex: 0,
        },
        async (buttonIndex) => {
          if (buttonIndex === 1) {
            setAddModalVisible(true);
          } else if (buttonIndex === 2) {
            handleExport();
          } else if (buttonIndex === 3) {
            Alert.alert(
              'Delete Pack',
              'Are you sure you want to delete this pack? Stickers will remain in your library.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: async () => {
                    await deletePack(pack.id);
                    router.back();
                  },
                },
              ]
            );
          }
        }
      );
    }
  };

  const handleStickerPress = (sticker: StickerRecord) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [
            'Cancel',
            'Set as Pack Tray Icon',
            'Send to WhatsApp',
            'Remove from Pack',
            'Delete Permanently',
          ],
          destructiveButtonIndex: 4,
          cancelButtonIndex: 0,
        },
        async (buttonIndex) => {
          if (buttonIndex === 1 && pack) {
            await StickerRepository.updatePack(pack.id, { trayImagePath: sticker.filePath });
            await loadPackData();
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } else if (buttonIndex === 2) {
            await exportSingleStickerToWhatsApp(sticker);
          } else if (buttonIndex === 3) {
            await removeStickerFromPack(sticker.id);
            await loadPackData();
          } else if (buttonIndex === 4) {
            await deleteSticker(sticker.id);
            await loadPackData();
          }
        }
      );
    }
  };

  const packStickerIdSet = new Set(stickers.map((s) => s.id));

  if (!pack && !loading) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <ThemedText>Pack not found.</ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: Math.max(insets.top, 44) }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={16}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
          <SymbolView name="chevron.left" size={18} tintColor="#ffffff" weight="bold" />
        </Pressable>
        <ThemedText type="subtitle" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
          {pack?.name || 'Sticker Pack'}
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Options"
          hitSlop={16}
          onPress={handleMoreOptions}
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
          <SymbolView name="ellipsis" size={18} tintColor="#ffffff" weight="bold" />
        </Pressable>
      </View>

      <View style={styles.packHeaderCard}>
        <View style={styles.trayBox}>
          {pack?.trayImagePath || (stickers.length > 0 && stickers[0]?.filePath) ? (
            <Image
              source={{ uri: pack?.trayImagePath || stickers[0].filePath }}
              contentFit="contain"
              style={styles.trayImage}
            />
          ) : (
            <SymbolView name="square.stack.fill" size={26} tintColor="#8e8e93" />
          )}
        </View>
        <View style={styles.packHeaderInfo}>
          <ThemedText type="subtitle">{pack?.name}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Created by {pack?.author} • {stickers.length} sticker{stickers.length === 1 ? '' : 's'}
          </ThemedText>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add to WhatsApp"
          onPress={handleExport}
          style={({ pressed }) => [styles.whatsappBtn, pressed && styles.pressed]}>
          <SymbolView name="square.and.arrow.up.fill" size={18} tintColor="#ffffff" weight="bold" />
          <ThemedText type="button" style={{ color: '#ffffff' }}>
            Add to WhatsApp
          </ThemedText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add Stickers"
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setAddModalVisible(true);
          }}
          style={({ pressed }) => [styles.addStickersBtn, pressed && styles.pressed]}>
          <SymbolView name="plus" size={18} tintColor="#ff375f" weight="bold" />
          <ThemedText type="smallBold" style={{ color: '#ff375f' }}>
            Add Stickers
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.listSection}>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
          STICKERS IN THIS PACK
        </ThemedText>

        {stickers.length === 0 ? (
          <View style={styles.emptyContainer}>
            <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center', marginBottom: 12 }}>
              No stickers in this pack yet.
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add stickers to pack"
              onPress={() => setAddModalVisible(true)}
              style={({ pressed }) => [styles.emptyAddBtn, pressed && styles.pressed]}>
              <SymbolView name="plus" size={16} tintColor="#ffffff" weight="bold" />
              <ThemedText type="smallBold" style={{ color: '#ffffff' }}>
                Add Stickers to Pack
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={stickers}
            numColumns={3}
            keyExtractor={(s) => s.id}
            contentContainerStyle={styles.gridContent}
            renderItem={({ item }) => (
              <StickerCard
                sticker={item}
                onPress={handleStickerPress}
                onDelete={async (delId) => {
                  await removeStickerFromPack(delId);
                  await loadPackData();
                }}
                onExportWhatsApp={exportSingleStickerToWhatsApp}
              />
            )}
          />
        )}
      </View>

      <SelectStickersModal
        visible={addModalVisible}
        allStickers={allLibraryStickers}
        currentPackStickerIds={packStickerIdSet}
        onAddStickers={handleAddStickers}
        onClose={() => setAddModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000000',
    paddingHorizontal: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  packHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    padding: Spacing.three,
    marginTop: Spacing.two,
    gap: Spacing.three,
  },
  trayBox: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  trayImage: {
    width: '100%',
    height: '100%',
  },
  packHeaderInfo: {
    flex: 1,
    gap: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginVertical: Spacing.three,
  },
  whatsappBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#25D366',
    borderRadius: 14,
    height: 48,
  },
  addStickersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 55, 95, 0.15)',
    paddingHorizontal: 16,
    borderRadius: 14,
    height: 48,
  },
  listSection: {
    flex: 1,
  },
  sectionTitle: {
    marginBottom: Spacing.two,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ff375f',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  gridContent: {
    paddingBottom: 40,
  },
  pressed: {
    opacity: 0.7,
  },
});
