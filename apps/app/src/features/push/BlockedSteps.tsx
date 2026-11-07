/**
 * How to allow notifications once the browser or phone blocks them (the owner's ask of 7 Nov
 * 2026: Chrome showed a bell with a line in the address bar, hid its "Allow" box, and the game
 * kept asking). Three steps, then the game notices by itself.
 */
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../../i18n';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

/** Set when Chrome hid its box: the next ask shows these steps instead. */
export const QUIET_KEY = 'push.quietAt';

const WEB: MessageKey[] = ['push.stepWeb1', 'push.stepWeb2', 'push.stepBack'];
const PHONE: MessageKey[] = ['push.stepPhone1', 'push.stepPhone2', 'push.stepBack'];

export function BlockedSteps() {
  const t = useT();
  const web = Platform.OS === 'web';
  return (
    <View style={styles.steps} testID="push-steps">
      <Text variant="bodySoft">{web ? t('push.blockedWeb') : t('push.blockedPhone')}</Text>
      {(web ? WEB : PHONE).map((key, i) => (
        <View key={key} style={styles.step}>
          <View style={styles.num}>
            <Text variant="label" color={colors.white}>
              {i + 1}
            </Text>
          </View>
          <Text variant="body" style={styles.grow}>
            {t(key)}
          </Text>
        </View>
      ))}
      {web ? null : (
        <Button
          label={t('push.openSettings')}
          variant="outline"
          size="medium"
          onPress={() => void Linking.openSettings()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { gap: 10 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  num: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
  },
  grow: { flex: 1 },
});
