// Built-in MQTT broker (Aedes), used only when Mosquitto is not installed.
import net from 'node:net';
import crypto from 'node:crypto';
import { Aedes } from 'aedes';
import { env } from './config/env.js';

if (!env.mqttUsername || !env.mqttPassword) {
  console.error('MQTT_USERNAME / MQTT_PASSWORD are not set. Run setup.bat first.');
  process.exit(1);
}

const digest = (value) => crypto.createHash('sha256').update(value).digest();
const expected = digest(`${env.mqttUsername}\n${env.mqttPassword}`);

const broker = await Aedes.createBroker();
broker.authenticate = (client, username, password, done) => {
  const ok = crypto.timingSafeEqual(digest(`${username ?? ''}\n${password?.toString() ?? ''}`), expected);
  done(ok ? null : Object.assign(new Error('Bad credentials'), { returnCode: 4 }), ok);
};
// Only this project's topic tree may be used.
broker.authorizePublish = (client, packet, done) => done(packet.topic.startsWith('agriculture/') ? null : new Error('Topic not allowed'));

const server = net.createServer(broker.handle);
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${env.mqttPort} is already in use (another broker is running).` : error.message);
  process.exit(1);
});
server.listen(env.mqttPort, '0.0.0.0', () => console.log(`[broker] MQTT listening on port ${env.mqttPort}`));
