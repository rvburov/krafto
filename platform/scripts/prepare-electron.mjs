import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/electron/package.json', import.meta.url));
const electron = require('electron');
const { DEFAULT_MODULES } = require('@theia/application-manager/lib/rebuild');
const modules = DEFAULT_MODULES.filter(name => {
    try {
        require.resolve(name);
        return true;
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
        return false;
    }
});

const check = spawnSync(electron, ['-e',
    'for (const name of JSON.parse(process.argv[1])) require(name);',
    JSON.stringify(modules)
], {
    cwd: new URL('../apps/electron/', import.meta.url),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8'
});

if (check.error) throw check.error;
if (check.status === 0) {
    console.log('Electron loaded the installed Theia native modules.');
} else {
    process.stderr.write(check.stderr ?? '');
    const rebuild = spawnSync(process.execPath, [
        require.resolve('@theia/cli/bin/theia.js'), 'rebuild:electron', '--cacheRoot', '../..'
    ], {
        cwd: new URL('../apps/electron/', import.meta.url),
        stdio: 'inherit'
    });
    if (rebuild.error) throw rebuild.error;
    process.exitCode = rebuild.status ?? 1;
}
