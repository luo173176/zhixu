import { spawn } from 'node:child_process';

const child = spawn('npx', ['vitest', 'run', '--config', 'vitest.real.config.ts'], {
  stdio: 'inherit',
  shell: true,
});
child.on('exit', (code) => process.exit(code ?? 1));
