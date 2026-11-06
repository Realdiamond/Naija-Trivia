/**
 * The "Send an app update" workflow's step (run from apps/app, with EXPO_TOKEN set):
 *
 *   node ../../scripts/eas-update.mjs <preview|production> "<what changed>"
 *
 * Sends the app's JavaScript and pictures to the phones that have that build (EAS Update): a
 * preview update reaches the preview .apk, a production update the Play Store app. Phones fetch
 * it when the app opens and use it from the next time it opens.
 *
 * The update is bundled with the same settings as the build (the profile's env in eas.json: the
 * API's address and the rest), so it is the same app. An update only reaches builds with the same
 * runtime version (a fingerprint of the native code): after a change to native code (a new
 * native library, app.json/app.config.ts) a new build is needed, and the run says so.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const [channel, message] = process.argv.slice(2);
if ((channel !== 'preview' && channel !== 'production') || !message?.trim())
  throw new Error('Usage: eas-update.mjs <preview|production> "<what changed>"');

/** The build profile's env, following "extends" (eas.json). */
function profileEnv(name) {
  const { build } = JSON.parse(readFileSync('eas.json', 'utf8'));
  const profile = build[name];
  if (!profile) throw new Error(`eas.json has no "${name}" build profile`);
  return { ...(profile.extends ? profileEnv(profile.extends) : {}), ...profile.env };
}

const env = { ...profileEnv(channel), ...process.env };

function eas(command) {
  const out = execFileSync('eas', [...command, '--json', '--non-interactive'], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

function summary(lines) {
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

const updates = eas(['update', '--channel', channel, '--platform', 'android', '--message', message.trim()]);
const update = updates.find((u) => u.platform === 'android') ?? updates[0];
const [build] = eas([
  'build:list',
  '--platform',
  'android',
  '--channel',
  channel,
  '--status',
  'finished',
  '--limit',
  '1',
]);

const lines = [
  `### App update sent to ${channel}`,
  `- What changed: ${message.trim()}`,
  `- Update: https://expo.dev/accounts/realdiamonds-team/projects/shey-you-sabi/updates/${update.group}`,
  `- Runtime version: ${update.runtimeVersion}`,
];
// EAS lists a build's runtime as runtime.version (older CLIs: runtimeVersion).
const buildRuntime = build?.runtime?.version ?? build?.runtimeVersion;
if (!build) {
  lines.push(`- No ${channel} build yet: the update waits for one with this runtime version.`);
} else if (!buildRuntime) {
  lines.push(
    `- Could not read the runtime version of the latest ${channel} build (${build.appVersion} (${build.appBuildVersion})): compare it with this one on expo.dev.`,
  );
} else if (buildRuntime === update.runtimeVersion) {
  lines.push(
    `- Reaches the latest ${channel} build (${build.appVersion} (${build.appBuildVersion})): phones get it the next time the app opens, and use it from the time after.`,
  );
} else {
  lines.push(
    `- ⚠️ It does NOT reach the latest ${channel} build (${build.appVersion} (${build.appBuildVersion}), runtime ${buildRuntime}): native code changed since that build. Make a new build ("Build the Android app") instead.`,
  );
}
summary(lines);
