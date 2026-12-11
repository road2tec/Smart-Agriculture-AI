// Stop only the processes start.bat launched. Run through stop.bat.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { at, commandLine, PID_FILE } from './common.js';

if (!fs.existsSync(PID_FILE)) {
  console.log('Nothing to stop: no services were started by start.bat.');
  process.exit(0);
}

const services = JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
// Stop the web tier first, the database and broker last.
const order = ['frontend', 'backend', 'ai-service', 'broker', 'mongodb'];
services.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));

for (const { name, pid, marker } of services) {
  // A PID can be reused by Windows, so check it is still our process.
  if (!commandLine(pid).includes(marker)) {
    console.log(`${name}: not running.`);
    continue;
  }
  if (name === 'mongodb') {
    // Ask mongod to shut down cleanly before falling back to taskkill.
    spawnSync(process.execPath, ['--input-type=module', '-e', "import m from 'mongoose'; await m.connect('mongodb://127.0.0.1:27017/admin'); await m.connection.db.admin().command({shutdown:1}).catch(()=>{}); process.exit(0);"], { cwd: at('backend'), timeout: 15_000 });
    if (!commandLine(pid).includes(marker)) {
      console.log('mongodb: stopped.');
      continue;
    }
  }
  const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { encoding: 'utf8' });
  console.log(`${name}: ${result.status === 0 ? 'stopped' : `could not stop (${result.stderr.trim()})`}.`);
}
fs.rmSync(PID_FILE, { force: true });
