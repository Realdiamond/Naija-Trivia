/**
 * The first-visit consent banner (TRD FR-WEB-11): one plain choice, never in the way of a
 * question. Both answers look the same, so neither competes with the screen's own main button,
 * and it waits off question screens until the player is back on a normal one.
 */
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors, CONTENT_MAX_WIDTH, radius } from '../../ui/theme';
import { chooseConsent, useConsent } from './store';

/** Screens where a question is (or may be) on screen: the banner waits until they're left. */
export function hidesConsent(pathname: string): boolean {
  return (
    pathname === '/taste' ||
    pathname === '/daily/play' ||
    pathname.startsWith('/duel/') ||
    /^\/practice\/[^/]+$/.test(pathname) ||
    /^\/party\/[^/]+$/.test(pathname)
  );
}

export function ConsentBanner({ hidden = false }: { hidden?: boolean }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { choice, loaded } = useConsent();
  if (!loaded || choice || hidden) return null;
  return (
    <View
      style={[styles.wrap, { paddingBottom: 12 + insets.bottom }]}
      accessibilityRole="alert"
      testID="consent-banner"
    >
      <View style={styles.card}>
        <Text variant="label">{t('consent.title')}</Text>
        <Text variant="caption" color={colors.inkSoft}>
          {t('consent.body')}{' '}
          <Text
            variant="caption"
            style={styles.link}
            accessibilityRole="link"
            onPress={() => router.push('/privacy')}
            testID="consent-privacy"
          >
            {t('legal.privacy')}
          </Text>
        </Text>
        <View style={styles.row}>
          <Button
            label={t('consent.allow')}
            size="medium"
            variant="outline"
            onPress={() => void chooseConsent(true)}
            style={styles.button}
            testID="consent-allow"
          />
          <Button
            label={t('consent.necessary')}
            size="medium"
            variant="outline"
            onPress={() => void chooseConsent(false)}
            style={styles.button}
            testID="consent-necessary"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { color: colors.primaryInk, textDecorationLine: 'underline' },
  wrap: { backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border, padding: 12 },
  card: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    gap: 8,
    borderRadius: radius.card,
  },
  row: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
});
