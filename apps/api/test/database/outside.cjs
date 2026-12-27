// Loaded before the api by `start.spec.ts`. It writes down every host that the
// api reaches for and lets none of them answer, as a service that hangs. And it
// sets the clock to eight seconds before a moment at which crons are due.
const net = require("node:net");

const DUE = Date.parse("2027-01-01T06:00:00+01:00");

const RealDate = Date;
const shift = DUE - 8_000 - RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + shift);
    else super(...args);
  }
  static now() {
    return RealDate.now() + shift;
  }
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const [first] = Array.isArray(args[0]) ? args[0] : args;
  const host = typeof first === "object" ? (first.host ?? "localhost") : args[1];
  if (host === "127.0.0.1" || host === "localhost") return connect.apply(this, args);
  process.stdout.write(`called ${host}\n`);
  return this;
};
