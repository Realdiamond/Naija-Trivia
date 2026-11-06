/**
 * Choosing an avatar: all of them in two rows that scroll sideways, opening at the one chosen, so
 * the list stays short on any phone (on Profile setup and in the Profile's edit sheet).
 */
import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Avatar, AVATARS } from './Avatar';
import { colors } from './theme';

const SIZE = 48;
const GAP = 8;
/** An avatar with its ring: padding 3 and a 3 px border on each side. */
const CELL = SIZE + 12;

export function AvatarPicker({
  value,
  onChange,
  testPrefix,
}: {
  value: string | null | undefined;
  onChange: (id: string) => void;
  /** Gives each avatar the testID `${testPrefix}-${id}`. */
  testPrefix?: string;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const columns: (typeof AVATARS)[] = [];
  for (let i = 0; i < AVATARS.length; i += 2) columns.push(AVATARS.slice(i, i + 2));

  // Open at the chosen one, a column before it showing.
  useEffect(() => {
    const index = AVATARS.findIndex((a) => a.id === value);
    if (index > 3)
      scroll.current?.scrollTo({ x: (Math.floor(index / 2) - 1) * (CELL + GAP), animated: false });
    // Only when the picker opens: scrolling while someone picks would move the list under them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator
      contentContainerStyle={styles.row}
      accessibilityRole="radiogroup"
    >
      {columns.map((column) => (
        <View key={column[0]?.id} style={styles.column}>
          {column.map((a) => (
            <Pressable
              key={a.id}
              accessibilityRole="radio"
              accessibilityLabel={a.name}
              accessibilityState={{ checked: value === a.id }}
              onPress={() => onChange(a.id)}
              style={[styles.avatar, value === a.id && styles.chosen]}
              testID={testPrefix ? `${testPrefix}-${a.id}` : undefined}
            >
              <Avatar id={a.id} size={SIZE} />
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Room under the avatars for the scroll bar on a computer.
  row: { gap: GAP, paddingBottom: 12 },
  column: { gap: GAP },
  avatar: { padding: 3, borderRadius: CELL / 2, borderWidth: 3, borderColor: 'transparent' },
  // The darker orange, 6:1 on the page, so the chosen ring is plain to see.
  chosen: { borderColor: colors.accentInk },
});
