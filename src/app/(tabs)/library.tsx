import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { StickerCard } from '@/components/library/sticker-card';
import { PackCard } from '@/components/library/pack-card';
import { AddToPackModal } from '@/components/library/add-to-pack-modal';
import { CreatePackModal } from '@/components/library/create-pack-modal';
import { Spacing } from '@/constants/theme';
import { StickerRecord } from '@/db/types';
import { useLibrary } from '@/hooks/use-library';

export default function LibraryScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'stickers' | 'packs'>('stickers');
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [createPackVisible, setCreatePackVisible] = useState(false);
  const [addToPackVisible, setAddToPackVisible] = useState(false);
  const [singleStickerForPack, setSingleStickerForPack] = useState<StickerRecord | null>(null);

  const {
    stickers,
    packs,
    loading,
    refresh,
    deleteSticker,
    createPack,
    addStickersToPack,
    exportPackToWhatsApp,
    exportSingleStickerToWhatsApp,
  } = useLibrary();

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const toggleSelectSticker = (sticker: StickerRecord) => {
    if (!isSelecting) {
      exportSingleStickerToWhatsApp(sticker);
      return;
    }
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

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    Alert.alert(
      'Delete Stickers',
      `Are you sure you want to delete ${selectedIds.size} sticker${selectedIds.size === 1 ? '' : 's'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            for (const id of selectedIds) {
              await deleteSticker(id);
            }
            setSelectedIds(new Set());
            setIsSelecting(false);
          },
        },
      ]
    );
  };

  const handleBulkAddToPack = () => {
    if (selectedIds.size === 0) return;
    setAddToPackVisible(true);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <ThemedText type="title">Library</ThemedText>
        <View style={styles.headerActions}>
          {tab === 'stickers' && stickers.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isSelecting ? 'Done selecting' : 'Select stickers'}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setIsSelecting((prev) => !prev);
                setSelectedIds(new Set());
              }}
              style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={{ color: '#ff375f' }}>
                {isSelecting ? 'Done' : 'Select'}
              </ThemedText>
            </Pressable>
          )}

          {tab === 'packs' && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New pack"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setCreatePackVisible(true);
              }}
              style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}>
              <SymbolView name="plus" size={18} tintColor="#ff375f" weight="bold" />
            </Pressable>
          )}
        </View>
      </View>

      {/* Segmented Switch */}
      <View style={styles.segmentedContainer}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'stickers' }}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTab('stickers');
            setIsSelecting(false);
          }}
          style={[styles.segmentBtn, tab === 'stickers' && styles.segmentBtnActive]}>
          <ThemedText
            type="smallBold"
            style={{ color: tab === 'stickers' ? '#ffffff' : '#8e8e93' }}>
            Stickers ({stickers.length})
          </ThemedText>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'packs' }}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTab('packs');
            setIsSelecting(false);
          }}
          style={[styles.segmentBtn, tab === 'packs' && styles.segmentBtnActive]}>
          <ThemedText
            type="smallBold"
            style={{ color: tab === 'packs' ? '#ffffff' : '#8e8e93' }}>
            Packs ({packs.length})
          </ThemedText>
        </Pressable>
      </View>

      {tab === 'stickers' ? (
        stickers.length === 0 ? (
          <EmptyState
            symbol="sparkles"
            title="No stickers yet"
            message="Create transparent stickers in the editor and they will be saved here."
          />
        ) : (
          <FlatList
            data={stickers}
            numColumns={3}
            keyExtractor={(s) => s.id}
            contentContainerStyle={styles.gridContent}
            refreshControl={
              <RefreshControl refreshing={loading} onRefresh={refresh} tintColor="#ff375f" />
            }
            renderItem={({ item }) => (
              <StickerCard
                sticker={item}
                isSelectionMode={isSelecting}
                isSelected={selectedIds.has(item.id)}
                onPress={toggleSelectSticker}
                onDelete={deleteSticker}
                onExportWhatsApp={exportSingleStickerToWhatsApp}
                onAddToPack={(s) => {
                  setSingleStickerForPack(s);
                  setAddToPackVisible(true);
                }}
              />
            )}
          />
        )
      ) : packs.length === 0 ? (
        <EmptyState
          symbol="square.stack.3d.up"
          title="No sticker packs yet"
          message="Create a sticker pack to organize stickers and export to WhatsApp."
        />
      ) : (
        <FlatList
          data={packs}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.packsContent}
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={refresh} tintColor="#ff375f" />
          }
          renderItem={({ item }) => (
            <PackCard
              pack={item}
              onPress={(p) => router.push(`/pack/${p.id}` as any)}
              onExportWhatsApp={async (p) => {
                const packStickers = await stickers.filter((s) => s.packId === p.id);
                await exportPackToWhatsApp(p, packStickers);
              }}
            />
          )}
        />
      )}

      {/* Multi-select bottom toolbar */}
      {isSelecting && (
        <View style={styles.selectionBar}>
          <ThemedText type="smallBold">
            {selectedIds.size} Selected
          </ThemedText>
          <View style={styles.selectionActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add selected to pack"
              disabled={selectedIds.size === 0}
              onPress={handleBulkAddToPack}
              style={({ pressed }) => [
                styles.selectActionBtn,
                selectedIds.size === 0 && { opacity: 0.4 },
                pressed && styles.pressed,
              ]}>
              <SymbolView name="folder.badge.plus" size={18} tintColor="#ff375f" />
              <ThemedText type="smallBold" style={{ color: '#ff375f', fontSize: 12 }}>
                Add to Pack
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete selected"
              disabled={selectedIds.size === 0}
              onPress={handleBulkDelete}
              style={({ pressed }) => [
                styles.selectActionBtn,
                selectedIds.size === 0 && { opacity: 0.4 },
                pressed && styles.pressed,
              ]}>
              <SymbolView name="trash" size={18} tintColor="#ff453a" />
              <ThemedText type="smallBold" style={{ color: '#ff453a', fontSize: 12 }}>
                Delete
              </ThemedText>
            </Pressable>
          </View>
        </View>
      )}

      <CreatePackModal
        visible={createPackVisible}
        onClose={() => setCreatePackVisible(false)}
        onCreate={async (input) => {
          const pack = await createPack(input);
          if (singleStickerForPack) {
            await addStickersToPack(pack.id, [singleStickerForPack.id]);
            setSingleStickerForPack(null);
          } else if (selectedIds.size > 0) {
            await addStickersToPack(pack.id, Array.from(selectedIds));
            setSelectedIds(new Set());
            setIsSelecting(false);
          }
        }}
      />

      <AddToPackModal
        visible={addToPackVisible}
        packs={packs}
        onClose={() => {
          setAddToPackVisible(false);
          setSingleStickerForPack(null);
        }}
        onCreateNewPack={() => setCreatePackVisible(true)}
        onSelectPack={async (packId) => {
          if (singleStickerForPack) {
            await addStickersToPack(packId, [singleStickerForPack.id]);
            setSingleStickerForPack(null);
          } else if (selectedIds.size > 0) {
            await addStickersToPack(packId, Array.from(selectedIds));
            setSelectedIds(new Set());
            setIsSelecting(false);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headerBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 55, 95, 0.12)',
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 55, 95, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: '#1c1c1e',
    borderRadius: 12,
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.three,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  segmentBtnActive: {
    backgroundColor: '#2c2c2e',
  },
  gridContent: {
    paddingHorizontal: Spacing.two,
    paddingBottom: 100,
  },
  packsContent: {
    paddingHorizontal: Spacing.four,
    paddingBottom: 100,
  },
  selectionBar: {
    position: 'absolute',
    bottom: 20,
    left: Spacing.four,
    right: Spacing.four,
    height: 56,
    backgroundColor: '#1c1c1e',
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  selectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  selectActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pressed: {
    opacity: 0.6,
  },
});
