/**
 * "Shey You Sabi? is on Google Play" on Home in Android browsers (the owner's ask of 8 Nov 2026),
 * from the first visit, in place of "Put it on your home screen". "Not now" waits a week.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT } from '../../i18n';
import { storage } from '../../platform/storage';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { androidWeb, openPlayStore } from './getApp';
import { PlayMark } from './PlayMark';

const DISMISSED_KEY = 'getApp.dismissedAt';
const ASK_AGAIN_MS = 7 * 24 * 3_600_000;

export function PlayCard() {
  const t = useT();
  const [due, setDue] = useState(false);

  useEffect(() => {
    if (!androidWeb) return;
    let live = true;
    void storage.getItem(DISMISSED_KEY).then((at) => {
      if (live && Date.now() - Number(at ?? 0) >= ASK_AGAIN_MS) setDue(true);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!due) return null;

  const notNow = () => {
    void storage.setItem(DISMISSED_KEY, String(Date.now()));
    setDue(false);
  };

  return (
    <View style={styles.card} testID="play-card">
      <View style={styles.head}>
        <PlayMark size={22} />
        <Text style={styles.title} color={colors.white}>
          {t('getApp.title')}
        </Text>
      </View>
      <Text variant="body" color={colors.borderStrong}>
        {t('getApp.body')}
      </Text>
      <View style={styles.row}>
        <Button
          label={t('getApp.button')}
          variant="light"
          size="medium"
          onPress={() => openPlayStore('home')}
          style={styles.grow}
          testID="play-card-get"
        />
        <Button
          label={t('install.later')}
          variant="link-light"
          size="medium"
          onPress={notNow}
          testID="play-card-later"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Space from the Daily card above it, like the install card (the owner, 7 Nov 2026).
  card: {
    gap: 10,
    padding: 16,
    marginTop: 16,
    borderRadius: radius.card,
    backgroundColor: colors.ink,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontFamily: fonts.display, fontSize: 22, lineHeight: 27 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
});
