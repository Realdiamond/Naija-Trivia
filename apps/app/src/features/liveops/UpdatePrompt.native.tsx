/**
 * Asks for an update on phones (the owner's ask of 7 Nov 2026): below the oldest version staff
 * allow, before anything else; below the store's newest, once per version, on a calm screen; and
 * when an over-the-air update has downloaded, a restart to put it in place. Never over a
 * question with its clock running, except the required one, which comes before playing.
 */
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import * as Updates from 'expo-updates';
import { APP_VERSION } from '../../config';
import { storage } from '../../platform/storage';
import { duringGame } from '../levelUp/rules';
import { useRemoteConfig } from './config';
import { UpdateDialog, type UpdateKind } from './UpdateDialog';
import { APP_STORE_URL, PLAY_APP_URL, PLAY_WEB_URL, updateNeed } from './updates';

const DISMISSED = 'update_later';

export function UpdatePrompt() {
  const config = useRemoteConfig();
  const pathname = usePathname();
  const { isUpdatePending } = Updates.useUpdates();
  // The newest version they said "later" to; undefined until read from storage.
  const [later, setLater] = useState<string | null | undefined>(undefined);
  const [restartLater, setRestartLater] = useState(false);
  useEffect(() => {
    void storage.getItem(DISMISSED).then(setLater);
  }, []);

  const versions = config.data?.app_version;
  const ios = Platform.OS === 'ios';
  const need = ios && !APP_STORE_URL ? null : updateNeed(APP_VERSION, versions);
  const calm = !duringGame(pathname);
  let kind: UpdateKind | null = null;
  if (need === 'required') kind = 'required';
  else if (need === 'available' && later !== undefined && later !== versions?.latest && calm)
    kind = 'available';
  else if (isUpdatePending && !restartLater && calm) kind = 'restart';

  const openStore = () => {
    if (ios) void Linking.openURL(APP_STORE_URL!);
    else void Linking.openURL(PLAY_APP_URL).catch(() => Linking.openURL(PLAY_WEB_URL));
  };

  return (
    <UpdateDialog
      kind={kind}
      onGo={() => (kind === 'restart' ? void Updates.reloadAsync() : openStore())}
      onLater={() => {
        if (kind === 'restart') {
          setRestartLater(true);
          return;
        }
        const latest = versions?.latest ?? null;
        setLater(latest);
        if (latest) void storage.setItem(DISMISSED, latest);
      }}
    />
  );
}
