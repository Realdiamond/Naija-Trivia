/**
 * Settings (UX §1): language, notifications, Data Saver (build plan step 2.8b), family mode,
 * being findable from contacts, a copy of your data and deleting your account (step 2.8a), and
 * signing out.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { routes, type Me, type UpdateMeRequest } from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../api';
import { trackEvent } from '../analytics';
import { signOut, useSession } from '../auth/session';
import { dataSaverOn } from '../features/dataSaver/rules';
import { sendQueued, usePractice } from '../features/practice/store';
import { chooseDataSaver, useDataSaver } from '../features/dataSaver/store';
import { useLanguage, useT, type MessageKey } from '../i18n';
import { saveFromApi } from '../platform/saveData';
import { useInstall } from '../platform/install';
import { IosInstallSheet } from '../features/install/IosGuide';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { colors, radius } from '../ui/theme';
import { embedded } from '../features/vatar/embed';

export default function Settings() {
  const t = useT();
  const status = useSession((s) => s.status);
  const signedIn = status === 'guest' || status === 'account';
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>(routes.me()), enabled: signedIn });
  const language = useLanguage((s) => s.language);
  const setLanguage = useLanguage((s) => s.setLanguage);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  // An iPhone browser: the steps to add it to the home screen are a tap away here too.
  const iphoneWeb = useInstall((s) => s.way === 'ios');
  const [guide, setGuide] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // A change the server refused: the switch goes back, and this says so beside it.
  const [failed, setFailed] = useState<keyof UpdateMeRequest | null>(null);

  // Signing out takes the downloaded practice packs, and practice games not sent yet, off this
  // phone. Games are sent first if they can be; it asks only when something would still be lost.
  const leave = async () => {
    setSigningOut(true);
    await signOut();
    router.replace('/welcome');
  };
  const askSignOut = async () => {
    setSigningOut(true);
    await sendQueued().catch(() => undefined);
    const { packs, queue } = usePractice.getState();
    setSigningOut(false);
    if (Object.keys(packs).length > 0 || queue.length > 0) setConfirmingSignOut(true);
    else void leave();
  };
  const dataSaver = useDataSaver();

  const save = useMutation({
    mutationFn: (changes: UpdateMeRequest) => api.request<Me>('PATCH', routes.me(), { body: changes }),
    onMutate: (changes) => {
      setFailed(null);
      queryClient.setQueryData<Me>(['me'], (old) => old && { ...old, ...changes });
    },
    onSuccess: (data) => queryClient.setQueryData(['me'], data),
    onError: (_error, changes) => {
      setFailed((Object.keys(changes)[0] as keyof UpdateMeRequest | undefined) ?? null);
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });

  if (status === 'signed_out') return <Redirect href="/welcome" />;

  const pickLanguage = (next: 'en' | 'pcm') => {
    setLanguage(next);
    save.mutate({ language: next });
  };

  // Kept on the device straight away, and in the profile for the player's other phones.
  const pickDataSaver = (choice: boolean | null) => {
    chooseDataSaver(choice);
    save.mutate({ data_saver: choice });
    if (choice !== null) trackEvent('data_saver_toggled', { on: choice });
  };

  const download = async () => {
    setSaving(true);
    setNote(null);
    try {
      await saveFromApi(routes.meExport(), `sheyyousabi-data-${new Date().toISOString().slice(0, 10)}.json`);
      setNote(t('settings.downloaded'));
    } catch (e) {
      setNote(errorMessage(e, t('error.network')));
    } finally {
      setSaving(false);
    }
  };

  const restricted = me.data?.status === 'restricted';
  return (
    <Screen back backTo="/home" contentStyle={styles.content}>
      <Text variant="title" accessibilityRole="header">
        {t('settings.title')}
      </Text>

      <Text variant="heading" accessibilityRole="header" style={styles.section}>
        {t('settings.language')}
      </Text>
      <View style={styles.choices} accessibilityRole="radiogroup">
        {(['en', 'pcm'] as const).map((l) => (
          <Pressable
            key={l}
            accessibilityRole="radio"
            accessibilityState={{ checked: language === l }}
            onPress={() => pickLanguage(l)}
            style={[styles.choice, language === l && styles.chosen]}
            testID={`language-${l}`}
          >
            <Text variant="label">{l === 'en' ? 'English' : 'Pidgin'}</Text>
          </Pressable>
        ))}
      </View>

      {failed === 'language' ? <SaveFailed /> : null}

      <Text variant="heading" accessibilityRole="header" style={styles.section}>
        {t('settings.playing')}
      </Text>
      {embedded ? null : (
        <Row
          label="settings.notifications"
          onPress={() => router.push('/notifications')}
          testID="open-notify"
        />
      )}
      {/* Only players who signed in with Google or an email code have an address (10 Nov 2026). */}
      {me.data?.email && status === 'account' ? (
        <Toggle
          label="settings.reminderEmails"
          hint="settings.reminderEmailsHint"
          hintValues={{ email: me.data.email }}
          value={me.data.email_reminders}
          disabled={false}
          failed={failed === 'email_reminders'}
          onChange={(email_reminders) => save.mutate({ email_reminders })}
          testID="reminder-emails"
        />
      ) : null}

      <Toggle
        label="settings.dataSaver"
        hint={
          dataSaver.choice !== null
            ? 'settings.dataSaverHint'
            : dataSaver.slow
              ? 'settings.dataSaverAutoOn'
              : 'settings.dataSaverAutoOff'
        }
        value={dataSaverOn(dataSaver)}
        disabled={false}
        onChange={pickDataSaver}
        testID="data-saver"
      />
      {dataSaver.choice !== null ? (
        <Button
          label={t('settings.dataSaverAuto')}
          variant="link"
          size="medium"
          onPress={() => pickDataSaver(null)}
          testID="data-saver-auto"
        />
      ) : null}

      {me.data && status === 'account' ? (
        <Toggle
          label="settings.familyMode"
          hint={restricted ? 'settings.familyModeLocked' : 'settings.familyModeHint'}
          value={me.data.family_mode}
          disabled={restricted}
          failed={failed === 'family_mode'}
          onChange={(family_mode) => save.mutate({ family_mode })}
          testID="family-mode"
        />
      ) : status === 'account' && me.isPending ? (
        // Its place held while it loads, so the rows below don't jump.
        <Skeleton style={styles.rowSkeleton} />
      ) : null}

      <Text variant="heading" accessibilityRole="header" style={styles.section}>
        {t('settings.privacy')}
      </Text>
      {me.data && status === 'account' ? (
        <Toggle
          label="settings.discoverable"
          hint="settings.discoverableHint"
          value={me.data.discoverable}
          disabled={restricted}
          failed={failed === 'discoverable'}
          onChange={(discoverable) => save.mutate({ discoverable })}
          testID="discoverable"
        />
      ) : status === 'account' && me.isPending ? (
        // Its place held while it loads, so the rows below don't jump.
        <Skeleton style={styles.rowSkeleton} />
      ) : null}
      <Row label="legal.privacy" onPress={() => router.push('/privacy')} testID="open-privacy" />
      <Row label="legal.terms" onPress={() => router.push('/terms')} testID="open-terms" />

      <Text variant="heading" accessibilityRole="header" style={styles.section}>
        {t('settings.helpHeading')}
      </Text>
      <Row label="settings.help" onPress={() => router.push('/help')} testID="open-help" />
      {iphoneWeb ? (
        <Row label="settings.addToHome" onPress={() => setGuide(true)} testID="open-add-to-home" />
      ) : null}
      <IosInstallSheet visible={guide} onClose={() => setGuide(false)} />

      <Text variant="heading" accessibilityRole="header" style={styles.section}>
        {t('settings.yourData')}
      </Text>
      <Row label="settings.download" onPress={() => void download()} busy={saving} testID="download-data" />
      {note ? (
        <Text variant="body" accessibilityLiveRegion="polite" testID="download-note">
          {note}
        </Text>
      ) : null}
      <Row
        label="settings.delete"
        danger
        onPress={() => router.push('/delete-account')}
        testID="open-delete"
      />

      {/* Inside Lagos Life you are your Lagos Life self: nothing to sign out of. */}
      {status === 'account' && !embedded ? (
        <Button
          label={t('home.signOut')}
          variant="link"
          size="medium"
          icon="logout"
          loading={signingOut}
          onPress={() => void askSignOut()}
          testID="sign-out"
        />
      ) : null}
      <Dialog
        visible={confirmingSignOut}
        title={t('settings.signOutTitle')}
        body={t('settings.signOutBody')}
        confirmLabel={t('home.signOut')}
        cancelLabel={t('settings.signOutStay')}
        onConfirm={() => {
          setConfirmingSignOut(false);
          void leave();
        }}
        onCancel={() => setConfirmingSignOut(false)}
        testID="sign-out-dialog"
      />
    </Screen>
  );
}

