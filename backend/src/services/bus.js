// Real-time fan-out to the dashboard. server.js attaches the Socket.IO instance.
let io = null;

export function attach(instance) {
  io = instance;
}

export function emit(event, payload) {
  io?.emit(event, payload);
}
