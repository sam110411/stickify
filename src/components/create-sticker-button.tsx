import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, type ViewStyle } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { GlassSurface } from '@/components/glass/glass-surface';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
};

/** Large primary "Create Sticker" action used on Home and Library empty states. */
export function CreateStickerButton({ onPress, disabled = false, style }: Props) {
  const theme = useTheme();

  return (
    <GlassSurface style={[styles.surface, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Create a new sticker from a photo"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <SymbolView name="plus.circle.fill" size={28} tintColor={theme.tint} weight="semibold" />
        <ThemedText type="button">Create Sticker</ThemedText>
      </Pressable>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  surface: {
    borderRadius: Radius.large,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two + Spacing.one,
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
    opacity: 1,
  },
  pressed: {
    opacity: 0.55,
  },
});
