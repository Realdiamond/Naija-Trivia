/**
 * An icon on its own as a button: always a 44×44 box (Apple's and WCAG's minimum), with a
 * pressed look. A real box rather than hitSlop, because react-native-web ignores hitSlop, so
 * on the web the tap area was only as big as the icon.
 */
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './icons';
import { colors } from './theme';

interface Props {
  icon: IconName;
  /** Read out by screen readers; the icon has no words. */
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function IconButton({ icon, label, onPress, color, size = 26, disabled, style, testID }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.box, pressed && styles.pressed, style]}
      testID={testID}
    >
      <Icon name={icon} size={size} color={color ?? colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: 'rgba(20, 35, 27, 0.1)' },
});
