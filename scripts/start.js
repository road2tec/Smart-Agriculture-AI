// Start all services in the background and open the dashboard. Run through start.bat.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { at, findMongod, findMosquitto, PID_FILE, portOpen, readEnv, VENV_PYTHON } from './common.js';

const fail = (text) => {
  console.error(`\n[START FAILED] ${text}`);
  process.exit(1);
};

if (!fs.existsSync(at('.env')) || !fs.existsSync(at('backend', 'node_modules')) || !fs.existsSync(at('frontend', 'node_modules')) || !fs.existsSync(VENV_PYTHON)) {
  fail('The project is not set up yet. Run setup.bat first.');
}
const env = readEnv();
const backendPort = Number(env.BACKEND_PORT || 5050);
const mqttPort = Number(env.MQTT_PORT || 1883);
const aiPort = Number(new URL(env.AI_SERVICE_URL || 'http://127.0.0.1:8765').port || 8765);
const FRONTEND_PORT = 5173;

fs.mkdirSync(at('logs'), { recursive: true });
fs.mkdirSync(at('.run'), { recursive: true });
const services = fs.existsSync(PID_FILE) ? JSON.parse(fs.readFileSync(PID_FILE, 'utf8')) : [];

function launch(name, command, args, cwd, marker, extraEnv = {}) {
  const log = fs.openSync(at('logs', `${name}.log`), 'w');
  const child = spawn(command, args, { cwd, detached: true, windowsHide: true, stdio: ['ignore', log, log], env: { ...process.env, ...extraEnv } });
  child.on('error', (error) => console.error(`${name}: ${error.message}`));
  child.unref();
  const entry = { name, pid: child.pid, marker };
  const index = services.findIndex((s) => s.name === name);
  if (index >= 0) services[index] = entry;
  else services.push(entry);
  fs.writeFileSync(PID_FILE, JSON.stringify(services, null, 2));
}

async function waitFor(name, check, seconds) {
  process.stdout.write(`Waiting for ${name}`);
  for (let i = 0; i < seconds; i += 1) {
    if (await check()) return console.log(' ready.');
    process.stdout.write('.');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(' not ready.');
  return fail(`${name} did not start. See the log files in the logs folder.`);
}

const httpOk = (url) => async () => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

// ---- Refuse to start if another program holds one of our ports ----
async function requireOwnOrFree(port, path, marker, remedy) {
  if (!(await portOpen(port))) return;
  const body = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(8000) }).then((r) => r.text()).catch(() => '');
  if (!body.includes(marker)) fail(`Port ${port} is already used by another program. ${remedy}`);
}
await requireOwnOrFree(aiPort, '/health', 'agriculture-ai', 'Close it, or change the port in AI_SERVICE_URL in the .env file.');
await requireOwnOrFree(backendPort, '/api/health', 'agriculture-backend', 'Close it, or change BACKEND_PORT in the .env file.');
await requireOwnOrFree(FRONTEND_PORT, '/', 'AgriSense', 'Close that program, then run start.bat again.');

// ---- MongoDB ----
if (!(await portOpen(27017))) {
  spawnSync('net', ['start', 'MongoDB'], { stdio: 'ignore' }); // works when run as administrator
  if (!(await portOpen(27017))) {
    const mongod = findMongod();
    if (!mongod) fail('MongoDB is not running and mongod.exe was not found.');
    fs.mkdirSync(at('.data', 'mongo'), { recursive: true });
    launch('mongodb', mongod, ['--dbpath', at('.data', 'mongo'), '--bind_ip', '127.0.0.1', '--port', '27017'], at(), 'mongod');
  }
  await waitFor('MongoDB', () => portOpen(27017), 30);
} else {
  console.log('MongoDB is running.');
}

// ---- MQTT broker ----
if (!(await portOpen(mqttPort))) {
  const mosquitto = findMosquitto();
  if (mosquitto && fs.existsSync(at('mqtt', 'passwd'))) {
    const config = fs.readFileSync(at('mqtt', 'mosquitto.conf'), 'utf8')
      .replace('{{PORT}}', String(mqttPort))
      .replace('{{PASSWORD_FILE}}', at('mqtt', 'passwd'));
    fs.writeFileSync(at('mqtt', 'mosquitto.generated.conf'), config);
    launch('broker', mosquitto, ['-c', at('mqtt', 'mosquitto.generated.conf')], at('mqtt'), 'mosquitto');
  } else {
    launch('broker', process.execPath, [at('backend', 'src', 'broker.js')], at('backend'), 'broker.js');
  }
  await waitFor('MQTT broker', () => portOpen(mqttPort), 15);
} else {
  console.log(`A broker already listens on port ${mqttPort}; using it.`);
  const netstat = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).stdout ?? '';
  if (!new RegExp(`(0\\.0\\.0\\.0|\\[::\\]):${mqttPort}\\s`).test(netstat)) {
    console.log(`  WARNING: it only accepts connections from this computer, so the ESP32 cannot reach it.
  Stop it (administrator prompt: net stop mosquitto), then run start.bat again.`);
  }
}

// ---- AI service, backend, frontend ----
if (!(await portOpen(aiPort))) {
  launch('ai-service', VENV_PYTHON, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(aiPort)], at('ai-service'), 'uvicorn');
}
if (!(await portOpen(backendPort))) {
  launch('backend', process.execPath, [at('backend', 'src', 'server.js')], at('backend'), 'server.js');
}
if (!(await portOpen(FRONTEND_PORT))) {
  launch('frontend', process.execPath, [at('frontend', 'node_modules', 'vite', 'bin', 'vite.js')], at('frontend'), 'vite', { BACKEND_URL: `http://127.0.0.1:${backendPort}` });
}

await waitFor('backend', httpOk(`http://127.0.0.1:${backendPort}/api/health`), 60);
await waitFor('website', httpOk(`http://127.0.0.1:${FRONTEND_PORT}/`), 60);
await waitFor('AI models (first load can take a minute)', async () => {
  try {
    const health = await (await fetch(`http://127.0.0.1:${aiPort}/health`, { signal: AbortSignal.timeout(2000) })).json();
    if (health.status === 'error') console.log(`\n  AI models failed to load: ${health.error}`);
    return true;
  } catch {
    return false;
  }
}, 180);

const url = `http://localhost:${FRONTEND_PORT}`;
console.log(`\nAll services are running. Dashboard: ${url}\nStop them with stop.bat.`);
if (!process.argv.includes('--no-browser')) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
