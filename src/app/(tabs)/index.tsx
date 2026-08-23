import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CreateStickerButton } from '@/components/create-sticker-button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { StickerCard } from '@/components/library/sticker-card';
import { AddToPackModal } from '@/components/library/add-to-pack-modal';
import { CreatePackModal } from '@/components/library/create-pack-modal';
import { Spacing } from '@/constants/theme';
import { StickerRecord } from '@/db/types';
import { useLibrary } from '@/hooks/use-library';
import { useStickerImport } from '@/hooks/use-sticker-import';

export default function HomeScreen() {
  const { pickAndEdit, isPicking } = useStickerImport();
  const {
    recentStickers,
    packs,
    stats,
    loading,
    refresh,
    deleteSticker,
    createPack,
    addStickersToPack,
    exportSingleStickerToWhatsApp,
  } = useLibrary();

  const [selectedStickerForPack, setSelectedStickerForPack] = useState<StickerRecord | null>(null);
  const [createPackVisible, setCreatePackVisible] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor="#ff375f" />}>
        <View style={styles.header}>
          <ThemedText type="title">Stickify</ThemedText>
          <ThemedText themeColor="textSecondary">
            Turn your photos into transparent stickers. Everything stays on your iPhone.
          </ThemedText>
        </View>

        <CreateStickerButton onPress={pickAndEdit} disabled={isPicking} style={styles.cta} />

        {stats.totalStickers > 0 && (
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <ThemedText type="title">{stats.totalStickers}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
                Stickers Created
              </ThemedText>
            </View>
            <View style={styles.statCard}>
              <ThemedText type="title">{stats.totalPacks}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>
                Packs Organized
              </ThemedText>
            </View>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <ThemedText type="subtitle">Recent Stickers</ThemedText>
        </View>

        {recentStickers.length === 0 ? (
          <EmptyState
            symbol="sparkles"
            title="No stickers yet"
            message="Create your first sticker and it will show up here."
          />
        ) : (
          <View style={styles.grid}>
            {recentStickers.map((sticker) => (
              <StickerCard
                key={sticker.id}
                sticker={sticker}
                onPress={exportSingleStickerToWhatsApp}
                onDelete={deleteSticker}
                onExportWhatsApp={exportSingleStickerToWhatsApp}
                onAddToPack={(s) => setSelectedStickerForPack(s)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <AddToPackModal
        visible={selectedStickerForPack !== null}
        packs={packs}
        onClose={() => setSelectedStickerForPack(null)}
        onCreateNewPack={() => setCreatePackVisible(true)}
        onSelectPack={async (packId) => {
          if (selectedStickerForPack) {
            await addStickersToPack(packId, [selectedStickerForPack.id]);
          }
        }}
      />

      <CreatePackModal
        visible={createPackVisible}
        onClose={() => setCreatePackVisible(false)}
        onCreate={async (input) => {
          const pack = await createPack(input);
          if (selectedStickerForPack) {
            await addStickersToPack(pack.id, [selectedStickerForPack.id]);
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
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.five,
    gap: Spacing.two + Spacing.one,
  },
  header: {
    gap: Spacing.one,
    marginBottom: Spacing.two,
  },
  cta: {
    marginVertical: Spacing.one,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#1c1c1e',
    borderRadius: 14,
    padding: Spacing.three,
    alignItems: 'center',
    gap: 4,
  },
  statLabel: {
    fontSize: 11,
  },
  sectionHeader: {
    marginTop: Spacing.two,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
});
