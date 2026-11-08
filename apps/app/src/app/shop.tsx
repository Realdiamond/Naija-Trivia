/**
 * The shop (mockup 25, build plan step 2.4d): a short ad for 25 coins, and the coin packs. In
 * the Android app they come from Google Play through RevenueCat: the store shows the price the
 * player pays, and the coins arrive when RevenueCat tells our server, so the wallet is looked at
 * again for a few seconds after. On the website and the iPhone web app they come through Paystack
 * (the owner's ask of 7 Nov 2026): for an account (not a guest), Paystack's checkout opens as a
 * pop-up over the shop (its own page when the pop-up can't load), and afterwards the server asks
 * Paystack whether it was paid before any coins are added.
 * The starter pack, gems and the Sabi Pass come with v1.1. Opening the shop and tapping buy tell
 * the staff (step 2.9b). Staff can close the shop for a while (a kill switch, step 2.7c).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  routes,
  type CoinPackView,
  type PaystackCheckoutRequest,
  type PaystackCheckoutResponse,
  type PaystackLatestResponse,
  type PaystackVerifyResponse,
  type ShopResponse,
  type WebHandoffResponse,
} from '@sheyyousabi/shared-types';
import * as WebBrowser from 'expo-web-browser';
import { trackEvent } from '../analytics';
import { api, ApiError, errorMessage } from '../api';
import { useSession } from '../auth/session';
import { PLATFORM } from '../config';
import { useWallet, walletKeys } from '../features/economy/api';
import { BackOutSheet } from '../features/economy/BackOutSheet';
import { WatchAdCard } from '../features/economy/WatchAdCard';
import { payInPopup } from '../features/economy/paystackPopup';
import { WebCheckoutSheet, type WebCheckoutAsk } from '../features/economy/WebCheckoutSheet';
import { useFlag } from '../features/liveops/config';
import { useT } from '../i18n';
import { buy, startStore, storeAvailable, storePrices } from '../purchases';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { colors, fonts, radius } from '../ui/theme';
import { buyInLagosLife, embedded } from '../features/vatar/embed';

/** The payment journey for staff alerts; never in the way of buying. */
const tellStaff = (kind: 'opened' | 'started', sku?: string) =>
  void api.post(routes.shopEvents(), { kind, ...(sku ? { sku } : {}) }).catch(() => undefined);

