/** Google Play's four-colour triangle, small, beside "Google Play". */
import Svg, { Path } from 'react-native-svg';

export function PlayMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={(size * 22) / 24} height={size} viewBox="0 0 22 24" accessibilityElementsHidden>
      <Path d="M1 1.5v21l11-10.5z" fill="#00C3FF" />
      <Path d="M1 1.5 15.5 9.8 12 13z" fill="#00F076" />
      <Path d="M1 22.5 15.5 14.2 12 11z" fill="#FF3A44" />
      <Path d="M15.5 9.8 21 13l-5.5 3.2L12 12z" fill="#FFD400" />
    </Svg>
  );
}
