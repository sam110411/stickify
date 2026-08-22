import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CreateStickerButton } from '@/components/create-sticker-button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useStickerImport } from '@/hooks/use-sticker-import';

export default function LibraryScreen() {
  const { pickAndEdit, isPicking } = useStickerImport();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="title">Library</ThemedText>

        <CreateStickerButton onPress={pickAndEdit} disabled={isPicking} style={styles.cta} />

        <EmptyState
          symbol="square.grid.2x2"
          title="Nothing saved yet"
          message="Saved stickers and packs will live here once you create them."
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.five,
    gap: Spacing.two + Spacing.one,
  },
  cta: {
    marginTop: Spacing.three,
  },
});
