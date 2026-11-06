/**
 * The "Build the Android app" workflow's step (run from apps/app, with EXPO_TOKEN set):
 *
 *   node ../../scripts/eas-build.mjs <preview|production> [--submit] [--wait]
 *   node ../../scripts/eas-build.mjs --logs <build id>
 *
 * Starts an Android build on Expo (EAS Build), sending it to Google Play when it succeeds with
 * --submit. With --wait it follows the build until Expo finishes it and ends with its links, or,
 * when it fails, with the end of Expo's build log, so the run on GitHub shows why. --logs prints
 * an earlier build's links and log. Writes the links to the run's summary too.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const DONE = new Set(['FINISHED', 'ERRORED', 'CANCELED']);

/** `eas <command> --json`; only `eas build` takes --non-interactive (build:view refuses it). */
function eas(command) {
  const flags = command[0] === 'build' ? ['--json', '--non-interactive'] : ['--json'];
  const out = execFileSync('eas', [...command, ...flags], {
    encoding: 'utf8',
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

function describe(build) {
  const owner = build.project?.ownerAccount?.name ?? 'realdiamonds-team';
  const slug = build.project?.slug ?? 'shey-you-sabi';
  return [
    `### Android ${build.buildProfile ?? ''} build: ${build.status}`,
    `- Build page: https://expo.dev/accounts/${owner}/projects/${slug}/builds/${build.id}`,
    ...(build.artifacts?.buildUrl ? [`- Download: ${build.artifacts.buildUrl}`] : []),
    ...(build.appVersion ? [`- Version: ${build.appVersion} (${build.appBuildVersion})`] : []),
    ...(build.error?.message ? [`- Error: ${build.error.message}`] : []),
  ];
}

/** The end of Expo's log for a failed build: its lines are JSON, one message each. */
async function printLogs(build) {
  for (const url of build.logFiles ?? []) {
    const res = await fetch(url);
    if (!res.ok) {
      console.log(`(could not read a log file: ${res.status})`);
      continue;
    }
    const lines = (await res.text())
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          const entry = JSON.parse(line);
          return `[${entry.phase ?? ''}] ${entry.msg ?? ''}`;
        } catch {
          return line;
        }
      });
    console.log(`::group::Expo build log (last 200 of ${lines.length} lines)`);
    console.log(lines.slice(-200).join('\n'));
    console.log('::endgroup::');
  }
}

async function main() {
  if (flag('--logs')) {
    const id = args[args.indexOf('--logs') + 1];
    if (!id) throw new Error('Usage: eas-build.mjs --logs <build id>');
    const build = eas(['build:view', id]);
    summary(describe(build));
    await printLogs(build);
    return;
  }
  const profile = args.find((a) => !a.startsWith('--'));
  if (profile !== 'preview' && profile !== 'production')
    throw new Error('Usage: eas-build.mjs <preview|production> [--submit] [--wait]');
  const [started] = eas([
    'build',
    '--platform',
    'android',
    '--profile',
    profile,
    '--no-wait',
    ...(flag('--submit') ? ['--auto-submit'] : []),
  ]);
  if (!flag('--wait')) {
    summary(describe(started));
    return;
  }
  let build = started;
  let last = '';
  while (!DONE.has(build.status)) {
    if (build.status !== last) console.log(`${new Date().toISOString()} ${build.status}`);
    last = build.status;
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    build = eas(['build:view', started.id]);
  }
  summary(describe(build));
  if (build.status !== 'FINISHED') {
    await printLogs(build);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
