/**
 * One phone, step 2 (the owner's ask of 8 Nov 2026): the teams (2 to 4, players optional), which
 * categories the cards or questions come from, the time per turn and how many turns. Remembered
 * for next time. Start shuffles the cards kept on the phone (the word games, offline), or loads a
 * quiz set from the server.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ONE_PHONE_PLAYER_NAME_MAX,
  ONE_PHONE_PLAYERS_MAX,
  ONE_PHONE_TEAM_NAME_MAX,
  ONE_PHONE_TEAMS,
  QUIZ_SECONDS,
  QUIZ_TURNS,
  setupProblem,
  shuffled,
  startGame,
  WORD_SECONDS,
  WORD_TURNS,
  type OnePhoneGame,
  type OnePhoneTeam,
} from '@sheyyousabi/game-rules';
import { routes, type CategoriesResponse } from '@sheyyousabi/shared-types';
import { api } from '../../api';
import { useSession } from '../../auth/session';
import { gameName, TeamDot } from './parts';
import {
  choicesFor,
  DEFAULT_TEAMS,
  loadOnePhone,
  quizQuestions,
  refreshCards,
  saveChoices,
  setGame,
  useOnePhone,
} from './store';
import { wakeSound } from './buzz';
import { randomUuid } from '../../platform/random';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { category, colors } from '../../ui/theme';

export function SetupScreen({ game }: { game: OnePhoneGame }) {
  const t = useT();
  const status = useSession((s) => s.status);
  const quiz = game === 'quiz';
  const loaded = useOnePhone((s) => s.loaded);
  const cards = useOnePhone((s) => s.cards);
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<CategoriesResponse>(routes.categories(), { auth: 'none' }),
  });

  const [teams, setTeams] = useState<OnePhoneTeam[]>(DEFAULT_TEAMS);
  const [picked, setPicked] = useState<string[]>([]);
  const [seconds, setSeconds] = useState<number>(quiz ? QUIZ_SECONDS[1] : WORD_SECONDS[1]);
  const [turns, setTurns] = useState<number>(quiz ? QUIZ_TURNS[1] : WORD_TURNS[1]);
  const [drafts, setDrafts] = useState<string[]>(['', '', '', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadOnePhone().then(() => {
      const saved = choicesFor(game);
      setTeams(saved.teams);
      setPicked(saved.categories);
      setSeconds(saved.seconds);
      setTurns(saved.turnsPerTeam);
      if (!quiz) void refreshCards();
    });
  }, [game, quiz]);

  if (status === 'signed_out') return <Redirect href="/welcome" />;

  // The word games offer the categories that have cards here; the quiz, every one that is on.
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(c.category_id, (counts.get(c.category_id) ?? 0) + 1);
  const offered = (categories.data?.categories ?? [])
    .map((c) => c.id)
    .filter((id) => quiz || (counts.get(id) ?? 0) > 0);
  const all = picked.length === 0;
  const chosen = all ? offered : picked.filter((id) => offered.includes(id));
  const toggle = (id: string) => {
    const next = all ? [id] : picked.includes(id) ? picked.filter((c) => c !== id) : [...picked, id];
    setPicked(next.length === offered.length ? [] : next);
  };

  const setTeam = (i: number, change: Partial<OnePhoneTeam>) =>
    setTeams(teams.map((team, j) => (j === i ? { ...team, ...change } : team)));
  const addPlayer = (i: number) => {
    const name = drafts[i]!.trim().slice(0, ONE_PHONE_PLAYER_NAME_MAX);
    if (!name || teams[i]!.players.length >= ONE_PHONE_PLAYERS_MAX) return;
    setTeam(i, { players: [...teams[i]!.players, name] });
    setDrafts(drafts.map((d, j) => (j === i ? '' : d)));
  };
  const addTeam = () =>
    setTeams([...teams, { name: `Team ${['Green', 'White', 'Orange', 'Blue'][teams.length]}`, players: [] }]);

  const start = async () => {
    wakeSound();
    setBusy(true);
    setError(null);
    const setup = { game, teams, turnsPerTeam: turns, seconds };
    saveChoices(game, { teams, categories: picked, seconds, turnsPerTeam: turns });
    try {
      if (quiz) {
        const questions = await quizQuestions(chosen);
        if (setupProblem(setup, questions.length)) {
          setError(t('onephone.needMore'));
          return;
        }
        const state = startGame(
          setup,
          questions.map((q) => q.qid),
        );
        setGame({
          id: randomUuid(),
          state,
          cards: {},
          questions: Object.fromEntries(questions.map((q) => [q.qid, q])),
          orders: Object.fromEntries(questions.map((q) => [q.qid, shuffled(q.options.map((_, i) => i))])),
          categories: chosen,
          startedAt: new Date().toISOString(),
        });
      } else {
        const deck = (await refreshCards()).filter((c) => chosen.includes(c.category_id));
        if (cards.length === 0 && deck.length === 0) {
          setError(t('onephone.needCards'));
          return;
        }
        if (setupProblem(setup, deck.length)) {
          setError(t('onephone.needMore'));
          return;
        }
        setGame({
          id: randomUuid(),
          state: startGame(
            setup,
            deck.map((c) => c.id),
          ),
          cards: Object.fromEntries(deck.map((c) => [c.id, c])),
          questions: {},
          orders: {},
          categories: chosen,
          startedAt: new Date().toISOString(),
        });
      }
      router.replace('/one-phone?screen=play');
    } catch {
      setError(t('onephone.loadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const secondsChoices = quiz ? QUIZ_SECONDS : WORD_SECONDS;
  const turnChoices = quiz ? QUIZ_TURNS : WORD_TURNS;

  return (
    <Screen
      back
      backTo="/one-phone"
      footer={
        <View style={styles.footer}>
          {error ? (
            <Text
              variant="body"
              color={colors.wrongInk}
              accessibilityLiveRegion="polite"
              testID="one-phone-error"
            >
              {error}
            </Text>
          ) : null}
          <Button
            label={t('onephone.start')}
            loading={busy}
            disabled={!loaded || chosen.length === 0}
            onPress={() => void start()}
            testID="one-phone-start"
          />
        </View>
      }
    >
      <Text variant="title" accessibilityRole="header">
        {t('onephone.setupTitle', { game: gameName(t, game) })}
      </Text>

      <Text variant="overline" style={styles.label}>
        {t('onephone.teams')}
      </Text>
      {teams.map((team, i) => (
        <View key={i} style={styles.team} testID={`one-phone-team-${i}`}>
          <View style={styles.teamHead}>
            <TeamDot index={i} size={16} />
            <TextInput
              value={team.name}
              onChangeText={(name) => setTeam(i, { name })}
              maxLength={ONE_PHONE_TEAM_NAME_MAX}
              accessibilityLabel={t('onephone.teamName', { n: i + 1 })}
              style={styles.teamName}
              testID={`one-phone-team-name-${i}`}
            />
            {teams.length > ONE_PHONE_TEAMS.min ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('onephone.removeTeam')}
                onPress={() => setTeams(teams.filter((_, j) => j !== i))}
                hitSlop={10}
                style={styles.remove}
              >
                <Icon name="cross" size={18} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {quiz ? null : (
            <>
              {team.players.length > 0 ? (
                <View style={styles.players}>
                  {team.players.map((p, j) => (
                    <Pressable
                      key={`${p}-${j}`}
                      accessibilityRole="button"
                      accessibilityLabel={t('onephone.removePlayer', { name: p })}
                      onPress={() => setTeam(i, { players: team.players.filter((_, k) => k !== j) })}
                      style={styles.player}
                    >
                      <Text variant="label">{p}</Text>
                      <Icon name="cross" size={14} color={colors.muted} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {team.players.length < ONE_PHONE_PLAYERS_MAX ? (
                <View style={styles.addRow}>
                  <TextInput
                    value={drafts[i]}
                    onChangeText={(v) => setDrafts(drafts.map((d, j) => (j === i ? v : d)))}
                    onSubmitEditing={() => addPlayer(i)}
                    placeholder={t('onephone.playerName')}
                    placeholderTextColor={colors.muted}
                    maxLength={ONE_PHONE_PLAYER_NAME_MAX}
                    accessibilityLabel={t('onephone.playerName')}
                    style={styles.playerInput}
                    returnKeyType="done"
                    testID={`one-phone-player-${i}`}
                  />
                  <Button
                    label={t('onephone.addPlayer')}
                    variant="outline"
                    size="medium"
                    disabled={!drafts[i]?.trim()}
                    onPress={() => addPlayer(i)}
                    testID={`one-phone-add-player-${i}`}
                  />
                </View>
              ) : null}
            </>
          )}
        </View>
      ))}
      {teams.length < ONE_PHONE_TEAMS.max ? (
        <Pressable
          accessibilityRole="button"
          onPress={addTeam}
          style={styles.addTeam}
          testID="one-phone-add-team"
        >
          <Text variant="label" color={colors.primaryInk}>
            {t('onephone.addTeam')}
          </Text>
        </Pressable>
      ) : null}

      <Text variant="overline" style={styles.label}>
        {quiz ? t('onephone.questionsFrom') : t('onephone.cardsFrom')}
      </Text>
      <View style={styles.chips}>
        <Chip
          on={all}
          label={t('onephone.allCategories')}
          onPress={() => setPicked([])}
          testID="one-phone-cat-all"
        />
        {offered.map((id) => {
          const look = category(id);
          return (
            <Chip
              key={id}
              on={!all && picked.includes(id)}
              label={`${look.emoji} ${look.name}`}
              onPress={() => toggle(id)}
              testID={`one-phone-cat-${id}`}
            />
          );
        })}
      </View>

      <Text variant="overline" style={styles.label}>
        {quiz ? t('onephone.timePerQuestion') : t('onephone.timePerTurn')}
      </Text>
      <Segments
        values={secondsChoices}
        value={seconds}
        label={(n) => t('onephone.seconds', { n })}
        onChange={setSeconds}
        testID="one-phone-seconds"
      />
      <Text variant="overline" style={styles.label}>
        {quiz ? t('onephone.questionsPerTeam') : t('onephone.turnsPerTeam')}
      </Text>
      <Segments
        values={turnChoices}
        value={turns}
        label={String}
        onChange={setTurns}
        testID="one-phone-turns"
      />
      {quiz ? null : (
        <Text variant="caption" style={styles.hint}>
          {t('onephone.namesHint')}
        </Text>
      )}
    </Screen>
  );
}

function Chip({
  on,
  label,
  onPress,
  testID,
}: {
  on: boolean;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={on}
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      testID={testID}
    >
      <Text variant="label" color={on ? colors.primaryInk : colors.ink}>
        {label}
      </Text>
    </Pressable>
  );
}

function Segments({
  values,
  value,
  label,
  onChange,
  testID,
}: {
  values: readonly number[];
  value: number;
  label: (n: number) => string;
  onChange: (n: number) => void;
  testID: string;
}) {
  return (
    <View style={styles.seg} accessibilityRole="radiogroup" testID={testID}>
      {values.map((n) => {
        const on = n === value;
        return (
          <Pressable
            key={n}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(n)}
            style={[styles.segItem, on && styles.segOn]}
            testID={`${testID}-${n}`}
          >
            <Text variant="label" color={on ? colors.white : colors.ink}>
              {label(n)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: 10 },
  label: { marginTop: 18, marginBottom: 8 },
  team: {
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    gap: 10,
    marginBottom: 10,
  },
  teamHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  teamName: {
    flex: 1,
    minHeight: 44,
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
    paddingHorizontal: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.border,
  },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  players: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.sand,
    borderRadius: 10,
    paddingHorizontal: 10,
    minHeight: 36,
  },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  playerInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.ink,
  },
  addTeam: { minHeight: 44, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 22,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  seg: {
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: colors.borderStrong,
    borderRadius: 14,
    overflow: 'hidden',
  },
  segItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.primary },
  hint: { marginTop: 14 },
});
