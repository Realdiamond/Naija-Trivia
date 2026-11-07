/**
 * The shop (mockup 25, build plan step 2.4d): a short ad for 25 coins, and the coin packs from
 * Google Play through RevenueCat. The store shows the price the player pays; the coins arrive
 * when RevenueCat tells our server, so the wallet is looked at again for a few seconds after.
 * The starter pack, gems and the Sabi Pass come with v1.1; on the web, buying comes with Paystack.
 * Opening the shop and tapping buy tell the staff (step 2.9b). Staff can close the shop for a
 * while (a kill switch, step 2.7c).
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { routes, type CoinPackView, type ShopResponse } from '@sheyyousabi/shared-types';
import { trackEvent } from '../analytics';
import { api, errorMessage } from '../api';
import { useSession } from '../auth/session';
import { PLATFORM } from '../config';
import { useWallet, walletKeys } from '../features/economy/api';
import { BackOutSheet } from '../features/economy/BackOutSheet';
import { WatchAdCard } from '../features/economy/WatchAdCard';
import { useFlag } from '../features/liveops/config';
import { useT } from '../i18n';
import { buy, startStore, storeAvailable, storePrices } from '../purchases';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { colors, fonts, radius } from '../ui/theme';

/** The payment journey for staff alerts; never in the way of buying. */
const tellStaff = (kind: 'opened' | 'started', sku?: string) =>
  void api.post(routes.shopEvents(), { kind, ...(sku ? { sku } : {}) }).catch(() => undefined);

