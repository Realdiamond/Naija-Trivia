/** A privacy or terms page: plain headings and short points, readable by anyone, signed in or not. */
import { StyleSheet, View } from 'react-native';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import type { LegalPage } from './content';

export function LegalView({ page }: { page: LegalPage }) {
  return (
    <Screen back backTo="/">
      <View style={styles.page}>
        <Text variant="display" accessibilityRole="header">
          {page.title}
        </Text>
        <Text variant="caption">Last updated {page.updated}</Text>
        <Text variant="body">{page.intro}</Text>
        {page.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text variant="heading" accessibilityRole="header">
              {section.heading}
            </Text>
            {section.points.map((point) => (
              <View key={point} style={styles.point}>
                <Text variant="body">•</Text>
                <Text variant="body" style={styles.pointText}>
                  {point}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14, paddingBottom: 32 },
  section: { gap: 8, marginTop: 8 },
  point: { flexDirection: 'row', gap: 8 },
  pointText: { flex: 1 },
});
