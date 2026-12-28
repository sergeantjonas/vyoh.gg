// Loaded before the api by `start.spec.ts`. It writes down every host that the
// api reaches for and lets none of them answer, as a service that hangs.
//
// Its clock stands still until the api listens, two seconds before a moment at
// which crons are due. A slow machine would otherwise pass that moment while the
// api still starts, and then no cron is due for as long as the test looks.
const net = require('node:net');

const START = Date.parse('2027-01-01T06:00:00+01:00') - 2_000;

const RealDate = Date;
let listeningSince;
const now = () => (listeningSince === undefined ? START : START + RealDate.now() - listeningSince);
globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(now());
    else super(...args);
  }
  static now() {
    return now();
  }
};

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  this.once('listening', () => {
    listeningSince ??= RealDate.now();
  });
  return listen.apply(this, args);
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const [first] = Array.isArray(args[0]) ? args[0] : args;
  const host = typeof first === 'object' ? (first.host ?? 'localhost') : args[1];
  if (host === '127.0.0.1' || host === 'localhost') return connect.apply(this, args);
  process.stdout.write(`called ${host}\n`);
  return this;
};
