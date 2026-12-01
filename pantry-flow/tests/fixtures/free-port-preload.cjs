// Preloaded into a proxy child that runs without PANTRY_PROXY_PORT: it listens on a free port, not
// 54329, and spawn only records its arguments, so the real fixture never runs against a local stack.
const net = require('node:net');
const fs = require('node:fs');
const childProcess = require('node:child_process');
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (port, ...rest) { return listen.call(this, port === 54329 ? 0 : port, ...rest); };
childProcess.spawn = (_command, args) => {
  fs.writeFileSync(process.env.PROXY_TEST_SPAWN_LOG, JSON.stringify(args));
  const child = new (require('node:events'))();
  setImmediate(() => child.emit('exit', 0));
  return child;
};
