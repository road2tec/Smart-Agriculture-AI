// One-time (and safely repeatable) installation. Run through setup.bat.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { at, findMongod, findMosquitto, portOpen, readEnv, VENV_PYTHON } from './common.js';

const step = (text) => console.log(`\n=== ${text}`);
const fail = (text) => {
  console.error(`\n[SETUP FAILED] ${text}`);
  process.exit(1);
};

function run(command, args, cwd = at(), shell = false) {
  const options = { cwd, stdio: 'inherit', shell };
  // npm is a .cmd file and needs a shell; Node expects one command string in that case (fixed arguments only).
  const result = shell ? spawnSync([command, ...args].join(' '), options) : spawnSync(command, args, options);
  if (result.status !== 0) fail(`Command failed: ${command} ${args.join(' ')}`);
}

function findPython() {
  const candidates = [['py', ['-3.12']], ['py', ['-3.13']], ['python', []]];
  for (const [command, prefix] of candidates) {
    const result = spawnSync(command, [...prefix, '-c', 'import sys,struct;print(sys.version_info[0], sys.version_info[1], struct.calcsize("P")*8)'], { encoding: 'utf8' });
    if (result.status !== 0) continue;
    const [major, minor, bits] = result.stdout.trim().split(' ').map(Number);
    if (major === 3 && (minor === 12 || minor === 13) && bits === 64) return [command, prefix];
  }
  return fail('Python 3.12 (64-bit) is required. Install it from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then run setup.bat again.');
}

function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => !/vethernet|virtual|vmware|wsl|loopback|bluetooth/i.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254'))
    .map((a) => a.address);
}

step('Checking required software');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 19)) fail(`Node.js 22.19 or newer is required (found ${process.versions.node}). Get the LTS from https://nodejs.org/`);
console.log(`Node.js ${process.versions.node}`);
const [python, pythonArgs] = findPython();
console.log(`Python: ${python} ${pythonArgs.join(' ')}`);
const mongod = findMongod();
if (!mongod && !(await portOpen(27017))) fail('MongoDB Community Server is not installed. Install it from https://www.mongodb.com/try/download/community (keep "Install as a Service"), then run setup.bat again.');
console.log('MongoDB found');
const mosquitto = findMosquitto();
console.log(mosquitto ? `Mosquitto: ${mosquitto}` : 'Mosquitto not found: the built-in MQTT broker will be used.\n  To use Mosquitto instead: winget install EclipseFoundation.Mosquitto  (then run setup.bat again)');

step('Environment configuration');
if (!fs.existsSync(at('.env'))) {
  const content = fs.readFileSync(at('.env.example'), 'utf8')
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`)
    .replace(/^MQTT_PASSWORD=[ \t]*(?=\r?$)/m, `MQTT_PASSWORD=${crypto.randomBytes(12).toString('hex')}`);
  fs.writeFileSync(at('.env'), content);
  console.log('Created .env with new random secrets.');
} else {
  console.log('.env already exists (kept).');
}
const env = readEnv();
for (const name of ['uploads', 'logs', '.run']) fs.mkdirSync(at(name), { recursive: true });

const addresses = lanAddresses();
const ip = addresses[0] ?? '192.168.1.100';
for (const sketch of ['main-controller', 'esp32-camera', 'hardware-tests/mqtt_test']) {
  const target = at('esp32-firmware', sketch, 'secrets.h');
  if (fs.existsSync(target)) continue;
  const content = fs.readFileSync(at('esp32-firmware', sketch, 'secrets.example.h'), 'utf8')
    .replace(/(#define MQTT_HOST )"(?!auto")[^"]*"/, `$1"${ip}"`)
    .replace(/(#define MQTT_PORT )\d+/, `$1${env.MQTT_PORT || 1883}`)
    .replace(/(#define MQTT_USERNAME )"[^"]*"/, `$1"${env.MQTT_USERNAME}"`)
    .replace(/(#define MQTT_PASSWORD )"[^"]*"/, `$1"${env.MQTT_PASSWORD}"`)
    .replace('// Copy to secrets.h and fill in. setup.bat creates secrets.h with the MQTT values already set.', '// Created by setup.bat. Fill in your Wi-Fi name and password.');
  fs.writeFileSync(target, content);
  console.log(`Created esp32-firmware/${sketch}/secrets.h`);
}

step('Installing backend dependencies');
run('npm', ['ci', '--no-fund', '--no-audit'], at('backend'), true);
step('Installing frontend dependencies');
run('npm', ['ci', '--no-fund', '--no-audit'], at('frontend'), true);

step('Creating the Python environment (first time downloads about 600 MB)');
if (!fs.existsSync(VENV_PYTHON)) run(python, [...pythonArgs, '-m', 'venv', at('ai-service', '.venv')]);
run(VENV_PYTHON, ['-m', 'pip', 'install', '--upgrade', 'pip', '--quiet']);
run(VENV_PYTHON, ['-m', 'pip', 'install', '-r', at('ai-service', 'requirements.txt')]);

step('Downloading and verifying AI model weights (CLIP is about 600 MB)');
run(VENV_PYTHON, [at('ai-service', 'download_models.py')]);

if (mosquitto) {
  step('Configuring Mosquitto');
  const passwd = findMosquitto('mosquitto_passwd');
  if (passwd) run(passwd, ['-b', '-c', at('mqtt', 'passwd'), env.MQTT_USERNAME, env.MQTT_PASSWORD]);
  else console.log('mosquitto_passwd not found; the built-in broker will be used.');
}

step('Starting MongoDB check and creating collections');
if (!(await portOpen(Number(new URL(env.MONGODB_URI.replace('mongodb://', 'http://')).port || 27017)))) {
  console.log('MongoDB is not running yet; trying to start the Windows service...');
  spawnSync('net', ['start', 'MongoDB'], { stdio: 'inherit' });
}
if (await portOpen(27017)) run(process.execPath, [at('backend', 'src', 'init-db.js')]);
else console.log('MongoDB is not running. start.bat will start a local instance and the app creates collections itself.');

step('Checking the MQTT port');
console.log((await portOpen(Number(env.MQTT_PORT || 1883)))
  ? 'Something already listens on the MQTT port. If it is the default Mosquitto service, run (as administrator): net stop mosquitto'
  : 'MQTT port is free; start.bat will start the broker.');

console.log(`\nSetup complete. Run start.bat.
Laptop IP address for the ESP32: ${addresses.join(' or ') || 'not detected (run ipconfig)'}
Before flashing, put your Wi-Fi name and password into the secrets.h files.`);
