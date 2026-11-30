// Development: API server (auto-reload) + dashboard (Vite, hot reload) in one terminal.
//   Dashboard  http://localhost:5173   (Vite proxies /api and /media to the API)
//   Sites      http://<address>.localhost:8080
import { spawn } from 'node:child_process';

const env = {
  ...process.env,
  APP_URL: process.env.APP_URL || 'http://localhost:5173',
  PORT: process.env.PORT || '8080',
  SITES_DOMAIN: process.env.SITES_DOMAIN || 'localhost',
  SITES_PORT: process.env.SITES_PORT ?? '8080',
  SCRYPT_LOG_N: process.env.SCRYPT_LOG_N || '15',
};

const run = (name, args) => {
  const p = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  p.on('exit', (code) => {
    console.log(`[${name}] exited with ${code}`);
    for (const q of procs) if (q !== p) q.kill();
    process.exit(code ?? 0);
  });
  return p;
};

const procs = [run('api', ['run', 'dev', '-w', '@aiw/server']), run('web', ['run', 'dev', '-w', '@aiw/web'])];
process.on('SIGINT', () => procs.forEach((p) => p.kill('SIGINT')));
