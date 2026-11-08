/**
 * A new party room (mockup 17): the categories, how many questions, how long each, family-safe, the
 * Wahala Round, and whether the host plays or their screen is the big screen (UX §2.3).
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { PARTY_QUESTION_COUNTS, PARTY_TIMERS_S } from '@sheyyousabi/game-rules';
import { routes, type CategoriesResponse, type PartySettings } from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/session';
import { party, saveSeat } from '../../features/party/api';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { CategoryDot } from '../../ui/game';
import { Icon } from '../../ui/icons';
import { Screen } from '../../ui/Screen';
import { Skeleton } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { category, colors, radius } from '../../ui/theme';

export default function NewParty() {
  const t = useT();
  const { status, user } = useSession();
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<CategoriesResponse>(routes.categories(), { auth: 'none' }),
  });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [questions, setQuestions] = useState<PartySettings['questions']>(10);
  const [timer, setTimer] = useState<PartySettings['timer_s']>(15);
  const [familySafe, setFamilySafe] = useState(true);
  const [wahala, setWahala] = useState(true);
  const [hostPlays, setHostPlays] = useState(true);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The timer and the switches wait behind "More options": the defaults suit most rooms.
  const [more, setMore] = useState(false);

  if (status === 'signed_out') return <Redirect href="/welcome" />;

  const all = categories.data?.categories.map((c) => c.id) ?? [];
  // Every category to begin with.
  const chosen = picked ?? all;
  const toggle = (id: string) =>
    setPicked(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);
  const needsNickname = !user?.username;
  // Why Create room is grey, said under it rather than left to guess.
  const blocked = categories.isError
    ? t('party.packsFailed')
    : categories.isSuccess && chosen.length === 0
      ? t('party.needPack')
      : needsNickname && nickname.trim().length < 2
        ? t('party.needNickname')
        : null;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const { room, seat } = await party.create({
        settings: {
          questions,
          timer_s: timer,
          categories: chosen,
          family_safe: familySafe,
          wahala,
          host_plays: hostPlays,
        },
        ...(needsNickname ? { nickname: nickname.trim() } : {}),
      });
      saveSeat(seat);
      router.replace(`/party/${room.code}`);
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      backTo="/party"
      footer={
        <>
          {error ? (
            <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          {blocked ? (
            <Text variant="caption" align="center" testID="party-create-why">
              {blocked}
            </Text>
          ) : null}
          <Button
            label={t('party.create')}
            loading={busy}
            disabled={blocked !== null || chosen.length === 0}
            onPress={() => void create()}
            testID="party-create"
          />
        </>
      }
    >
      <Text variant="display" accessibilityRole="header">
        {t('party.newTitle')}
      </Text>
      <Button
        label={t('party.haveCode')}
        variant="link"
        size="medium"
        onPress={() => router.push('/party/join')}
        style={styles.joinLink}
        testID="party-have-code"
      />

      {needsNickname ? (
        <Field
          label={t('party.nickname')}
          hint={t('party.nicknameHint')}
          placeholder={t('party.nicknamePlaceholder')}
          value={nickname}
          onChangeText={setNickname}
          maxLength={20}
          autoCapitalize="words"
          testID="party-nickname"
        />
      ) : null}

      <Text variant="heading" style={styles.section}>
        {t('party.packs')}
      </Text>
      {categories.isError ? (
        <View style={styles.failed} testID="party-packs-failed">
          <Text variant="body" color={colors.wrongInk}>
            {t('party.packsFailed')}
          </Text>
          <Button
            label={t('error.retry')}
            variant="outline"
            size="medium"
            onPress={() => void categories.refetch()}
          />
        </View>
      ) : null}
      <View style={styles.chips}>
        {categories.isPending
          ? [0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton
                key={i}
                style={styles.chipSkeleton}
                label={i === 0 ? t('common.loading') : undefined}
              />
            ))
          : null}
        {categories.data?.categories.map((c) => {
          const on = chosen.includes(c.id);
          return (
            <Pressable
              key={c.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(c.id)}
              style={[styles.chip, on && styles.chipOn]}
              testID={`party-pack-${c.id}`}
            >
              <CategoryDot id={c.id} />
              <Text variant="label">{category(c.id).name}</Text>
              {/* Chosen is said by a tick too, not by colour alone (UX audit L25). */}
              {on ? <Icon name="check" size={16} color={colors.primaryInk} strokeWidth={3} /> : null}
            </Pressable>
          );
        })}
      </View>

      <Text variant="heading" style={styles.section}>
        {t('party.questions')}
      </Text>
      <Segments
        values={PARTY_QUESTION_COUNTS}
        value={questions}
        label={(n) => String(n)}
        onChange={setQuestions}
        testID="party-questions"
      />

      <Button
        label={more ? t('party.fewerOptions') : t('party.moreOptions')}
        variant="link"
        size="medium"
        onPress={() => setMore(!more)}
        style={styles.more}
        testID="party-more"
      />
      {more ? (
        <>
          <Text variant="heading" style={styles.section}>
            {t('party.timer')}
          </Text>
          <Segments
            values={PARTY_TIMERS_S}
            value={timer}
            label={(n) => t('party.seconds', { n })}
            onChange={setTimer}
            testID="party-timer"
          />

          <View style={styles.switches}>
            <SwitchRow
              label={t('party.familySafe')}
              hint={t('party.familySafeHint')}
              value={familySafe}
              onChange={setFamilySafe}
              testID="party-family-safe"
            />
            <SwitchRow
              label={t('party.wahala')}
              hint={t('party.wahalaHint')}
              value={wahala}
              onChange={setWahala}
              testID="party-wahala-round"
            />
            <SwitchRow
              label={t('party.hostPlays')}
              hint={t('party.hostPlaysHint')}
              value={hostPlays}
              onChange={setHostPlays}
              testID="party-host-plays"
              last
            />
          </View>
        </>
      ) : null}
      <View style={styles.capacity}>
        <Icon name="users" size={20} color={colors.inkSoft} />
        <Text variant="bodySoft">{t('party.capacity')}</Text>
      </View>
    </Screen>
  );
}

