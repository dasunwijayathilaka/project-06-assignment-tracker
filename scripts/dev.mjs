import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function packageCli(name) {
  const folder = resolve(root, 'node_modules', name);
  const pkg = JSON.parse(
    readFileSync(resolve(folder, 'package.json'), 'utf8')
  );
  const entry = typeof pkg.bin === 'string'
    ? pkg.bin
    : pkg.bin?.[name];

  if (!entry) {
    throw new Error(`Missing local CLI: ${name}`);
  }

  return resolve(folder, entry);
}

const procs = [
  spawn(process.execPath, [packageCli('tsx'), 'watch', 'server/index.ts'], { cwd: root, stdio: 'inherit' }),
  spawn(process.execPath, [packageCli('vite')], { cwd: root, stdio: 'inherit' })
];
const stop = () => { for (const p of procs) { try { p.kill('SIGTERM'); } catch {} } process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code !== 0 && code !== null) { stop(); process.exitCode = code; } });
