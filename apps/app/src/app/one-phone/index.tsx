/**
 * One phone (the owner's ask of 8 Nov 2026): the game picker, a game's set-up and the game itself
 * on one route, so once it has opened with a network, every part of it also works without one
 * (the website loads each route's code the first time it is opened).
 */
import { useLocalSearchParams } from 'expo-router';
import type { OnePhoneGame } from '@sheyyousabi/game-rules';
import { PickScreen } from '../../features/onephone/PickScreen';
import { PlayScreen } from '../../features/onephone/PlayScreen';
import { SetupScreen } from '../../features/onephone/SetupScreen';

const GAMES: readonly OnePhoneGame[] = ['yarn', 'show', 'quiz'];

export default function OnePhone() {
  const { screen, game } = useLocalSearchParams<{ screen?: string; game?: string }>();
  if (screen === 'play') return <PlayScreen />;
  if (screen === 'setup') {
    return <SetupScreen game={GAMES.includes(game as OnePhoneGame) ? (game as OnePhoneGame) : 'yarn'} />;
  }
  return <PickScreen />;
}
