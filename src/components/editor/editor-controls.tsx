import { SymbolView } from 'expo-symbols';
import Slider from '@react-native-community/slider';
import { useState } from 'react';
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

const PALETTE_COLORS = ['#ffffff', '#000000', '#ff375f', '#0a84ff', '#ffd60a'];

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
  onCrop: () => void;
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
  onCrop,
  onSave,
}: Props) {
  const theme = useTheme();
  const [activeTab, setActiveTab] = useState<'outline' | 'glow'>('outline');

  const outlinePx = Math.round(style.outlineWidth * EXPORT_SIZE);
  const glowPx = Math.round(style.glowRadius * EXPORT_SIZE);

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      {/* Segmented Control: Outline | Glow */}
      <View style={styles.segmentedContainer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Outline effect"
          onPress={() => setActiveTab('outline')}
          style={[
            styles.segmentButton,
            activeTab === 'outline' && { backgroundColor: theme.backgroundSelected },
          ]}>
          <ThemedText
            type="smallBold"
            style={[activeTab !== 'outline' && { color: theme.textSecondary }]}>
            Outline
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Glow effect"
          onPress={() => setActiveTab('glow')}
          style={[
            styles.segmentButton,
            activeTab === 'glow' && { backgroundColor: theme.backgroundSelected },
          ]}>
          <ThemedText
            type="smallBold"
            style={[activeTab !== 'glow' && { color: theme.textSecondary }]}>
            Glow
          </ThemedText>
        </Pressable>
      </View>

      {activeTab === 'outline' ? (
        <>
          <View style={styles.rowBetween}>
            <ThemedText type="smallBold">Outline</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {style.outlineWidth > 0 ? `${outlinePx} px` : 'Off'}
            </ThemedText>
          </View>
          <View style={styles.colorRow}>
            {PALETTE_COLORS.map((color) => {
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
        </>
      ) : (
        <>
          <View style={styles.rowBetween}>
            <ThemedText type="smallBold">Glow</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {style.glowRadius > 0 ? `${glowPx} px` : 'Off'}
            </ThemedText>
          </View>
          <View style={styles.colorRow}>
            {PALETTE_COLORS.map((color) => {
              const selected = style.glowColor.toLowerCase() === color;
              return (
                <Pressable
                  key={color}
                  accessibilityRole="button"
                  accessibilityLabel={`Glow color ${color}`}
                  onPress={() => {
                    onStylePreviewChange({ glowColor: color });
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
            maximumValue={EDITOR_LIMITS.glowRadiusMax}
            step={0.002}
            value={style.glowRadius}
            onValueChange={(value) => onStylePreviewChange({ glowRadius: value })}
            onSlidingComplete={() => onStyleCommit()}
            minimumTrackTintColor={theme.tint}
            maximumTrackTintColor={theme.separator}
            disabled={busy}
            accessibilityLabel="Glow radius"
          />
        </>
      )}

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
          symbol="crop"
          label="Crop"
          disabled={busy}
          onPress={onCrop}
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
    paddingVertical: Spacing.two + Spacing.one,
    gap: Spacing.two,
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
  },
  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: 'rgba(120, 120, 128, 0.15)',
    borderRadius: Radius.medium,
    padding: 3,
    marginBottom: Spacing.one,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: Radius.medium - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  shadowRow: {
    marginTop: 2,
  },
  colorRow: {
    flexDirection: 'row',
    gap: Spacing.two + Spacing.one,
    marginVertical: 2,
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
    marginTop: 2,
  },
  tool: {
    alignItems: 'center',
    gap: 2,
    minWidth: 50,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: '#ff375f',
    borderRadius: 999,
    paddingVertical: 13,
    marginTop: Spacing.one,
  },
  pressed: {
    opacity: 0.55,
  },
});
