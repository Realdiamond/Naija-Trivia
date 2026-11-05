/**
 * A grey outline that holds a space while its content loads, instead of a spinner, so the
 * screen keeps its shape and nothing jumps when the real thing arrives. Give `label` to one
 * outline per group so screen readers hear "Loading…" once.
 */
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from './theme';

export function Skeleton({ style, label }: { style?: StyleProp<ViewStyle>; label?: string }) {
  return (
    <View
      accessible={label !== undefined}
      accessibilityLabel={label}
      accessibilityRole={label !== undefined ? 'progressbar' : undefined}
      style={[styles.block, style]}
    />
  );
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.sand, borderRadius: 8 },
});
