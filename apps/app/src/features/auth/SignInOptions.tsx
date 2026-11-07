/**
 * The sign-in buttons that are switched on (GET /v1/auth/methods). At launch phone codes are off
 * to save SMS costs, so players use Google, an email code (or Apple on iPhone), or stay guests.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@sheyyousabi/shared-types';
import { api, errorMessage } from '../../api';
import { GoogleButton, googleAvailable } from '../../auth/GoogleButton';
import { useT } from '../../i18n';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

const methodsQuery = {
  queryKey: ['auth-methods'],
  queryFn: () => api.methods(),
  staleTime: 5 * 60_000,
} as const;

export function useAuthMethods() {
  return useQuery(methodsQuery);
}

/** Asks early (during the taste test), so the save-progress buttons are ready when it ends. */
export function prefetchAuthMethods(queryClient: QueryClient): void {
  void queryClient.prefetchQuery(methodsQuery);
}

/** Where sign-in can send a player back to, e.g. the shop after "Sign in to buy". */
export type SignInThen = 'shop';

/** Where a player goes once signed in: pick a username first if they have none. */
export function afterSignIn(user: PublicUser, then?: SignInThen): void {
  router.replace(!user.username ? '/profile-setup' : then === 'shop' ? '/shop' : '/home');
}

/**
 * `lead`: the first way in is the one filled button, the others outlines. The sign-in page turns
 * it off while its own "Send code" is the main button.
 */
export function SignInOptions({
  showCodes = true,
  lead = true,
  then,
}: {
  showCodes?: boolean;
  lead?: boolean;
  then?: SignInThen;
}) {
  const t = useT();
  const methods = useAuthMethods();
  const [error, setError] = useState<string | null>(null);

  const google = async (idToken: string) => {
    setError(null);
    try {
      afterSignIn((await api.signInWithGoogle(idToken)).user, then);
    } catch (e) {
      setError(errorMessage(e, t('error.network')));
    }
  };

  // Grey outlines in the buttons' place while it asks, so nothing jumps when they arrive.
  if (methods.isPending) {
    return (
      <View style={styles.wrap}>
        <Skeleton style={styles.buttonSkeleton} label={t('signin.loading')} />
        <Skeleton style={styles.buttonSkeleton} />
      </View>
    );
  }
  // Couldn't ask which ways are on (usually the connection): say so and offer a retry, rather
  // than "sign-in is not switched on", which would hide sign-up from someone who can use it.
  if (methods.isError) {
    return (
      <View style={styles.wrap}>
        <Text
          variant="body"
          color={colors.wrongInk}
          accessibilityLiveRegion="polite"
          testID="signin-methods-error"
        >
          {errorMessage(methods.error, t('error.network'))}
        </Text>
        <Button
          label={t('error.retry')}
          variant={lead ? 'primary' : 'outline'}
          loading={methods.isFetching}
          onPress={() => void methods.refetch()}
          testID="signin-retry"
        />
      </View>
    );
  }
  const phoneOn = methods.data?.phone === true;
  const emailOn = methods.data?.email === true;
  const withGoogle = methods.data?.google === true && googleAvailable;
  const shown = [
    showCodes && phoneOn ? 'phone' : null,
    withGoogle ? 'google' : null,
    showCodes && emailOn ? 'email' : null,
  ].filter(Boolean);
  const main = lead ? shown[0] : null;

  return (
    <View style={styles.wrap}>
      {showCodes && phoneOn ? (
        <Button
          label={t('signin.phoneButton')}
          icon="phone"
          variant={main === 'phone' ? 'primary' : 'outline'}
          onPress={() => router.push('/sign-in?with=phone')}
          testID="signin-phone"
        />
      ) : null}
      {withGoogle ? (
        <GoogleButton label={t('signin.google')} primary={main === 'google'} onToken={google} />
      ) : null}
      {showCodes && emailOn ? (
        <Button
          label={t('signin.emailButton')}
          icon="mail"
          variant={main === 'email' ? 'primary' : 'outline'}
          onPress={() => router.push('/sign-in?with=email')}
          testID="signin-email"
        />
      ) : null}
      {!phoneOn && !emailOn && !withGoogle ? (
        <Text variant="bodySoft" testID="signin-none">
          {t('signin.noMethods')}
        </Text>
      ) : null}
      {error ? (
        <Text variant="body" color={colors.wrongInk} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  buttonSkeleton: { height: 56, borderRadius: radius.button + 4 },
});
