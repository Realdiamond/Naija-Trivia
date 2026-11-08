/** The side navigation on computers (mockup 30, TRD FR-WEB-4); phones get the tab bar (step 2.11). */
import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useT, type MessageKey } from '../../i18n';
import { Icon, type IconName } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';

/**
 * Five items, the phone's tabs plus the Daily. The rest is one level down: practice, party and
 * leaderboards on Play; friends, coins, settings and help in Profile; notifications on Home.
 */
const ITEMS: Array<{ path: string; label: MessageKey; icon: IconName; also?: string[] }> = [
  { path: '/home', label: 'nav.home', icon: 'home', also: ['/notifications'] },
  { path: '/daily/play', label: 'nav.daily', icon: 'calendar', also: ['/daily'] },
  {
    path: '/play',
    label: 'tab.play',
    icon: 'play',
    also: ['/challenge', '/duel', '/practice', '/party', '/one-phone', '/leaderboards'],
  },
  { path: '/shop', label: 'nav.shop', icon: 'bag', also: ['/coins'] },
  { path: '/profile', label: 'nav.profile', icon: 'user', also: ['/friends', '/settings', '/help'] },
];

/** Which item a page belongs to: its own page, or a page under it (a duel under Play). */
function isActive(item: (typeof ITEMS)[number], pathname: string): boolean {
  return (
    pathname === item.path || (item.also ?? []).some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

export function SideNav() {
  const t = useT();
  const pathname = usePathname();
  return (
    <View style={styles.nav} accessibilityRole="menu">
      {/* The name at the top left goes home, as people expect. */}
      <Pressable accessibilityRole="link" onPress={() => router.navigate('/home')} testID="nav-brand">
        <Text style={styles.brand}>Shey You Sabi?</Text>
      </Pressable>
      {ITEMS.map((item) => {
        const active = isActive(item, pathname);
        return (
          <Pressable
            key={item.path}
            accessibilityRole="menuitem"
            accessibilityState={{ selected: active }}
            onPress={() => router.navigate(item.path)}
            style={({ pressed }) => [styles.item, active && styles.active, pressed && styles.pressed]}
            testID={`nav-${item.path.slice(1).replace('/', '-')}`}
          >
            <Icon name={item.icon} color={active ? colors.primaryInk : colors.ink} />
            <Text variant="label" color={active ? colors.primaryInk : colors.ink} style={styles.label}>
              {t(item.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pages that stand alone: the first run, signing in and the duel link landing. */
export function showsSideNav(pathname: string): boolean {
  return (
    !['/', '/welcome', '/taste', '/taste-result', '/sign-in', '/profile-setup'].includes(pathname) &&
    !pathname.startsWith('/d/')
  );
}

const styles = StyleSheet.create({
  nav: {
    width: 260,
    paddingHorizontal: 16,
    paddingTop: 28,
    gap: 6,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    backgroundColor: colors.bg,
  },
  brand: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    color: colors.primaryInk,
    marginBottom: 20,
    marginLeft: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.card,
  },
  active: { backgroundColor: colors.primaryTint },
  pressed: { opacity: 0.8 },
  label: { fontSize: 17 },
});
