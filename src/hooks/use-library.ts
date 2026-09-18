import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking } from 'react-native';
import * as Haptics from 'expo-haptics';

import { StickerRepository } from '@/db/sticker-repository';
import { CreatePackInput, PackRecord, StickerRecord } from '@/db/types';
import { StickerVision } from '@/modules/vision';

export function useLibrary() {
  const [stickers, setStickers] = useState<StickerRecord[]>([]);
  const [packs, setPacks] = useState<PackRecord[]>([]);
  const [recentStickers, setRecentStickers] = useState<StickerRecord[]>([]);
  const [stats, setStats] = useState({ totalStickers: 0, totalPacks: 0 });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [allStickers, allPacks, recents, currentStats] = await Promise.all([
        StickerRepository.getStickers(),
        StickerRepository.getPacks(),
        StickerRepository.getRecentStickers(12),
        StickerRepository.getLibraryStats(),
      ]);
      setStickers(allStickers);
      setPacks(allPacks);
      setRecentStickers(recents);
      setStats(currentStats);
    } catch (error) {
      console.warn('[useLibrary] Refresh failed:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      StickerRepository.getStickers(),
      StickerRepository.getPacks(),
      StickerRepository.getRecentStickers(12),
      StickerRepository.getLibraryStats(),
    ])
      .then(([allStickers, allPacks, recents, currentStats]) => {
        if (isMounted) {
          setStickers(allStickers);
          setPacks(allPacks);
          setRecentStickers(recents);
          setStats(currentStats);
          setLoading(false);
        }
      })
      .catch((error) => {
        console.warn('[useLibrary] Init failed:', error);
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const deleteSticker = useCallback(
    async (id: string) => {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await StickerRepository.deleteSticker(id);
      await refresh();
    },
    [refresh]
  );

  const createPack = useCallback(
    async (input: CreatePackInput) => {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const pack = await StickerRepository.createPack(input);
      await refresh();
      return pack;
    },
    [refresh]
  );

  const deletePack = useCallback(
    async (id: string) => {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await StickerRepository.deletePack(id);
      await refresh();
    },
    [refresh]
  );

  const addStickersToPack = useCallback(
    async (packId: string, stickerIds: string[]) => {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await StickerRepository.addStickersToPack(packId, stickerIds);
      await refresh();
    },
    [refresh]
  );

  const removeStickerFromPack = useCallback(
    async (stickerId: string) => {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await StickerRepository.removeStickerFromPack(stickerId);
      await refresh();
    },
    [refresh]
  );

  const exportPackToWhatsApp = useCallback(
    async (pack: PackRecord, packStickers: StickerRecord[]) => {
      if (packStickers.length === 0) {
        Alert.alert('Empty Pack', 'Please add at least one sticker to this pack before exporting.');
        return;
      }
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      try {
        const canOpen = await Linking.canOpenURL('whatsapp://');
        if (!canOpen) {
          Alert.alert('WhatsApp Not Installed', 'WhatsApp is not installed on this device.');
          return;
        }

        const stickerUris = packStickers.map((s) => s.filePath);
        const stickerEmojis = packStickers.map((s) => s.emojis);

        const isPackAnimated =
          Boolean(pack.isAnimated) ||
          packStickers.some((s) => Boolean(s.isAnimated) || s.filePath.toLowerCase().endsWith('.webp'));

        await StickerVision.exportToWhatsApp({
          identifier: pack.id,
          name: pack.name,
          publisher: pack.author || 'Stickify',
          trayImageUri: pack.trayImagePath || stickerUris[0],
          stickerUris,
          stickerEmojis,
          animated: isPackAnimated,
        });
      } catch (error) {
        console.error('[useLibrary] WhatsApp export failed:', error);
        Alert.alert('Export Failed', 'Could not export sticker pack to WhatsApp.');
      }
    },
    []
  );

  const exportSingleStickerToWhatsApp = useCallback(
    async (sticker: StickerRecord, options?: { packName?: string; author?: string }) => {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      try {
        const canOpen = await Linking.canOpenURL('whatsapp://');
        if (!canOpen) {
          Alert.alert('WhatsApp Not Installed', 'WhatsApp is not installed on this device.');
          return;
        }

        let packName = options?.packName?.trim();
        let author = options?.author?.trim();

        if (!packName && sticker.packId) {
          const pack = packs.find((p) => p.id === sticker.packId);
          if (pack) {
            packName = pack.name;
            author = pack.author;
          }
        }

        const isAnimated =
          Boolean(sticker.isAnimated) || sticker.filePath.toLowerCase().endsWith('.webp');

        await StickerVision.exportToWhatsApp({
          identifier: `single-${sticker.id}`,
          name: packName || 'Stickify Sticker',
          publisher: author || 'Stickify',
          trayImageUri: sticker.filePath,
          stickerUris: [sticker.filePath],
          stickerEmojis: [sticker.emojis],
          animated: isAnimated,
        });
      } catch (error) {
        console.error('[useLibrary] Single sticker WhatsApp export failed:', error);
        Alert.alert('Export Failed', 'Could not export sticker to WhatsApp.');
      }
    },
    [packs]
  );

  return {
    stickers,
    packs,
    recentStickers,
    stats,
    loading,
    refresh,
    deleteSticker,
    createPack,
    deletePack,
    addStickersToPack,
    removeStickerFromPack,
    exportPackToWhatsApp,
    exportSingleStickerToWhatsApp,
  };
}
