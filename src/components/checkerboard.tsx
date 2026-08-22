import { useMemo } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type Props = {
  /** Cell size in points. */
  cell?: number;
  /** Rendered area in points; overflow is clipped by the parent. */
  width?: number;
  height?: number;
  style?: ViewStyle;
};

/**
 * Transparency checkerboard used behind sticker previews so alpha is visible.
 */
export function Checkerboard({ cell = 16, width = 400, height = 400, style }: Props) {
  const theme = useTheme();

  const rows = Math.ceil(height / cell);
  const cols = Math.ceil(width / cell);

  const cells = useMemo(() => {
    const result: React.ReactNode[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        result.push(
          <View
            key={`${r}-${c}`}
            style={{
              width: cell,
              height: cell,
              backgroundColor: (r + c) % 2 === 0 ? theme.checkerA : theme.checkerB,
            }}
          />
        );
      }
    }
    return result;
  }, [rows, cols, cell, theme]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.grid, style]} aria-hidden>
      {cells}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
