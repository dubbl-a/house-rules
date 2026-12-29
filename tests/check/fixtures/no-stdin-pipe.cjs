// Loaded with `node --require`. Refuses a child with a stdin pipe, as Codex's Linux sandbox does
// (codex-cli 0.180.0: `spawnSync git EPERM`; with `input`, the child waited forever instead).
const cp = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');

const pipesStdin = (o = {}) => o.input !== undefined || !o.stdio || o.stdio === 'pipe' || o.stdio[0] === 'pipe';
const eperm = (cmd) => Object.assign(new Error(`spawnSync ${cmd} EPERM`), { code: 'EPERM' });
const { spawnSync, execFileSync } = cp;
cp.spawnSync = (cmd, args, opts) => (pipesStdin(opts) ? { error: eperm(cmd), status: null, stdout: null, stderr: null } : spawnSync(cmd, args, opts));
cp.execFileSync = (cmd, args, opts) => { if (pipesStdin(opts)) throw eperm(cmd); return execFileSync(cmd, args, opts); };
syncBuiltinESMExports();
