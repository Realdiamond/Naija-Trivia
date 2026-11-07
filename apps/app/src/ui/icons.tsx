/**
 * Line icons from the mockups (24 px grid, 2 px stroke, round caps), drawn with react-native-svg
 * so they look the same on phones and the web and add no icon font to the download.
 */
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from './theme';

export type IconName =
  | 'arrow-right'
  | 'back'
  | 'clock'
  | 'check'
  | 'cross'
  | 'phone'
  | 'mail'
  | 'home'
  | 'play'
  | 'trophy'
  | 'bag'
  | 'coin'
  | 'user'
  | 'bell'
  | 'swords'
  | 'users'
  | 'shuffle'
  | 'timer'
  | 'logout'
  | 'link'
  | 'calendar'
  | 'flame'
  | 'chevron-right'
  | 'shield'
  | 'search'
  | 'help'
  | 'settings'
  | 'download'
  | 'book'
  // As iPhones draw them, for the "Add to Home Screen" steps.
  | 'share-ios'
  | 'plus-square'
  | 'more'
  // Brand logos, filled rather than drawn, for the share buttons.
  | 'whatsapp'
  | 'x-logo';

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 24, color = colors.ink, strokeWidth = 2 }: IconProps) {
  const stroke = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {paths(name, stroke)}
    </Svg>
  );
}

type Stroke = {
  stroke: string;
  strokeWidth: number;
  strokeLinecap: 'round';
  strokeLinejoin: 'round';
  fill: string;
};

function paths(name: IconName, s: Stroke) {
  switch (name) {
    case 'whatsapp':
      // The WhatsApp logo (Simple Icons, CC0).
      return (
        <Path
          d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"
          fill={s.stroke}
        />
      );
    case 'x-logo':
      // The X logo (Simple Icons, CC0).
      return (
        <Path
          d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"
          fill={s.stroke}
        />
      );
    case 'arrow-right':
      return <Path d="M5 12h14M13 6l6 6-6 6" {...s} />;
    case 'back':
      return <Path d="M15 5l-7 7 7 7" {...s} />;
    case 'clock':
      return (
        <>
          <Circle cx={12} cy={12} r={9} {...s} />
          <Path d="M12 7v5l3 2" {...s} />
        </>
      );
    case 'timer':
      return (
        <>
          <Circle cx={12} cy={13} r={8} {...s} />
          <Path d="M12 9v4M10 2h4" {...s} />
        </>
      );
    case 'check':
      return <Path d="M5 12.5l4.5 4.5L19 7" {...s} />;
    case 'cross':
      return <Path d="M6 6l12 12M18 6L6 18" {...s} />;
    case 'download':
      return <Path d="M12 4v11M7 10l5 5 5-5M5 20h14" {...s} />;
    case 'book':
      return (
        <Path
          d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"
          {...s}
        />
      );
    case 'phone':
      return (
        <>
          <Rect x={7} y={2.5} width={10} height={19} rx={2.5} {...s} />
          <Path d="M11 18h2" {...s} />
        </>
      );
    case 'mail':
      return (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2.5} {...s} />
          <Path d="M4 7.5l8 6 8-6" {...s} />
        </>
      );
    case 'home':
      return <Path d="M4 10.5L12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" {...s} />;
    case 'play':
      return (
        <>
          <Circle cx={12} cy={12} r={9} {...s} />
          <Path d="M10 8.5v7l5.5-3.5z" {...s} />
        </>
      );
    case 'trophy':
      return (
        <Path
          d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A3.5 3.5 0 0 0 8.5 11M16 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 13v4M8.5 20h7M10 17h4"
          {...s}
        />
      );
    case 'coin':
      return (
        <>
          <Circle cx={12} cy={12} r={8} {...s} />
          <Circle cx={12} cy={12} r={4} {...s} />
        </>
      );
    case 'bag':
      return <Path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8" {...s} />;
    case 'user':
      return (
        <>
          <Circle cx={12} cy={8} r={4} {...s} />
          <Path d="M4.5 20.5c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5" {...s} />
        </>
      );
    case 'shield':
      return <Path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6zM9 12l2 2 4-4" {...s} />;
    case 'settings':
      return (
        <>
          <Circle cx={12} cy={12} r={3} {...s} />
          <Path
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
            {...s}
          />
        </>
      );
    case 'help':
      return (
        <>
          <Circle cx={12} cy={12} r={9} {...s} />
          <Path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7" {...s} />
          <Path d="M12 17h.01" {...s} />
        </>
      );
    case 'search':
      return (
        <>
          <Circle cx={11} cy={11} r={6.5} {...s} />
          <Path d="M16 16l4.5 4.5" {...s} />
        </>
      );
    case 'bell':
      return <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" {...s} />;
    case 'swords':
      return (
        <Path
          d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5L18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"
          {...s}
        />
      );
    case 'users':
      return (
        <>
          <Circle cx={9} cy={8} r={3.5} {...s} />
          <Path
            d="M3 20c.8-3.4 3.1-5 6-5s5.2 1.6 6 5M15.5 4.6a3.5 3.5 0 0 1 0 6.8M18 15.3c1.5.7 2.5 2.2 3 4.7"
            {...s}
          />
        </>
      );
    case 'shuffle':
      return (
        <Path
          d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22M18 2l4 4-4 4M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8M18 14l4 4-4 4"
          {...s}
        />
      );
    case 'link':
      return (
        <Path
          d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
          {...s}
        />
      );
    case 'logout':
      return <Path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h9" {...s} />;
    case 'calendar':
      return (
        <>
          <Rect x={3.5} y={5} width={17} height={15.5} rx={2.5} {...s} />
          <Path d="M3.5 10h17M8 3v4M16 3v4" {...s} />
        </>
      );
    case 'flame':
      return (
        <Path
          d="M12 3c.6 3.4 5 5.3 5 10.3a5 5 0 0 1-10 0c0-2.4 1.1-4 2.4-5 .2 1.7 1 2.8 2 3.3C10.9 8.6 11.1 5.4 12 3z"
          {...s}
        />
      );
    case 'chevron-right':
      return <Path d="M9 5l7 7-7 7" {...s} />;
    case 'share-ios':
      return (
        <>
          <Path d="M9 9.5H7a1 1 0 0 0-1 1V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8.5a1 1 0 0 0-1-1h-2" {...s} />
          <Path d="M12 3.5v10M8.5 7 12 3.5 15.5 7" {...s} />
        </>
      );
    case 'plus-square':
      return (
        <>
          <Rect x={4} y={4} width={16} height={16} rx={3.5} {...s} />
          <Path d="M12 8.5v7M8.5 12h7" {...s} />
        </>
      );
    case 'more':
      return (
        <>
          <Circle cx={6} cy={12} r={1.6} fill={s.stroke} />
          <Circle cx={12} cy={12} r={1.6} fill={s.stroke} />
          <Circle cx={18} cy={12} r={1.6} fill={s.stroke} />
        </>
      );
  }
}