export default function Shop() {
  const t = useT();
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.user?.id);
  const signedIn = status === 'guest' || status === 'account';
  const wallet = useWallet(signedIn);
  const shopOn = useFlag('shop.enabled');
  const shop = useQuery({
    queryKey: ['shop'],
    queryFn: () => api.get<ShopResponse>(routes.shop()),
    enabled: signedIn,
  });
  const queryClient = useQueryClient();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [buying, setBuying] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // A purchase they backed out of (or that failed): ask why, once.
  const [backedOut, setBackedOut] = useState<{ sku: string; failed: boolean } | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    trackEvent('store_viewed', {});
    tellStaff('opened');
  }, [signedIn]);

  const skus = shop.data?.packs.map((p) => p.sku).join(',');
  useEffect(() => {
    if (!userId || !skus || !storeAvailable) return;
    let live = true;
    void startStore(userId)
      .then(() => storePrices(skus.split(',')))
      .then((found) => {
        if (live) setPrices(found);
      });
    return () => {
      live = false;
    };
  }, [userId, skus]);

  if (status === 'signed_out') return <Redirect href="/welcome" />;

  const purchase = async (pack: CoinPackView) => {
    setBuying(pack.sku);
    setNote(null);
    trackEvent('purchase_started', { sku: pack.sku, price_ngn: pack.price_ngn });
    tellStaff('started', pack.sku);
    const outcome = await buy(pack.sku);
    setBuying(null);
    if (outcome === 'bought') {
      setNote(t('shop.onTheWay'));
      for (const ms of [1500, 4000, 9000]) {
        setTimeout(() => void queryClient.invalidateQueries({ queryKey: walletKeys.all }), ms);
      }
    } else if (outcome === 'failed' || outcome === 'unavailable') {
      trackEvent('purchase_failed', { sku: pack.sku, error: outcome });
      setNote(t('shop.failed'));
      setBackedOut({ sku: pack.sku, failed: true });
    } else if (outcome === 'cancelled') {
      setBackedOut({ sku: pack.sku, failed: false });
    }
  };

  const canBuy = storeAvailable && Object.keys(prices).length > 0;
  // The pack with the most extra coins for the money, marked so people needn't work it out.
  const best = shop.data?.packs.reduce<CoinPackView | null>(
    (top, p) => (p.bonus_pct > 0 && (!top || p.bonus_pct > top.bonus_pct) ? p : top),
    null,
  )?.sku;

  return (
    <Screen back backTo="/coins" contentStyle={styles.content}>
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header" style={styles.grow}>
          {t('shop.title')}
        </Text>
        {/* Not "0 coins" while it loads: an outline, then the real number (or a dash). */}
        {wallet.isPending ? (
          <Skeleton style={styles.balanceSkeleton} label={t('common.loading')} />
        ) : (
          <View style={styles.balance}>
            <Icon name="coin" size={18} color={colors.accentInk} />
            <Text variant="label" testID="shop-balance">
              {wallet.data ? t('shop.balance', { coins: wallet.data.coins.toLocaleString('en-NG') }) : '—'}
            </Text>
          </View>
        )}
      </View>

      <Text variant="heading" style={styles.section}>
        {t('shop.coins')}
      </Text>
      {!shopOn ? (
        <Text variant="body" align="center" testID="shop-closed">
          {t('shop.closed')}
        </Text>
      ) : null}
      {shopOn && shop.isError ? (
        <View style={styles.failed} testID="shop-load-failed">
          <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite">
            {t('shop.loadFailed')} {errorMessage(shop.error, t('error.network'))}
          </Text>
          <Button
            label={t('error.retry')}
            loading={shop.isFetching}
            onPress={() => void shop.refetch()}
            testID="shop-retry"
          />
        </View>
      ) : null}
      <View style={styles.grid}>
        {shopOn && shop.isPending
          ? [0, 1, 2, 3].map((i) => (
              <Skeleton key={i} style={styles.packSkeleton} label={i === 0 ? t('shop.loading') : undefined} />
            ))
          : null}
        {shop.data?.packs.map((pack) => (
          <Pressable
            key={pack.sku}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canBuy, busy: buying === pack.sku }}
            disabled={!canBuy || buying !== null}
            onPress={() => void purchase(pack)}
            style={({ pressed }) => [
              styles.pack,
              pack.sku === best && styles.packBest,
              !canBuy && styles.unavailable,
              pressed && styles.pressed,
              buying === pack.sku && styles.busy,
            ]}
            testID={`pack-${pack.sku}`}
          >
            {pack.sku === best ? (
              <Text variant="label" color={colors.primaryInk} testID="best-value">
                {t('shop.bestValue')}
              </Text>
            ) : null}
            <View style={styles.amountRow}>
              <Icon name="coin" size={22} color={colors.accentInk} />
              <Text style={styles.amount}>{pack.coins.toLocaleString('en-NG')}</Text>
            </View>
            <Text variant="label" color={colors.correctInk} style={styles.extra}>
              {pack.bonus_pct > 0 ? t('shop.extra', { pct: pack.bonus_pct }) : ' '}
            </Text>
            <Text variant="heading">{prices[pack.sku] ?? `₦${pack.price_ngn.toLocaleString('en-NG')}`}</Text>
            {/* Can't be bought yet (the web, or before the store answers): it says so on the pack. */}
            {!canBuy ? <Text variant="caption">{t('shop.packSoon')}</Text> : null}
          </Pressable>
        ))}
      </View>
      {note ? (
        <Text variant="body" accessibilityLiveRegion="polite" testID="shop-note">
          {note}
        </Text>
      ) : shopOn && !canBuy && shop.data ? (
        <Text variant="bodySoft" testID="shop-soon">
          {PLATFORM === 'web' ? t('shop.soonWeb') : t('shop.soonApp')}
        </Text>
      ) : null}
      {/* Below the packs, so it never pushes them down as it loads. */}
      <WatchAdCard placement="shop" />
      <Text variant="caption">{t('shop.noCash')}</Text>
      <Button
        label={t('shop.help')}
        variant="link"
        size="medium"
        onPress={() => router.push('/help')}
        testID="shop-help"
      />
      <BackOutSheet
        sku={backedOut?.sku ?? null}
        failed={backedOut?.failed ?? false}
        onClose={() => setBackedOut(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 14, paddingBottom: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.accentTint,
  },
  section: { marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  pack: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 4,
    padding: 16,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  balanceSkeleton: { width: 96, height: 36, borderRadius: radius.pill },
  packBest: { borderColor: colors.primary },
  unavailable: { opacity: 0.6 },
  packSkeleton: { flexBasis: '45%', flexGrow: 1, height: 118, borderRadius: radius.card },
  failed: { gap: 12 },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amount: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colors.ink },
  extra: { minHeight: 20 },
  pressed: { opacity: 0.85 },
  busy: { opacity: 0.6 },
});
