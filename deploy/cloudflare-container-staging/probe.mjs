const hold = {
  runtimeMode: 'HOLD',
  databaseConnected: false,
  authoritativeCommandsEnabled: false,
  clockEnabled: false,
};

export function classifyProbe(request) {
  const url = new URL(request.url);
  if (url.search || (url.pathname !== '/healthz' && url.pathname !== '/readyz'))
    return { status: 404 };
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return { status: 405 };
  return { path: url.pathname };
}

export function respondProbe(request, status, transport = 'not-checked') {
  return new Response(
    request.method === 'HEAD' ? null : JSON.stringify({ ...hold, transport }),
    {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'private, no-store',
        'x-world-runtime-mode': 'HOLD',
        ...(status === 405 ? { allow: 'GET, HEAD' } : {}),
      },
    },
  );
}

export async function handleStagingContainerProbe(request, checkTransport) {
  const match = classifyProbe(request);
  if (!match.path) return respondProbe(request, match.status);
  // A reachable container is transport-only; it cannot make /readyz succeed.
  const alive = await Promise.resolve()
    .then(checkTransport)
    .catch(() => false);
  return respondProbe(
    request,
    alive === true && match.path === '/healthz' ? 200 : 503,
    alive === true ? 'container-reachable' : 'container-unavailable',
  );
}
