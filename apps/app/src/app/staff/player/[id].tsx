/**
 * One player in the Staff tab: who they are, how they play, and their recent activity in plain
 * words (the console's User 360, doc 18 §7.2, cut to what fits a phone). Masked details stay
 * masked; revealing them is for the console, with a reason.
 */
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  describeEvent,
  routes,
  STATE_NAMES,
  type AdminDevicesResponse,
  type AdminTimelineResponse,
  type AdminUserSummary,
  type HomeState,
} from '@sheyyousabi/shared-types';
import { errorMessage } from '../../../api';
import { StaffGate } from '../../../features/staff/StaffGate';
import { staffGet } from '../../../features/staff/session';
import { Screen } from '../../../ui/Screen';
import { Text } from '../../../ui/Text';
import { colors, radius } from '../../../ui/theme';

const watTime = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Lagos',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso))
    : '—';

/** A country's name where the phone knows it (not every Android's Intl does), else its code. */
function countryName(code: string): string {
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    return names.of(code) ?? code;
  } catch {
    return code === 'NG' ? 'Nigeria' : code;
  }
}

/** "Nigeria · Lagos", "United Kingdom", or a dash when the address says nothing. */
function place(country: string | null, state: string | null): string {
  if (!country) return 'Unknown place';
  const stateName = state ? (STATE_NAMES[state as HomeState] ?? state) : null;
  return stateName ? `${countryName(country)} · ${stateName}` : countryName(country);
}

export default function StaffPlayer() {
  return (
    <StaffGate>
      <Player />
    </StaffGate>
  );
}

function Player() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const summary = useQuery({
    queryKey: ['staff', 'player', id],
    queryFn: () => staffGet<AdminUserSummary>(routes.admin.user(id)),
  });
  const timeline = useQuery({
    queryKey: ['staff', 'timeline', id],
    queryFn: () => staffGet<AdminTimelineResponse>(`${routes.admin.timeline(id)}?limit=60`),
  });
  const devices = useQuery({
    queryKey: ['staff', 'devices', id],
    queryFn: () => staffGet<AdminDevicesResponse>(routes.admin.userDevices(id)),
  });
  const p = summary.data;

  return (
    <Screen contentStyle={styles.body} back backTo="/staff/players">
      {summary.error ? (
        <Text variant="body" color={colors.wrongInk}>
          {errorMessage(summary.error, 'Could not load this player.')}
        </Text>
      ) : null}
      {p ? (
        <>
          <Text variant="title" testID="staff-player-name">
            {p.username ?? (p.status === 'guest' ? 'Guest' : 'No username')}
          </Text>
          <Text variant="caption" selectable>
            {p.id}
          </Text>
          <View style={styles.facts}>
            <Fact label="Status" value={p.status} />
            <Fact label="Level" value={`${p.level} · ${p.tier.name}`} />
            <Fact
              label="Duels"
              value={`${p.duels.won} won · ${p.duels.lost} lost · ${p.duels.active} going`}
            />
            <Fact label="Friends" value={String(p.friends)} />
            <Fact label="Plays on" value={p.last_platform ?? '—'} />
            <Fact label="Last seen" value={watTime(p.last_seen_at)} />
            <Fact label="Joined" value={watTime(p.created_at)} />
            <Fact
              label="Signs in with"
              value={p.sign_in_methods.map((m) => m.provider.replace('_', ' ')).join(', ') || '—'}
            />
          </View>
        </>
      ) : null}

      <Text variant="heading" style={styles.section}>
        Where they connect from
      </Text>
      {devices.error ? (
        <Text variant="body" color={colors.wrongInk}>
          {errorMessage(devices.error, 'Could not load where they connect from.')}
        </Text>
      ) : null}
      {devices.data?.connections.length === 0 ? (
        <Text variant="bodySoft">
          No address yet: one is noted each time they sign in or the app renews its session.
        </Text>
      ) : null}
      {devices.data?.connections.slice(0, 5).map((c) => (
        <View key={c.ip} style={styles.connection} testID={`staff-connection-${c.ip}`}>
          <View style={styles.grow}>
            <Text variant="label">{place(c.country, c.state)}</Text>
            <Text variant="caption" selectable>
              {c.ip}
            </Text>
          </View>
          <View style={styles.right}>
            <Text variant="caption">{watTime(c.last_seen_at)}</Text>
            {c.others > 0 ? (
              <Text variant="caption">{`${c.others} other${c.others === 1 ? '' : 's'} here`}</Text>
            ) : null}
          </View>
        </View>
      ))}
      {devices.data?.connections.length ? (
        <Text variant="caption">
          Places are rough: Nigerian phone networks often show Lagos or Abuja wherever the player is. IP
          geolocation by DB-IP.
        </Text>
      ) : null}

      <Text variant="heading" style={styles.section}>
        Recent activity
      </Text>
      {timeline.data?.events.length === 0 ? <Text variant="bodySoft">Nothing yet.</Text> : null}
      {timeline.data?.events.map((e) => (
        <View key={e.event_id} style={styles.event}>
          <Text variant="caption" style={styles.time}>
            {watTime(e.ts)}
          </Text>
          <Text variant="body" style={styles.grow}>
            {describeEvent(e)}
          </Text>
        </View>
      ))}
    </Screen>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text variant="caption">{label}</Text>
      <Text variant="label">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Room between everything on the screen: the Screen itself puts none.
  body: { gap: 12 },
  facts: {
    gap: 10,
    padding: 16,
    marginTop: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  section: { marginTop: 20, marginBottom: 4 },
  event: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  time: { width: 92 },
  connection: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  right: { alignItems: 'flex-end', gap: 2 },
  grow: { flex: 1 },
});
