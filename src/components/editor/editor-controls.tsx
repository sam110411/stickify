import { SymbolView } from 'expo-symbols';
import Slider from '@react-native-community/slider';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import {
  EDITOR_LIMITS,
  EXPORT_SIZE,
} from '@/features/editor/editor-state';
import type { StickerStyle } from '@/features/editor/editor-state';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const OUTLINE_COLORS = ['#ffffff', '#000000', '#ff375f', '#0a84ff', '#ffd60a'];

type Props = {
  style: StickerStyle;
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  onStylePreviewChange: (patch: Partial<StickerStyle>) => void;
  onStyleCommit: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onResetAll: () => void;
  onSave: () => void;
};

export function EditorControls({
  style,
  canUndo,
  canRedo,
  busy,
  onStylePreviewChange,
  onStyleCommit,
  onUndo,
  onRedo,
  onResetAll,
  onSave,
}: Props) {
  const theme = useTheme();
  const outlinePx = Math.round(style.outlineWidth * EXPORT_SIZE);

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View style={styles.rowBetween}>
        <ThemedText type="smallBold">Outline</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {style.outlineWidth > 0 ? `${outlinePx} px` : 'Off'}
        </ThemedText>
      </View>
      <View style={styles.colorRow}>
        {OUTLINE_COLORS.map((color) => {
          const selected = style.outlineColor.toLowerCase() === color;
          return (
            <Pressable
              key={color}
              accessibilityRole="button"
              accessibilityLabel={`Outline color ${color}`}
              onPress={() => {
                onStylePreviewChange({ outlineColor: color });
                onStyleCommit();
              }}
              style={[
                styles.colorDot,
                { backgroundColor: color, borderColor: theme.separator },
                selected && { borderColor: theme.tint, borderWidth: 3 },
              ]}
            />
          );
        })}
      </View>
      <Slider
        minimumValue={0}
        maximumValue={EDITOR_LIMITS.outlineMax}
        step={0.002}
        value={style.outlineWidth}
        onValueChange={(value) => onStylePreviewChange({ outlineWidth: value })}
        onSlidingComplete={() => onStyleCommit()}
        minimumTrackTintColor={theme.tint}
        maximumTrackTintColor={theme.separator}
        disabled={busy}
        accessibilityLabel="Outline width"
      />

      <View style={[styles.rowBetween, styles.shadowRow]}>
        <ThemedText type="smallBold">Shadow</ThemedText>
        <Switch
          value={style.shadowOn}
          onValueChange={(value) => {
            onStylePreviewChange({ shadowOn: value });
            onStyleCommit();
          }}
          trackColor={{ true: theme.tint }}
          disabled={busy}
          accessibilityLabel="Enable drop shadow"
        />
      </View>

      <View style={styles.toolsRow}>
        <ToolButton
          symbol="arrow.uturn.backward.circle"
          label="Undo"
          disabled={!canUndo || busy}
          onPress={onUndo}
        />
        <ToolButton
          symbol="arrow.uturn.forward.circle"
          label="Redo"
          disabled={!canRedo || busy}
          onPress={onRedo}
        />
        <ToolButton
          symbol="arrow.counterclockwise.circle"
          label="Reset"
          disabled={busy}
          onPress={onResetAll}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Save sticker to photo library"
        onPress={onSave}
        disabled={busy}
        style={({ pressed }) => [
          styles.saveButton,
          pressed && styles.pressed,
        ]}>
        <SymbolView name="square.and.arrow.down" size={18} tintColor="#ffffff" weight="semibold" />
        <ThemedText type="button" style={{ color: '#ffffff' }}>
          {busy ? 'Working…' : 'Save to Photos'}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

function ToolButton({
  symbol,
  label,
  disabled,
  onPress,
}: {
  symbol: Parameters<typeof SymbolView>[0]['name'];
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
      <SymbolView
        name={symbol}
        size={24}
        tintColor={
          disabled ? theme.textSecondary : theme.text
        }
        weight="semibold"
      />
      <ThemedText type="small">{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.large,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three + Spacing.one,
    gap: Spacing.two,
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  shadowRow: {
    marginTop: Spacing.one,
  },
  colorRow: {
    flexDirection: 'row',
    gap: Spacing.two + Spacing.one,
    marginVertical: Spacing.one,
  },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
  },
  toolsRow: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    marginTop: Spacing.one,
  },
  tool: {
    alignItems: 'center',
    gap: 2,
    minWidth: 56,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: '#ff375f',
    borderRadius: 999,
    paddingVertical: 13,
    marginTop: Spacing.two,
  },
  pressed: {
    opacity: 0.55,
  },
});