/** Our Paystack references, as the server makes them. */
const REFERENCE = /^sys_[0-9a-f]{24}$/;
/** After Paystack's page: ask again for a bank transfer still on its way. */
const RECHECK_MS = [3000, 6000, 12000, 20000];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
  const [backedOut, setBackedOut] = useState<{ sku: string; failed: boolean; signIn?: boolean } | null>(null);
  // The pack a "sign in first" or "an email for the receipt" question is about.
  const askedFor = useRef<string | null>(null);
  // The website: sign in first, or an email for Paystack's receipt.
  const [ask, setAsk] = useState<WebCheckoutAsk>(null);
  const [askError, setAskError] = useState<string | null>(null);
  // Inside Lagos Life only their pay sheet may be used (8 Nov 2026): never Paystack there.
  const paystackOn = PLATFORM === 'web' && !embedded && shop.data?.paystack === true;
  // The Android app pays on the website (the owner's ask of 7 Nov 2026), unless Google Play's
  // own products are set up, or staff switch it off in LiveOps (shop.web_checkout).
  const webCheckoutOn = useFlag('shop.web_checkout');
  const webCheckout =
    PLATFORM === 'android' &&
    webCheckoutOn &&
    shop.data?.paystack === true &&
    Object.keys(prices).length === 0;

  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  /**
   * After Paystack's pop-up or page: did it pay? The server asks Paystack itself, a few times for
   * a bank transfer still on its way. `closed`: they shut Paystack, so a no needs no apology.
   */
  const checkPayment = useCallback(
    async (reference: string, closed: boolean) => {
      setNote(t('shop.checking'));
      for (let i = 0; i <= RECHECK_MS.length && live.current; i++) {
        try {
          const res = await api.get<PaystackVerifyResponse>(routes.paystackVerify(reference));
          if (!live.current) return;
          if (res.outcome === 'paid') {
            setNote(t('shop.paid', { coins: res.coins.toLocaleString('en-NG') }));
            void queryClient.invalidateQueries({ queryKey: walletKeys.all });
            return;
          }
          // Shut Paystack before it was paid (still "ongoing" there too): ask why at once. A late
          // transfer still adds the coins from Paystack's webhook.
          if (res.outcome === 'failed' || (closed && i === 0)) {
            setNote(closed ? null : t('shop.failed'));
            if (res.sku) setBackedOut({ sku: res.sku, failed: !closed });
            if (!closed) trackEvent('purchase_failed', { sku: res.sku ?? '', error: 'failed' });
            return;
          }
        } catch (e) {
          // Not theirs, or not ours: nothing to say. A blip: ask again below.
          if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) {
            if (live.current) setNote(null);
            return;
          }
        }
        if (i < RECHECK_MS.length) await wait(RECHECK_MS[i]!);
      }
      if (live.current) setNote(t('shop.stillChecking'));
    },
    [queryClient, t],
  );

  // Back from Paystack's page (/shop?reference=…), when the pop-up couldn't load. Or opened from
  // the Android shop (/shop?handoff=…&sku=…): signed in as the app's account, then that pack.
  const {
    reference,
    cancelled,
    handoff,
    sku: wantedSku,
  } = useLocalSearchParams<{
    reference?: string;
    cancelled?: string;
    handoff?: string;
    sku?: string;
  }>();
  const handedOff = useRef(false);
  const packToBuy = useRef<string | null>(null);
  useEffect(() => {
    // After the browser's own session check, so it can't sign out the account handed over.
    if (PLATFORM !== 'web' || !handoff || handedOff.current || status === 'loading') return;
    handedOff.current = true;
    window.history.replaceState(null, '', '/shop');
    void (async () => {
      try {
        const session = await api.redeemHandoff(handoff);
        if (!live.current) return;
        // Whose coins these will be, in case this browser had someone else signed in.
        setNote(t('shop.buyingFor', { name: session.user.username ?? t('shop.yourAccount') }));
        packToBuy.current = wantedSku ?? null;
      } catch {
        // Expired or used: sign in by hand, then back to the shop.
        router.replace('/sign-in?then=shop');
      }
    })();
  }, [handoff, wantedSku, status, t]);
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (PLATFORM !== 'web' || status !== 'account' || !reference || !REFERENCE.test(reference)) return;
    if (checked.current === reference) return;
    checked.current = reference;
    // A reload shouldn't ask again.
    window.history.replaceState(null, '', '/shop');
    void checkPayment(reference, cancelled === '1');
  }, [reference, cancelled, status, checkPayment]);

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

  // Opened from the Android shop: signing in from the link, not off to Welcome.
  if (status === 'signed_out' && !handoff) return <Redirect href="/welcome" />;

  /** The website: Paystack's pop-up over the shop, or a question first (sign in, or an email). */
  const payOnWeb = async (sku: string, email?: string) => {
    setBuying(sku);
    setAskError(null);
    const body: PaystackCheckoutRequest = { sku, ...(email ? { email } : {}) };
    try {
      const res = await api.post<PaystackCheckoutResponse>(routes.paystackCheckout(), body);
      setAsk(null);
      const outcome = await payInPopup(res.access_code);
      if (outcome === 'unavailable') {
        // No pop-up (blocked or offline): Paystack's own page, which comes back to the shop.
        window.location.assign(res.authorization_url);
        return;
      }
      setBuying(null);
      await checkPayment(res.reference, outcome === 'closed');
    } catch (e) {
      setBuying(null);
      if (e instanceof ApiError && e.status === 403) {
        askedFor.current = sku;
        setAsk({ kind: 'sign-in' });
      } else if (e instanceof ApiError && e.status === 400 && !email) {
        askedFor.current = sku;
        setAsk({ kind: 'email', sku });
      } else if (email) {
        setAskError(errorMessage(e, t('error.network')));
      } else {
        trackEvent('purchase_failed', { sku, error: 'checkout' });
        setNote(`${t('shop.failed')} ${errorMessage(e, t('error.network'))}`);
      }
    }
  };

  /**
   * Android: the website's shop in a browser tab over the app, signed in as this account. Back in
   * the app, the server says whether it was paid; if not, and they didn't already say why on the
   * website, "What stopped you?" (the owner's ask of 8 Nov 2026).
   */
  const payOnWebsite = async (pack: CoinPackView) => {
    setBuying(pack.sku);
    try {
      const { url } = await api.post<WebHandoffResponse>(routes.authHandoff());
      const since = new Date().toISOString();
      await WebBrowser.openBrowserAsync(`${url}&sku=${encodeURIComponent(pack.sku)}`);
      // Back in the app: the coins come once Paystack tells the server it's paid.
      setNote(t('shop.backFromWebsite'));
      for (const ms of [0, 2000, 6000, 15000]) {
        setTimeout(() => void queryClient.invalidateQueries({ queryKey: walletKeys.all }), ms);
      }
      const back = await api.get<PaystackLatestResponse>(routes.paystackLatest(since)).catch(() => null);
      if (!live.current || !back) return;
      if (back.outcome === 'paid') {
        setNote(t('shop.paid', { coins: back.coins.toLocaleString('en-NG') }));
      } else if (back.outcome !== 'pending' && !back.asked) {
        setNote(null);
        setBackedOut({ sku: back.sku ?? pack.sku, failed: false });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        askedFor.current = pack.sku;
        setAsk({ kind: 'sign-in' });
      } else setNote(`${t('shop.failed')} ${errorMessage(e, t('error.network'))}`);
    } finally {
      setBuying(null);
    }
  };

  const purchase = async (pack: CoinPackView) => {
    setNote(null);
    if (embedded) {
      // Lagos Life's own pay sheet; our server checks the purchase with Vatar before coins move.
      setBuying(pack.sku);
      tellStaff('started', pack.sku);
      const outcome = await buyInLagosLife(pack.sku);
      setBuying(null);
      if (outcome === 'granted' || outcome === 'already') {
        setNote(t('shop.lagosLifeGot', { coins: pack.coins.toLocaleString('en-NG') }));
        void queryClient.invalidateQueries({ queryKey: walletKeys.all });
      } else if (outcome === 'pending') {
        setNote(t('shop.onTheWay'));
        for (const ms of [3000, 10000]) {
          setTimeout(() => void queryClient.invalidateQueries({ queryKey: walletKeys.all }), ms);
        }
      } else if (outcome === 'cancelled') {
        setBackedOut({ sku: pack.sku, failed: false });
      } else {
        setNote(t('shop.failed'));
        setBackedOut({ sku: pack.sku, failed: true });
      }
      return;
    }
    if (webCheckout) {
      trackEvent('purchase_started', { sku: pack.sku, price_ngn: pack.price_ngn });
      tellStaff('started', pack.sku);
      if (status === 'guest') {
        askedFor.current = pack.sku;
        setAsk({ kind: 'sign-in' });
        return;
      }
      await payOnWebsite(pack);
      return;
    }
    if (paystackOn) {
      trackEvent('purchase_started', { sku: pack.sku, price_ngn: pack.price_ngn });
      tellStaff('started', pack.sku);
      if (status === 'guest') {
        askedFor.current = pack.sku;
        setAsk({ kind: 'sign-in' });
        return;
      }
      await payOnWeb(pack.sku);
      return;
    }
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

  // Opened from the Android shop with a pack: open Paystack for it once the shop is ready.
  if (packToBuy.current && paystackOn && status === 'account' && buying === null) {
    const pack = shop.data?.packs.find((p) => p.sku === packToBuy.current);
    packToBuy.current = null;
    if (pack) setTimeout(() => void purchase(pack), 0);
  }

  const canBuy = embedded || paystackOn || webCheckout || (storeAvailable && Object.keys(prices).length > 0);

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

      <Text variant="heading" style={styles.section} testID="shop-coins-title">
        {embedded ? t('shop.coinsLagosLife') : t('shop.coins')}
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
          ? [0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} style={styles.packSkeleton} label={i === 0 ? t('shop.loading') : undefined} />
            ))
          : null}
        {shop.data?.packs.map((pack, index) => (
          <Pressable
            key={pack.sku}
            accessibilityRole="button"
            accessibilityLabel={`${pack.coins.toLocaleString('en-NG')} ${t('shop.coinsWord')}, ${prices[pack.sku] ?? `₦${pack.price_ngn.toLocaleString('en-NG')}`}`}
            accessibilityState={{ disabled: !canBuy, busy: buying === pack.sku }}
            disabled={!canBuy || buying !== null}
            onPress={() => void purchase(pack)}
            style={({ pressed }) => [
              styles.pack,
              pack.tag === 'popular' && styles.packPopular,
              pack.tag === 'best' && styles.packBest,
              !canBuy && styles.unavailable,
              pressed && styles.pressed,
              buying === pack.sku && styles.busy,
            ]}
            testID={`pack-${pack.sku}`}
          >
            {/* The same space on every card, so the coins line up across the grid. */}
            <View style={styles.badgeRow}>
              {pack.tag ? (
                <View style={[styles.badge, pack.tag === 'best' ? styles.badgeBest : styles.badgePopular]}>
                  <Text
                    variant="caption"
                    color={pack.tag === 'best' ? colors.white : colors.primaryInk}
                    style={styles.badgeText}
                    testID={pack.tag === 'best' ? 'best-value' : 'most-popular'}
                  >
                    {pack.tag === 'best' ? t('shop.bestValue') : t('shop.popular')}
                  </Text>
                </View>
              ) : null}
            </View>
            <CoinStack count={Math.min(3, Math.floor(index / 2) + 1)} />
            <Text style={styles.amount}>{pack.coins.toLocaleString('en-NG')}</Text>
            <Text variant="caption">{t('shop.coinsWord')}</Text>
            <Text variant="label" color={colors.correctInk} style={styles.extra}>
              {pack.bonus_pct > 0 ? t('shop.extra', { pct: pack.bonus_pct }) : ' '}
            </Text>
            <View style={[styles.price, !canBuy && styles.priceOff]}>
              <Text variant="label" color={canBuy ? colors.white : colors.inkSoft}>
                {prices[pack.sku] ?? `₦${pack.price_ngn.toLocaleString('en-NG')}`}
              </Text>
            </View>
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
      ) : shopOn && (paystackOn || webCheckout) ? (
        <View style={styles.secure} testID="shop-paystack">
          <Icon name="shield" size={16} color={colors.inkSoft} />
          <Text variant="caption" style={styles.grow}>
            {webCheckout ? t('shop.webCheckout') : t('shop.paystack')}
          </Text>
        </View>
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
        signIn={backedOut?.signIn ?? false}
        onClose={() => setBackedOut(null)}
      />
      <WebCheckoutSheet
        ask={ask}
        busy={buying !== null}
        error={askError}
        onSignIn={() => {
          setAsk(null);
          // In place of the shop, which sign-in brings back afresh.
          router.replace('/sign-in?then=shop');
        }}
        onEmail={(sku, email) => void payOnWeb(sku, email)}
        onClose={() => {
          // Backed out at "sign in first" or the receipt's email: what stopped them?
          if (ask && askedFor.current) {
            setBackedOut({ sku: askedFor.current, failed: false, signIn: ask.kind === 'sign-in' });
          }
          askedFor.current = null;
          setAsk(null);
          setAskError(null);
        }}
      />
    </Screen>
  );
}

/** One to three coins, more for the bigger packs, so the value shows at a glance. */
function CoinStack({ count }: { count: number }) {
  return (
    <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.coin, i > 0 && styles.coinOverlap]}>
          <Icon name="coin" size={22} color={colors.accentInk} />
        </View>
      ))}
    </View>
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
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  balanceSkeleton: { width: 96, height: 36, borderRadius: radius.pill },
  packPopular: { borderColor: colors.primary },
  packBest: { borderColor: colors.accentInk, backgroundColor: colors.accentTint },
  unavailable: { opacity: 0.7 },
  packSkeleton: { flexBasis: '45%', flexGrow: 1, height: 196, borderRadius: radius.card },
  failed: { gap: 12 },
  badgeRow: { minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.pill },
  badgePopular: { backgroundColor: colors.primaryTint },
  badgeBest: { backgroundColor: colors.accentInk },
  badgeText: { fontFamily: fonts.heavy },
  stack: { flexDirection: 'row', justifyContent: 'center', marginVertical: 4 },
  coin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentTint,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  coinOverlap: { marginLeft: -12 },
  amount: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: colors.ink },
  extra: { minHeight: 20, marginBottom: 6 },
  price: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.button,
    backgroundColor: colors.primary,
  },
  priceOff: { backgroundColor: colors.border },
  secure: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.85 },
  busy: { opacity: 0.6 },
});
