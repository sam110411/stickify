import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  symbol: SymbolViewProps['name'];
  title: string;
  message?: string;
};

/** Shared placeholder for screens with no content yet (recent stickers, library…). */
export function EmptyState({ symbol, title, message }: Props) {
  const theme = useTheme();

  return (
    <View style={styles.container}>
      <SymbolView name={symbol} size={44} tintColor={theme.textSecondary} weight="light" />
      <ThemedText type="subtitle" style={styles.title}>
        {title}
      </ThemedText>
      {message ? (
        <ThemedText themeColor="textSecondary" style={styles.message}>
          {message}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.six,
    paddingHorizontal: Spacing.three,
  },
  title: {
    marginTop: Spacing.two,
  },
  message: {
    textAlign: 'center',
    maxWidth: 280,
  },
});
