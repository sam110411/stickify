import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CreateStickerButton } from '@/components/create-sticker-button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useStickerImport } from '@/hooks/use-sticker-import';

export default function HomeScreen() {
  const { pickAndEdit, isPicking } = useStickerImport();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <ThemedText type="title">Stickify</ThemedText>
          <ThemedText themeColor="textSecondary">
            Turn your photos into transparent stickers. Everything stays on your iPhone.
          </ThemedText>
        </View>

        <CreateStickerButton onPress={pickAndEdit} disabled={isPicking} style={styles.cta} />

        <ThemedText type="subtitle" style={styles.sectionTitle}>
          Recent
        </ThemedText>
        <EmptyState
          symbol="sparkles"
          title="No stickers yet"
          message="Create your first sticker and it will show up here."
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
  header: {
    gap: Spacing.one,
    marginBottom: Spacing.three,
  },
  cta: {
    marginVertical: Spacing.two,
  },
  sectionTitle: {
    marginTop: Spacing.four,
  },
});
