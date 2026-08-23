import { SymbolView } from 'expo-symbols';
import { Image } from 'expo-image';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { PackRecord } from '@/db/types';

type Props = {
  pack: PackRecord;
  onPress: (pack: PackRecord) => void;
  onExportWhatsApp: (pack: PackRecord) => void;
};

export const PackCard = memo(function PackCard({
  pack,
  onPress,
  onExportWhatsApp,
}: Props) {
  const previews = Array.isArray(pack.previewUris)
    ? pack.previewUris.filter((u) => typeof u === 'string' && u.length > 0).slice(0, 4)
    : [];

  const displayTrayUri =
    typeof pack.trayImagePath === 'string' && pack.trayImagePath.length > 0
      ? pack.trayImagePath
      : previews.length > 0
      ? previews[0]
      : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Pack ${pack.name}`}
      onPress={() => onPress(pack)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.header}>
        <View style={styles.trayBox}>
          {displayTrayUri ? (
            <Image
              source={{ uri: displayTrayUri }}
              contentFit="contain"
              style={styles.trayImage}
            />
          ) : (
            <SymbolView name="square.stack.fill" size={22} tintColor="#8e8e93" />
          )}
        </View>

        <View style={styles.info}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {pack.name}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.authorText}>
            {pack.author} • {pack.stickerCount} sticker{pack.stickerCount === 1 ? '' : 's'}
          </ThemedText>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export to WhatsApp"
          hitSlop={12}
          onPress={(e) => {
            e.stopPropagation();
            onExportWhatsApp(pack);
          }}
          style={({ pressed }) => [styles.whatsappBtn, pressed && styles.pressed]}>
          <SymbolView name="square.and.arrow.up" size={16} tintColor="#25D366" weight="bold" />
          <ThemedText type="smallBold" style={{ color: '#25D366', fontSize: 12 }}>
            WhatsApp
          </ThemedText>
        </Pressable>
      </View>

      {previews.length > 0 && (
        <View style={styles.previewsRow}>
          {previews.map((uri, i) =>
            uri ? (
              <View key={i} style={styles.previewThumb}>
                <Image source={{ uri }} contentFit="contain" style={styles.thumbImage} />
              </View>
            ) : null
          )}
        </View>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    padding: Spacing.three,
    marginVertical: Spacing.one,
    gap: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  trayBox: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  trayImage: {
    width: '100%',
    height: '100%',
  },
  info: {
    flex: 1,
    gap: 2,
  },
  authorText: {
    fontSize: 12,
  },
  whatsappBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(37, 211, 102, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  previewsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  previewThumb: {
    width: 52,
    height: 52,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    overflow: 'hidden',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  pressed: {
    opacity: 0.75,
  },
});
