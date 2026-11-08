/**
 * Party (the owner's ask of 8 Nov 2026): two ways to play with the people around you. One phone,
 * new: only this phone needs the game, passed round the room. The Party room: everyone joins with
 * a code on their own phone. A paused Party room (LiveOps) leaves One phone working.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSession } from '../../auth/session';
import { useFlag } from '../../features/liveops/config';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colors } from '../../ui/theme';

export default function Party() {
  const t = useT();
  const status = useSession((s) => s.status);
  const roomsOn = useFlag('party.enabled');
  if (status === 'signed_out') return <Redirect href="/welcome" />;

  return (
    <Screen back backTo="/home">
      <Text variant="display" accessibilityRole="header">
        {t('party.chooseTitle')}
      </Text>
      <Text variant="bodySoft" style={styles.lead}>
        {t('party.chooseBody')}
      </Text>

      <View style={[styles.card, styles.dark]} testID="party-one-phone">
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: colors.accent }]}>
            <Icon name="phone" color={colors.ink} />
          </View>
          <View style={styles.grow}>
            <View style={styles.titleRow}>
              <Text variant="heading" color={colors.white}>
                {t('party.onePhoneTitle')}
              </Text>
              <View style={styles.tag}>
                <Text variant="label" style={styles.tagText}>
                  {t('party.new')}
                </Text>
              </View>
            </View>
            <Text variant="caption" color={colors.borderStrong}>
              {t('party.onePhoneMeta')}
            </Text>
          </View>
        </View>
        <Text variant="body" color={colors.primaryTint}>
          {t('party.onePhoneBody')}
        </Text>
        <Button
          label={t('party.onePhonePlay')}
          variant="accent"
          onPress={() => router.push('/one-phone')}
          testID="party-one-phone-play"
        />
      </View>

      <View style={styles.card} testID="party-room">
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: colors.primaryTint }]}>
            <Icon name="users" color={colors.primaryInk} />
          </View>
          <View style={styles.grow}>
            <Text variant="heading">{t('party.roomTitle')}</Text>
            <Text variant="caption">{t('party.roomMeta')}</Text>
          </View>
        </View>
        <Text variant="bodySoft">{roomsOn ? t('party.roomBody') : t('party.roomPaused')}</Text>
        <Button
          label={t('party.roomCreate')}
          variant="outline"
          disabled={!roomsOn}
          onPress={() => router.push('/party/new')}
          testID="party-room-create"
        />
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push('/party/join')}
          style={styles.link}
          testID="party-room-join"
        >
          <Text variant="label" color={colors.primaryInk} style={styles.underline}>
            {t('party.haveCode')}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 4, marginBottom: 16 },
  card: {
    gap: 14,
    padding: 18,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 16,
  },
  dark: { backgroundColor: colors.night, borderColor: colors.night },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  icon: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  tag: { backgroundColor: colors.accent, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: 11.5, lineHeight: 16, color: colors.ink },
  link: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  underline: { textDecorationLine: 'underline' },
});
