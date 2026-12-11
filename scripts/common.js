// Shared helpers for setup / start / stop. Uses only Node built-ins.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const at = (...parts) => path.join(ROOT, ...parts);
export const VENV_PYTHON = at('ai-service', '.venv', 'Scripts', 'python.exe');
export const PID_FILE = at('.run', 'services.json');

export function readEnv() {
  const values = {};
  if (!fs.existsSync(at('.env'))) return values;
  for (const line of fs.readFileSync(at('.env'), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

export function portOpen(port, host = '127.0.0.1', timeout = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (result) => { socket.destroy(); resolve(result); };
    socket.setTimeout(timeout, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Find an executable on PATH or in the usual Windows install folders. */
export function findExecutable(name, folders = []) {
  const found = spawnSync('where', [name], { encoding: 'utf8' });
  if (found.status === 0) return found.stdout.split(/\r?\n/)[0].trim();
  return folders.map((folder) => path.join(folder, `${name}.exe`)).find((file) => fs.existsSync(file)) ?? null;
}

const programFiles = process.env.ProgramFiles || 'C:\\Program Files';

export const findMosquitto = (name = 'mosquitto') => findExecutable(name, [path.join(programFiles, 'mosquitto')]);

export function findMongod() {
  const base = path.join(programFiles, 'MongoDB', 'Server');
  const folders = fs.existsSync(base) ? fs.readdirSync(base).sort((a, b) => Number(b) - Number(a)).map((v) => path.join(base, v, 'bin')) : [];
  return findExecutable('mongod', folders);
}

export function commandLine(pid) {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}