function Segments<T extends number>({
  values,
  value,
  label,
  onChange,
  testID,
}: {
  values: readonly T[];
  value: T;
  label: (v: T) => string;
  onChange: (v: T) => void;
  testID: string;
}) {
  return (
    <View style={styles.segments} accessibilityRole="radiogroup">
      {values.map((v) => (
        <Pressable
          key={v}
          accessibilityRole="radio"
          accessibilityState={{ checked: v === value }}
          onPress={() => onChange(v)}
          style={[styles.segment, v === value && styles.segmentOn]}
          testID={`${testID}-${v}`}
        >
          <Text variant="label" color={v === value ? colors.white : colors.inkSoft}>
            {label(v)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function SwitchRow({
  label,
  hint,
  value,
  onChange,
  testID,
  last = false,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID: string;
  last?: boolean;
}) {
  // The whole row flips the switch, not only the switch itself (UX audit L25).
  return (
    <Pressable
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [styles.switchRow, !last && styles.switchBorder, pressed && styles.pressed]}
      testID={testID}
    >
      <View style={styles.grow}>
        <Text variant="label">{label}</Text>
        <Text variant="caption">{hint}</Text>
      </View>
      {/* The row takes the tap (so a tap on the switch doesn't count twice); the switch shows it. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: colors.primary, false: colors.inputBorder }}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  failed: { gap: 10 },
  chipSkeleton: { width: 112, height: 44, borderRadius: radius.pill },
  more: { alignSelf: 'flex-start', marginTop: 8 },
  joinLink: { alignSelf: 'flex-start', marginLeft: -12 },
  section: { marginTop: 20, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  segments: { flexDirection: 'row', padding: 4, borderRadius: radius.card, backgroundColor: colors.sand },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12 },
  // Filled green with white text, so the choice is clear (not a white pill on sand, 1.16:1).
  segmentOn: { backgroundColor: colors.primary },
  switches: {
    marginTop: 20,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  switchBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
  capacity: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, marginBottom: 8 },
});
