import { useEffect, type ReactNode } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Icon } from './icons';
import { colors, CONTENT_MAX_WIDTH } from './theme';

interface Props {
  children: ReactNode;
  /** Pinned under the scrolling content, e.g. the main button. */
  footer?: ReactNode;
  /** Shows a back arrow that goes back, or to `backTo` when there is no history (a fresh web tab). */
  back?: boolean;
  backTo?: string;
  /**
   * What back does instead of leaving the screen, e.g. a step inside it. Android's back button
   * does the same while the screen is open.
   */
  onBack?: () => void;
  background?: string;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}

/** A phone-width column, centred on wide screens (TRD FR-WEB-4), inside the safe area. */
export function Screen({
  children,
  footer,
  back = false,
  backTo = '/',
  onBack,
  background = colors.bg,
  scroll = true,
  contentStyle,
}: Props) {
  useEffect(() => {
    if (!onBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const body = (
    <View style={[styles.column, contentStyle]}>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={12}
          onPress={() => (onBack ? onBack() : router.canGoBack() ? router.back() : router.replace(backTo))}
          style={styles.back}
        >
          <Icon name="back" size={28} />
        </Pressable>
      ) : null}
      {children}
    </View>
  );
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: background }]} edges={['top', 'bottom']}>
      {/* Moves the content and the pinned footer up with the phone's keyboard, so a "Continue"
          or "Send code" under a text box is never hidden while typing. */}
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {scroll ? (
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {body}
          </ScrollView>
        ) : (
          <View style={styles.scroll}>{body}</View>
        )}
        {footer ? <View style={[styles.column, styles.footer]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flexGrow: 1 },
  column: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    flexGrow: 1,
  },
  footer: { flexGrow: 0, paddingTop: 12, paddingBottom: 16, gap: 12 },
  back: { width: 44, height: 44, justifyContent: 'center', marginLeft: -8, marginBottom: 8 },
});
