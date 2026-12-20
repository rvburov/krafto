import { spawnSync } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { cp, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureCodeOssWeb } from './configure-code-oss-web.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const vendor = path.join(root, 'vendor');
const source = path.join(vendor, 'vscode');
const extensions = path.join(root, 'platform/code-oss');
const { platform, arch } = process;

export function codeOssRuntime(target) {
  if (target === 'web') {
    const output = path.join(vendor, `vscode-reh-web-${platform}-${arch}`);
    return {
      output,
      extensions: path.join(output, 'extensions'),
      command: path.join(output, platform === 'win32' ? 'node.exe' : 'node'),
      args: [path.join(output, 'out/server-main.js')]
    };
  }
  const output = path.join(vendor, `VSCode-${platform}-${arch}`);
  const app = platform === 'darwin' ? path.join(output, 'Code - OSS.app', 'Contents') : output;
  return {
    output,
    extensions: path.join(app, platform === 'darwin' ? 'Resources/app/extensions' : 'resources/app/extensions'),
    command: path.join(app, {
      darwin: 'MacOS/Code - OSS',
      win32: 'Code - OSS.exe',
      linux: 'code-oss'
    }[platform]),
    args: []
  };
}

function pnpm(args, env = {}) {
  const result = spawnSync('pnpm', args, {
    cwd: source,
    env: { ...process.env, pnpm_config_frozen_lockfile: 'true', ...env },
    stdio: 'inherit',
    shell: platform === 'win32'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pnpm exited with ${result.signal ?? result.status}.`);
}

async function checkSource() {
  if (!existsSync(path.join(source, '.nvmrc'))) {
    throw new Error('Run npm run setup:source to check out the official Code - OSS source.');
  }
  const version = (await readFile(path.join(source, '.nvmrc'), 'utf8')).trim();
  if (process.versions.node !== version) throw new Error(`Use Node.js ${version} to build this Code - OSS release.`);
}

async function build(target) {
  const runtime = codeOssRuntime(target);
  const task = target === 'web' ? 'vscode-reh-web' : 'vscode';
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' });
  if (revision.status !== 0) throw new Error('Could not read the Code - OSS source revision.');
  pnpm(['run', 'gulp', `${task}-${platform}-${arch}-min`], {
    BUILD_SOURCEVERSION: revision.stdout.trim(),
    VSCODE_QUALITY: 'stable'
  });
  if (target === 'web') await configureCodeOssWeb(runtime.output);
  for (const name of ['krafto-chat', 'krafto-theme']) {
    await cp(path.join(extensions, name), path.join(runtime.extensions, name), { recursive: true });
  }
  const media = path.join(runtime.extensions, 'krafto-chat/media');
  await mkdir(media, { recursive: true });
  await cp(path.join(root, 'apps/mobile/dist'), media, { recursive: true, mode: constants.COPYFILE_FICLONE });
  console.log(`Krafto Code - OSS: ${runtime.output}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, target] = process.argv.slice(2);
  await checkSource();
  if (action === 'setup') pnpm(['install', '--frozen-lockfile']);
  else if (action === 'build' && ['web', 'electron'].includes(target)) await build(target);
  else throw new Error('Use setup, build web or build electron.');
}
