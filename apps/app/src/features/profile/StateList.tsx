/**
 * The 37 states to choose a home state from, the same in profile setup and Profile: type a few
 * letters to narrow it, and the chosen one has a tick (UX audit L8).
 */
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { HomeState } from '@sheyyousabi/shared-types';
import { useT } from '../../i18n';
import { Icon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { colors, fonts, radius } from '../../ui/theme';
import { STATES_BY_NAME } from './states';

export function StateList({ value, onPick }: { value: HomeState | null; onPick: (code: HomeState) => void }) {
  const t = useT();
  const [filter, setFilter] = useState('');
  const wanted = filter.trim().toLowerCase();
  const shown = wanted
    ? STATES_BY_NAME.filter(([, name]) => name.toLowerCase().includes(wanted))
    : STATES_BY_NAME;
  return (
    <View style={styles.wrap}>
      <TextInput
        value={filter}
        onChangeText={setFilter}
        placeholder={t('profile.stateFilter')}
        placeholderTextColor={colors.muted}
        accessibilityLabel={t('profile.stateFilter')}
        autoCorrect={false}
        style={styles.filter}
        testID="state-filter"
      />
      <FlatList
        data={shown}
        keyExtractor={([code]) => code}
        keyboardShouldPersistTaps="handled"
        accessibilityRole="radiogroup"
        ListEmptyComponent={
          <Text variant="bodySoft" style={styles.none}>
            {t('profile.stateNoMatch')}
          </Text>
        }
        renderItem={({ item: [code, name] }) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: value === code }}
            onPress={() => onPick(code)}
            style={[styles.option, value === code && styles.optionChosen]}
            testID={`state-${code}`}
          >
            <Text variant="body" style={styles.name}>
              {name}
            </Text>
            {value === code ? <Icon name="check" color={colors.primaryInk} strokeWidth={3} /> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexShrink: 1, gap: 8 },
  filter: {
    marginHorizontal: 16,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.button,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.ink,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  optionChosen: { backgroundColor: colors.primaryTint },
  name: { flex: 1 },
  none: { paddingHorizontal: 20, paddingVertical: 12 },
});
