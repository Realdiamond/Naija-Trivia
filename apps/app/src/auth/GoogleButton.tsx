/**
 * "Continue with Google" on the web, drawn by Google Identity Services. It hands back an ID
 * token, which the API checks (POST /v1/auth/google). Needs EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { GOOGLE_WEB_CLIENT_ID } from '../config';
import { useT } from '../i18n';
import { loadScript } from '../platform/loadScript';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';

interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(
    element: HTMLElement,
    options: {
      theme: 'outline' | 'filled_blue';
      size: 'large';
      text: 'continue_with';
      shape: 'rectangular';
      width: number;
    },
  ): void;
}

export const googleAvailable = GOOGLE_WEB_CLIENT_ID !== '';

/** The phone app only: the web can't ask Google without showing something. */
export async function silentGoogleIdToken(): Promise<string | null> {
  return null;
}

/** The phone's account picker; the web signs in through the button below instead. */
export async function googleIdToken(): Promise<string | null> {
  throw new Error('Google sign-in by picker is for the phone app');
}

interface Props {
  /** Signs in with the token; the button is covered by "Signing you in…" until it has finished. */
  onToken: (idToken: string) => Promise<void> | void;
  label: string;
  /** The main way in on this screen: Google's filled button rather than its outline. */
  primary?: boolean;
}

export function GoogleButton({ onToken, label, primary = false }: Props) {
  const t = useT();
  const host = useRef<ComponentRef<typeof View>>(null);
  const callback = useRef(onToken);
  const [failed, setFailed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    callback.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!googleAvailable) return;
    let cancelled = false;
    loadScript('https://accounts.google.com/gsi/client')
      .then(() => {
        const element = host.current as unknown as HTMLElement | null;
        if (cancelled || !element) return;
        const id = (window as unknown as { google: { accounts: { id: GoogleId } } }).google.accounts.id;
        id.initialize({
          client_id: GOOGLE_WEB_CLIENT_ID,
          callback: (r) => {
            setSigningIn(true);
            void Promise.resolve(callback.current(r.credential)).finally(() => setSigningIn(false));
          },
        });
        // Drawn again if it becomes (or stops being) the main button: never two side by side.
        element.replaceChildren();
        id.renderButton(element, {
          theme: primary ? 'filled_blue' : 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: Math.min(400, element.clientWidth || 400),
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [primary]);

  if (!googleAvailable) return null;
  if (failed) return <Button label={label} variant={primary ? 'primary' : 'outline'} disabled />;
  return (
    <View>
      <View ref={host} style={styles.host} />
      {/* Over Google's button while our server signs them in, so it can't be tapped twice. */}
      {signingIn ? (
        <View style={styles.busy} accessibilityLiveRegion="polite" testID="google-signing-in">
          <ActivityIndicator color={colors.primary} />
          <Text variant="label">{t('signin.signingIn')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { minHeight: 44, alignItems: 'center' },
  busy: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
});
