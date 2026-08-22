import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#111114',
    textSecondary: '#6b6b74',
    background: '#f7f7fa',
    backgroundElement: '#ffffff',
    backgroundSelected: '#ececf1',
    tint: '#ff375f',
    separator: 'rgba(60,60,67,0.12)',
    checkerA: '#e9e9ee',
    checkerB: '#f8f8fb',
  },
  dark: {
    text: '#f5f5f7',
    textSecondary: '#98989f',
    background: '#000000',
    backgroundElement: '#1c1c20',
    backgroundSelected: '#2a2a30',
    tint: '#ff5c7a',
    separator: 'rgba(235,235,245,0.16)',
    checkerA: '#232327',
    checkerB: '#2d2d33',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** Corner radius scale aligned with iOS continuous-corner feel. */
export const Radius = {
  medium: 16,
  large: 28,
} as const;
