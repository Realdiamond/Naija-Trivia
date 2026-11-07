/**
 * "Add to Home Screen" made easy for iPhones (the owner's ask of 7 Nov 2026): there's no App
 * Store app yet, so the web app is the iPhone app. Safari has no install button, so this shows
 * the three taps with the iPhone's own symbols. In a browser inside another app (Instagram,
 * TikTok…) adding isn't possible: it says to open the page in Safari first, with the link to copy.
 */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useT, type MessageKey } from '../../i18n';
import { inAppBrowser } from '../../platform/browser';
import { Button } from '../../ui/Button';
import { Icon, type IconName } from '../../ui/icons';
import { useReducedMotion } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { colors, radius } from '../../ui/theme';

const STEPS: Array<{ title: MessageKey; body: MessageKey; icons: IconName[] }> = [
  { title: 'install.step1Title', body: 'install.step1Body', icons: ['share-ios', 'more'] },
  { title: 'install.step2Title', body: 'install.step2Body', icons: ['plus-square'] },
  { title: 'install.step3Title', body: 'install.step3Body', icons: ['check'] },
];

/** The page to open in Safari: it shows these steps again there. */
const iphoneLink = () => `${window.location.origin}/iphone`;

/** The steps, numbered; first "open it in Safari" when this browser can't add it. */
export function IosSteps() {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const inApp = typeof navigator !== 'undefined' && inAppBrowser();
  return (
    <View style={styles.steps}>
      {inApp ? (
        <View style={[styles.step, styles.first]} testID="install-in-app">
          <View style={styles.text}>
            <Text variant="label">{t('install.inAppTitle')}</Text>
            <Text variant="bodySoft">{copied ? t('install.copied') : t('install.inAppBody')}</Text>
            <Button
              label={t('install.copyLink')}
              icon="link"
              size="medium"
              variant="outline"
              onPress={() => {
                void Clipboard.setStringAsync(iphoneLink()).then(() => setCopied(true));
              }}
              testID="install-copy"
            />
          </View>
        </View>
      ) : null}
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step} testID={`install-step-${i + 1}`}>
          <View style={styles.number}>
            <Text variant="label" color={colors.primaryInk}>
              {i + 1}
            </Text>
          </View>
          <View style={styles.text}>
            <Text variant="label">{t(step.title)}</Text>
            <Text variant="bodySoft">{t(step.body)}</Text>
          </View>
          <View style={styles.symbols}>
            {step.icons.map((name) => (
              <View key={name} style={styles.symbol}>
                <Icon name={name} size={22} color="#0A7AFF" />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** The steps in a sheet over Home or Settings. */
export function IosInstallSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={t('install.gotIt')}
        />
        <View style={styles.sheet} testID="install-guide">
          <View style={styles.handle} />
          <ScrollView contentContainerStyle={styles.scroll}>
            <Text variant="title">{t('install.guideTitle')}</Text>
            <Text variant="bodySoft">{t('install.guideBody')}</Text>
            <IosSteps />
          </ScrollView>
          <Button label={t('install.gotIt')} onPress={onClose} testID="install-got-it" />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  steps: { gap: 10 },
  scroll: { gap: 12 },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  first: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  number: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  text: { flex: 1, gap: 4 },
  symbols: { gap: 6 },
  symbol: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F2F2F7',
  },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(14, 26, 20, 0.5)' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '92%',
    alignSelf: 'center',
    gap: 12,
    padding: 20,
    paddingBottom: 28,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.bg,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.borderStrong,
  },
});
