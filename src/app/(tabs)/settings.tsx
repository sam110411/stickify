import Constants from 'expo-constants';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function SettingsScreen() {
  const version = Constants.expoConfig?.version ?? '0.1.0';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="title">Settings</ThemedText>

        <ThemedText type="subtitle" themeColor="textSecondary" style={styles.groupLabel}>
          About
        </ThemedText>
        <ThemedView type="backgroundElement" style={styles.card}>
          <Row label="Version" value={version} />
          <Separator />
          <Row label="License" value="Open source (MIT)" />
        </ThemedView>

        <ThemedText type="subtitle" themeColor="textSecondary" style={styles.groupLabel}>
          Privacy
        </ThemedText>
        <ThemedView type="backgroundElement" style={[styles.card, styles.privacyCard]}>
          <ThemedText>
            Stickify works entirely on your iPhone. Photos are processed on-device and never
            uploaded. There are no ads, accounts, analytics or tracking of any kind.
          </ThemedText>
        </ThemedView>

        <ThemedText type="small" themeColor="textSecondary" style={styles.footer}>
          Stickify is a free, open-source sticker maker.
        </ThemedText>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <ThemedText>{label}</ThemedText>
      <ThemedText themeColor="textSecondary">{value}</ThemedText>
    </View>
  );
}

function Separator() {
  const theme = useTheme();
  return <View style={[styles.separator, { backgroundColor: theme.separator }]} />;
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.five,
    gap: Spacing.two,
  },
  groupLabel: {
    marginTop: Spacing.three,
    marginBottom: Spacing.half,
    fontSize: 15,
  },
  card: {
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  privacyCard: {
    paddingVertical: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  footer: {
    textAlign: 'center',
    marginTop: Spacing.four,
  },
});
