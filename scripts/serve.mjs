import http from 'node:http';
import next from 'next';

if (!process.send) throw Error('Launch through npm run demo or the test runner.');
process.on('disconnect', () => process.exit(0));
const app = next({dev: false, dir: process.cwd()});
await app.prepare();
const server = http.createServer(app.getRequestHandler());
server.once('error', (error) => {
  process.send({listenError: error.code || error.message}, () => process.exit(1));
});
server.listen(0, '127.0.0.1', () => process.send(server.address().port));
