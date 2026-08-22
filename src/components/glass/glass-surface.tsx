import { isLiquidGlassAvailable, GlassView } from 'expo-glass-effect';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';

import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Single isolation point for iOS Liquid Glass visuals.
 * On iOS 26+ (and when not disabled by accessibility) this renders a native
 * `GlassView`; everywhere else it falls back to an opaque themed surface so
 * older supported OS versions still look intentional.
 */
function liquidGlassAvailable(): boolean {
  if (Platform.OS !== 'ios') {
    return false;
  }
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

const LIQUID = liquidGlassAvailable();

export type GlassSurfaceProps = ViewProps & {
  /** Glass style used when the native effect is available. */
  glassEffectStyle?: 'clear' | 'regular';
};

export function GlassSurface({
  style,
  glassEffectStyle = 'regular',
  children,
  ...rest
}: GlassSurfaceProps) {
  const theme = useTheme();

  if (LIQUID) {
    return (
      <GlassView
        glassEffectStyle={glassEffectStyle}
        style={[styles.glass, style]}
        {...rest}>
        {children}
      </GlassView>
    );
  }

  return (
    <View style={[styles.fallback, { backgroundColor: theme.backgroundElement }, style]} {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  glass: {
    borderRadius: Radius.large,
    overflow: 'hidden',
  },
  fallback: {
    borderRadius: Radius.large,
  },
});
