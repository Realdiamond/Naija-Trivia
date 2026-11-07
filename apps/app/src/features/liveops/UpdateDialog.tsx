/**
 * The update dialog (the owner's ask of 7 Nov 2026), in three kinds: an update the player must
 * get before playing, one they can get now or later, and a new version already downloaded that
 * a restart puts in place (an over-the-air update). UpdatePrompt decides which shows.
 */
import { Modal, StyleSheet, View } from 'react-native';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

export type UpdateKind = 'required' | 'available' | 'restart';

interface Props {
  kind: UpdateKind | null;
  onGo: () => void;
  /** Not offered when the update is required. */
  onLater: () => void;
}

export function UpdateDialog({ kind, onGo, onLater }: Props) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const required = kind === 'required';
  return (
    <Modal
      visible={kind !== null}
      transparent
      statusBarTranslucent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={required ? () => undefined : onLater}
    >
      <View style={styles.center}>
        <View style={styles.card} accessibilityRole="alert" testID={`update-${kind ?? 'none'}`}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>⬆️</Text>
          </View>
          <Text variant="heading" align="center">
            {kind === 'restart'
              ? t('update.readyTitle')
              : required
                ? t('update.requiredTitle')
                : t('update.availableTitle')}
          </Text>
          <Text variant="bodySoft" align="center">
            {kind === 'restart'
              ? t('update.readyBody')
              : required
                ? t('update.requiredBody')
                : t('update.availableBody')}
          </Text>
          <Button
            label={kind === 'restart' ? t('update.restart') : t('update.go')}
            onPress={onGo}
            style={styles.button}
            testID="update-go"
          />
          {required ? null : (
            <Button
              label={t('update.later')}
              variant="link"
              size="medium"
              onPress={onLater}
              testID="update-later"
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(14, 26, 20, 0.6)',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    gap: 12,
    padding: 24,
    borderRadius: radius.card,
    backgroundColor: colors.bg,
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  badgeText: { fontSize: 30, lineHeight: 36 },
  button: { alignSelf: 'stretch', marginTop: 4 },
});
