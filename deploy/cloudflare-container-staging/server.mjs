import { createServer } from 'node:http';

createServer((req, res) => {
  const status =
    req.url !== '/healthz'
      ? 404
      : req.method !== 'GET' && req.method !== 'HEAD'
        ? 405
        : 200;
  res.writeHead(status, {
    'cache-control': 'no-store',
    ...(status === 200 ? { 'x-econmind-probe': 'staging-hold-v1' } : {}),
  });
  res.end();
}).listen(4101, '0.0.0.0');