function Row({
  label,
  onPress,
  danger = false,
  busy = false,
  testID,
}: {
  label: MessageKey;
  onPress: () => void;
  danger?: boolean;
  busy?: boolean;
  testID: string;
}) {
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID={testID}
    >
      <Text variant="body" color={danger ? colors.wrongInk : colors.ink} style={styles.grow}>
        {t(label)}
      </Text>
      {/* One arrow for every row that opens something (it was a mix of bell, arrows and a cross). */}
      <Icon
        name={busy ? 'clock' : 'chevron-right'}
        size={20}
        color={danger ? colors.wrongInk : colors.inkSoft}
      />
    </Pressable>
  );
}

function Toggle({
  label,
  hint,
  hintValues,
  value,
  disabled,
  failed = false,
  onChange,
  testID,
}: {
  label: MessageKey;
  hint: MessageKey;
  /** Filled into the hint, e.g. the address emails go to. */
  hintValues?: Record<string, string | number>;
  value: boolean;
  disabled: boolean;
  /** The last change didn't save: the switch is back where it was, and this says so. */
  failed?: boolean;
  onChange: (value: boolean) => void;
  testID: string;
}) {
  const t = useT();
  return (
    <View>
      {/* The whole row flips the switch, not only the switch itself. */}
      <Pressable
        accessibilityRole="switch"
        aria-checked={value}
        aria-disabled={disabled}
        accessibilityLabel={t(label)}
        disabled={disabled}
        onPress={() => onChange(!value)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        testID={`${testID}-row`}
      >
        <View style={styles.grow}>
          <Text variant="body">{t(label)}</Text>
          <Text variant="caption">{t(hint, hintValues)}</Text>
        </View>
        {/* The row takes the tap (so a tap on the switch doesn't count twice); the switch shows it. */}
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Switch
            value={value}
            disabled={disabled}
            onValueChange={onChange}
            // The off track at 3.5:1, so an off switch can be seen (WCAG 1.4.11).
            trackColor={{ true: colors.primary, false: colors.inputBorder }}
            testID={testID}
          />
        </View>
      </Pressable>
      {failed ? <SaveFailed /> : null}
    </View>
  );
}

function SaveFailed() {
  const t = useT();
  return (
    <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite" testID="save-failed">
      {t('settings.saveFailed')}
    </Text>
  );
}

const styles = StyleSheet.create({
  rowSkeleton: { height: 64, borderRadius: radius.card },
  content: { gap: 8, paddingBottom: 24 },
  section: { marginTop: 16 },
  choices: { flexDirection: 'row', gap: 10 },
  choice: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chosen: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
});
