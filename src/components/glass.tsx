import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

// Evaluated once: true on iOS 26+ with Liquid Glass, false elsewhere (Android,
// older iOS, Expo Go, reduce-transparency) — where we fall back to a plain
// translucent surface so the layout still looks right.
export const glassAvailable = isLiquidGlassAvailable();

const FALLBACK_TINT = 'rgba(120,120,128,0.16)';

type GlassCardProps = {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  tintColor?: string;
};

/** A rounded Liquid Glass surface for cards, panels and rows. */
export function GlassCard({ style, children, tintColor }: GlassCardProps) {
  if (glassAvailable) {
    return (
      <GlassView glassEffectStyle="regular" tintColor={tintColor} style={[styles.card, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.card, { backgroundColor: tintColor ?? FALLBACK_TINT }, style]}>
      {children}
    </View>
  );
}

type GlassButtonProps = {
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  tintColor?: string;
  children?: ReactNode;
};

/** An interactive Liquid Glass button. */
export function GlassButton({ onPress, disabled, style, tintColor, children }: GlassButtonProps) {
  const inner = glassAvailable ? (
    <GlassView
      glassEffectStyle="regular"
      isInteractive
      tintColor={tintColor}
      style={[styles.button, style]}>
      {children}
    </GlassView>
  ) : (
    <View style={[styles.button, { backgroundColor: tintColor ?? FALLBACK_TINT }, style]}>
      {children}
    </View>
  );

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({ opacity: pressed || disabled ? 0.75 : 1 })}>
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, overflow: 'hidden' },
  button: {
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
