import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';

import { CreateStickerButton } from '@/components/create-sticker-button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { StickerCard } from '@/components/library/sticker-card';
import { PackCard } from '@/components/library/pack-card';
import { AddToPackModal } from '@/components/library/add-to-pack-modal';
import { CreatePackModal } from '@/components/library/create-pack-modal';
import { ExportPromptModal } from '@/components/export/export-prompt-modal';
import { WhatsAppExportModal } from '@/components/export/whatsapp-export-modal';
import { Spacing } from '@/constants/theme';
import { StickerRecord } from '@/db/types';
import { StickerRepository } from '@/db/sticker-repository';
import { StickerVision } from '@/modules/vision';
import { useLibrary } from '@/hooks/use-library';

export default function HomeScreen() {
  const router = useRouter();
  const [isPicking, setIsPicking] = useState(false);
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

  const [whatsAppExportSticker, setWhatsAppExportSticker] = useState<StickerRecord | null>(null);

  const handleExportSticker = (sticker: StickerRecord) => {
    if (sticker.packId) {
      exportSingleStickerToWhatsApp(sticker);
    } else {
      setWhatsAppExportSticker(sticker);
    }
  };

  const toggleSelectSticker = (sticker: StickerRecord) => {
    if (!isSelecting) {
      handleExportSticker(sticker);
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

  const [videoProcessing, setVideoProcessing] = useState(false);
  const [videoStatusText, setVideoStatusText] = useState('');
  const [videoExportModalVisible, setVideoExportModalVisible] = useState(false);
  const [newVideoSticker, setNewVideoSticker] = useState<StickerRecord | null>(null);

  const handleCreatePress = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setIsPicking(true);
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted && permission.status !== 'granted') {
        Alert.alert(
          'Photos Access Is Off',
          'Stickify needs access to your photos to create stickers.',
          [
            { text: 'Not Now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        quality: 1,
      });

      if (result.canceled || !result.assets?.[0]) {
        return;
      }

      const asset = result.assets[0];
      const isVideo =
        asset.type === 'video' ||
        (asset.duration != null && asset.duration > 0) ||
        /\.(mp4|mov|m4v|webm)$/i.test(asset.uri);

      if (isVideo) {
        let videoUri = asset.uri;
        let durationSec =
          asset.duration != null && asset.duration > 0
            ? asset.duration > 100
              ? asset.duration / 1000
              : asset.duration
            : 0;

        if (durationSec <= 0) {
          try {
            durationSec = await StickerVision.getVideoDuration(asset.uri);
          } catch {
            durationSec = 0;
          }
        }

        // If video duration is over 5 seconds, use native iOS trimmer
        if (durationSec > 5.05) {
          try {
            videoUri = await StickerVision.trimVideo(asset.uri, 5.0);
          } catch (trimError: any) {
            if (trimError?.message?.includes('CANCELED')) {
              return;
            }
            console.warn('[Home] Video trim canceled or failed:', trimError);
            return;
          }
        }

        setVideoProcessing(true);
        setVideoStatusText('Converting video to animated sticker…');

        const converted = await StickerVision.convertVideoToAnimatedWebP({
          videoUri,
          duration: 5.0,
          fps: 30,
        });

        console.log('[Home] Video sticker converted:', {
          fps: converted.fps,
          quality: converted.quality,
          size: converted.size,
          frameCount: converted.frameCount,
          engine: converted.encoderEngine,
        });

        const saved = await StickerRepository.saveSticker({
          filePath: converted.uri,
          width: 512,
          height: 512,
          emojis: [],
          isAnimated: true,
        });

        await refresh();
        setNewVideoSticker(saved);
        setVideoExportModalVisible(true);
      } else {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.push({ pathname: '/editor', params: { uri: asset.uri } });
      }
    } catch (error) {
      console.error('[Home] Create sticker failed:', error);
      Alert.alert('Error', 'Could not process the selected media.');
    } finally {
      setIsPicking(false);
      setVideoProcessing(false);
      setVideoStatusText('');
    }
  };

  const handleBulkAddToPack = () => {
    if (selectedIds.size === 0) return;
    setAddToPackVisible(true);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerTitleGroup}>
          <ThemedText type="title">Stickify</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.headerSubtitle}>
            Turn photos into transparent stickers & WhatsApp packs.
          </ThemedText>
        </View>
      </View>

      <View style={styles.ctaContainer}>
        <CreateStickerButton onPress={handleCreatePress} disabled={isPicking || videoProcessing} />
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
            All Stickers ({stickers.length})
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

      {/* Action Subheader */}
      <View style={styles.subHeader}>
        {tab === 'stickers' ? (
          <>
            <ThemedText type="smallBold" themeColor="textSecondary">
              {stickers.length} STICKER{stickers.length === 1 ? '' : 'S'}
            </ThemedText>
            {stickers.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isSelecting ? 'Done selecting' : 'Select stickers'}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setIsSelecting((prev) => !prev);
                  setSelectedIds(new Set());
                }}
                style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={{ color: '#ff375f' }}>
                  {isSelecting ? 'Done' : 'Select'}
                </ThemedText>
              </Pressable>
            )}
          </>
        ) : (
          <>
            <ThemedText type="smallBold" themeColor="textSecondary">
              {packs.length} PACK{packs.length === 1 ? '' : 'S'}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New pack"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setCreatePackVisible(true);
              }}
              style={({ pressed }) => [styles.newPackBtn, pressed && styles.pressed]}>
              <SymbolView name="plus" size={14} tintColor="#ffffff" weight="bold" />
              <ThemedText type="smallBold" style={{ color: '#ffffff' }}>
                New Pack
              </ThemedText>
            </Pressable>
          </>
        )}
      </View>

      {tab === 'stickers' ? (
        stickers.length === 0 ? (
          <EmptyState
            symbol="sparkles"
            title="No stickers yet"
            message="Tap 'Create Sticker' above to turn any photo into a transparent sticker!"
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
                onExportWhatsApp={handleExportSticker}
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
          symbol="square.stack.fill"
          title="No sticker packs yet"
          message="Create a pack to bundle multiple stickers together and export to WhatsApp."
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
                const packStickers = stickers.filter((s) => s.packId === p.id);
                await exportPackToWhatsApp(p, packStickers);
              }}
            />
          )}
        />
      )}

      {/* Multi-select bottom floating toolbar */}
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

      {/* Video Processing Modal */}
      <Modal visible={videoProcessing} transparent animationType="fade">
        <View style={styles.loadingOverlay}>
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color="#ff375f" />
            <ThemedText type="smallBold" style={{ marginTop: 14 }}>
              {videoStatusText || 'Processing video…'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={{ fontSize: 12, marginTop: 4 }}>
              Generating WhatsApp animated sticker
            </ThemedText>
          </View>
        </View>
      </Modal>

      {/* Video Export Prompt Modal */}
      <ExportPromptModal
        visible={videoExportModalVisible}
        stickerUri={newVideoSticker?.filePath ?? null}
        isAnimated={true}
        onExportWhatsApp={async (packName, author) => {
          if (newVideoSticker) {
            await exportSingleStickerToWhatsApp(newVideoSticker, { packName, author });
          }
        }}
        onSaveInApp={() => setVideoExportModalVisible(false)}
        onSavePhotos={async () => {
          if (!newVideoSticker) return;
          const permission = await MediaLibrary.requestPermissionsAsync(true);
          if (!permission.granted && permission.status !== 'granted') {
            Alert.alert('Photos Access Is Off', 'Permission required to save to photos.');
            return;
          }
          await MediaLibrary.Asset.create(newVideoSticker.filePath);
        }}
        onClose={() => setVideoExportModalVisible(false)}
      />

      {/* Unpackaged Sticker WhatsApp Export Modal */}
      <WhatsAppExportModal
        visible={whatsAppExportSticker !== null}
        stickerUri={whatsAppExportSticker?.filePath ?? null}
        isAnimated={Boolean(whatsAppExportSticker?.isAnimated)}
        onExport={async (packName, author) => {
          if (whatsAppExportSticker) {
            await exportSingleStickerToWhatsApp(whatsAppExportSticker, { packName, author });
            setWhatsAppExportSticker(null);
          }
        }}
        onClose={() => setWhatsAppExportSticker(null)}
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
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.one,
  },
  headerTitleGroup: {
    gap: 2,
  },
  headerSubtitle: {
    fontSize: 13,
  },
  ctaContainer: {
    paddingHorizontal: Spacing.four,
    marginVertical: Spacing.two,
  },
  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: '#1c1c1e',
    borderRadius: 12,
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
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
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.one,
  },
  textBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  newPackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ff375f',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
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
  loadingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingCard: {
    width: '100%',
    maxWidth: 280,
    backgroundColor: '#1c1c1e',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
});
