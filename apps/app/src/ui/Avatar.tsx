import { useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path } from 'react-native-svg';
import { ART_TRANSFORM, AVATARS as ART, avatarShapes, type Shape } from './avatarArt';
import { Text } from './Text';
import { colors, fonts } from './theme';

/**
 * The avatars (PRD F2): Naija characters (avatarArt.ts). The first six are the original starter
 * avatars, so their ids stay the same; outfits that unlock with levels can join the list later.
 */
export const AVATARS = ART;

export type AvatarId = (typeof AVATARS)[number]['id'];

/** The one picked for a new player until they choose. */
export const DEFAULT_AVATAR = 'av_agbada_green';

export const avatarColor = (id: string | null | undefined) =>
  AVATARS.find((a) => a.id === id)?.color ?? colors.primary;

function draw(shape: Shape, key: number, clipId: string): ReactNode {
  const paint = {
    fill: 'fill' in shape && shape.fill ? shape.fill : 'none',
    ...('stroke' in shape && shape.stroke
      ? {
          stroke: shape.stroke,
          strokeWidth: shape.sw ?? 1,
          strokeLinecap: 'round' as const,
          strokeLinejoin: 'round' as const,
        }
      : {}),
    ...('op' in shape && shape.op != null ? { opacity: shape.op } : {}),
  };
  switch (shape.el) {
    case 'circle':
      return <Circle key={key} cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />;
    case 'ellipse':
      return <Ellipse key={key} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...paint} />;
    case 'path':
      return <Path key={key} d={shape.d} {...paint} />;
    case 'clip': {
      const id = `${clipId}-${key}`;
      return (
        <G key={key}>
          <Defs>
            <ClipPath id={id}>
              <Path d={shape.d} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${id})`}>{shape.children.map((child, i) => draw(child, i, id))}</G>
        </G>
      );
    }
  }
}

/** A player's avatar: one of the Naija characters on its coloured disc. */
export function Avatar({ id, size = 56 }: { id: string | null | undefined; size?: number }) {
  // Clip ids must be unique on the page (on the web, every avatar's SVG shares one document).
  const clipId = `av${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const shapes = avatarShapes(id);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 56 56"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Defs>
        <ClipPath id={clipId}>
          <Circle cx={28} cy={28} r={28} />
        </ClipPath>
      </Defs>
      <Circle cx={28} cy={28} r={28} fill={avatarColor(id)} />
      {shapes ? (
        <G clipPath={`url(#${clipId})`}>
          <G transform={ART_TRANSFORM}>{shapes.map((shape, i) => draw(shape, i, clipId))}</G>
        </G>
      ) : (
        // An id from before these drawings: a person on the disc.
        <G>
          <Circle cx={28} cy={22} r={8} fill={colors.white} />
          <Path d="M12 48c3-8 9-12 16-12s13 4 16 12a28 28 0 0 1-32 0z" fill={colors.white} />
        </G>
      )}
    </Svg>
  );
}

/** A player without an avatar yet: their initial on a colour picked from their name. */
export function InitialAvatar({ name, size = 48 }: { name: string; size?: number }) {
  const palette = ['#8E44AD', '#1F5F8B', '#7A5A1E', '#14231B', '#C0392B', '#008751'];
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <View
      style={[
        styles.initial,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette[hash % palette.length],
        },
      ]}
    >
      <Text style={[styles.initialText, { fontSize: size * 0.42 }]} color={colors.white}>
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  initial: { alignItems: 'center', justifyContent: 'center' },
  initialText: { fontFamily: fonts.heavy },
});
