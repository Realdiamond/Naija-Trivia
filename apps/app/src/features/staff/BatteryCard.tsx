/**
 * On Android, a card on the Staff tab for as long as the phone limits the app's battery use. Many
 * phones (Samsung, Tecno, Infinix, Xiaomi) hold back an app's notifications to save battery, so
 * staff alerts would arrive late or not at all. It says where the setting is and opens the app's
 * own settings page; coming back with it changed, the card goes away by itself.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import * as Battery from 'expo-battery';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

const STEPS = [
  'Tap Open settings below.',
  'Tap Battery (on some phones: App battery usage).',
  'Choose Unrestricted (or “Don’t optimise”, “No restrictions”).',
];

export function BatteryCard() {
  const [limited, setLimited] = useState(false);

  const check = useCallback(() => {
    if (Platform.OS !== 'android') return;
    Battery.isBatteryOptimizationEnabledAsync()
      .then(setLimited)
      .catch(() => setLimited(false));
  }, []);

  useEffect(() => {
    check();
    // Back from Settings: look again, so the card leaves once the change is made.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  if (!limited) return null;
  return (
    <View style={styles.card} testID="staff-battery">
      <Text variant="heading">Let alerts arrive on time</Text>
      <Text variant="body">
        This phone saves battery by holding back the app’s notifications, so staff alerts can come late. Turn
        that off:
      </Text>
      {STEPS.map((step, i) => (
        <Text key={step} variant="body">
          {i + 1}. {step}
        </Text>
      ))}
      <Button
        label="Open settings"
        icon="settings"
        onPress={() => void Linking.openSettings()}
        testID="staff-battery-open"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 6,
    padding: 16,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentTint,
  },
});
