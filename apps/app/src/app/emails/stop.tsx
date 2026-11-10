/**
 * Where the link at the bottom of a welcome or reminder email lands (the owner's OK'd mock-up of
 * 10 Nov 2026): it stops that player's reminder emails, no sign-in needed, and can turn them
 * back on. The link carries the player's id and a code from the server; the page does the
 * stopping itself (a mail app that opens links to check them never runs it).
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { routes, type ReminderEmailsResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';

type State = { kind: 'working' } | { kind: 'done'; on: boolean; email: string | null } | { kind: 'failed' };

export default function StopEmails() {
  const t = useT();
  const params = useLocalSearchParams<{ u?: string; t?: string }>();
  const link = { u: String(params.u ?? ''), t: String(params.t ?? '') };
  const [state, setState] = useState<State>({ kind: 'working' });

  const set = async (on: boolean) => {
    setState({ kind: 'working' });
    try {
      const res = await api.post<ReminderEmailsResponse>(
        on ? routes.emailsStart() : routes.emailsStop(),
        link,
        { auth: 'none' },
      );
      setState({ kind: 'done', on: res.reminders, email: res.email });
    } catch {
      setState({ kind: 'failed' });
    }
  };

  useEffect(() => {
    if (link.u && link.t) void set(false);
    else setState({ kind: 'failed' });
    // Once, for the link the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const email = state.kind === 'done' ? (state.email ?? '') : '';
  return (
    <Screen>
      <View style={styles.middle} testID="emails-stop">
        <View style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.markText} color={colors.white}>
            ?
          </Text>
        </View>
        {state.kind === 'working' ? (
          <Text variant="bodySoft" align="center">
            {t('emails.working')}
          </Text>
        ) : state.kind === 'failed' ? (
          <Text variant="body" align="center" testID="emails-bad-link">
            {t('emails.badLink')}
          </Text>
        ) : state.on ? (
          <>
            <Text variant="heading" align="center" accessibilityRole="header" testID="emails-on">
              {t('emails.backOnTitle')}
            </Text>
            <Text variant="bodySoft" align="center">
              {t('emails.backOnBody', { email })}
            </Text>
          </>
        ) : (
          <>
            <Text variant="heading" align="center" accessibilityRole="header" testID="emails-off">
              {t('emails.stopTitle')}
            </Text>
            <Text variant="bodySoft" align="center">
              {t('emails.stopBody', { email })}
            </Text>
            <Text variant="bodySoft" align="center">
              {t('emails.stopSettings')}
            </Text>
          </>
        )}
        <Button label={t('emails.play')} onPress={() => router.replace('/')} testID="emails-play" />
        {state.kind === 'done' && !state.on ? (
          <Button
            label={t('emails.again')}
            variant="link"
            onPress={() => void set(true)}
            testID="emails-again"
          />
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: 16 },
  mark: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: radius.card + 4,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { fontFamily: fonts.display, fontSize: 40, lineHeight: 48 },
});
