/**
 * The tab bar on phones (UX §1, build plan step 2.11): Home, Play, Shop and Profile. Computers
 * get the side navigation instead. Leagues join it in v1.1. A dot on Profile says a friend
 * request is waiting (the owner's ask of 8 Nov 2026).
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import { useT, type MessageKey } from '../../i18n';
import { useIncomingRequests } from '../friends/api';
import { Icon, type IconName } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { colors, fonts } from '../../ui/theme';

const TABS: Array<{ path: string; label: MessageKey; icon: IconName }> = [
  { path: '/home', label: 'nav.home', icon: 'home' },
  { path: '/play', label: 'tab.play', icon: 'play' },
  { path: '/shop', label: 'nav.shop', icon: 'bag' },
  { path: '/profile', label: 'nav.profile', icon: 'user' },
];

/** The tab bar shows on the tabs' own screens only; everything else is a page on top. */
export function showsTabBar(pathname: string): boolean {
  return TABS.some((tab) => tab.path === pathname);
}

export function TabBar() {
  const t = useT();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const requests = useIncomingRequests().length;
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const active = pathname === tab.path;
        const dot = tab.path === '/profile' && requests > 0;
        const label = dot
          ? `${t(tab.label)}, ${t('nav.requestsWaiting', { count: requests })}`
          : t(tab.label);
        return (
          <Pressable
            key={tab.path}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={label}
            onPress={() => (active ? undefined : router.replace(tab.path))}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            testID={`tab-${tab.path.slice(1)}`}
          >
            {/* The current tab gets a pill behind its icon and a bolder label, not just a colour. */}
            <View style={[styles.pill, active && styles.pillActive]}>
              <Icon name={tab.icon} size={24} color={active ? colors.primaryInk : colors.inkSoft} />
              {dot ? <View style={styles.dot} testID="tab-profile-dot" /> : null}
            </View>
            <Text
              variant="caption"
              color={active ? colors.primaryInk : colors.inkSoft}
              style={active ? styles.labelActive : undefined}
            >
              {t(tab.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4 },
  pill: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  pillActive: { backgroundColor: colors.primaryTint },
  labelActive: { fontFamily: fonts.heavy },
  dot: {
    position: 'absolute',
    top: 2,
    right: 13,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  pressed: { opacity: 0.7 },
});
