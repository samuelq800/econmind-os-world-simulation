import { createServer } from 'node:http';
import { SEASON1_CONFIRMED_COUNTRY_PATH } from '../apps/world-api/dist/integration/season1-confirmed-country-route.js';
import {
  createRegisteredSeason1CountryRoute,
  readSeason1NodeRoutes,
} from '../apps/world-api/dist/integration/season1-registered-navigation.js';

const { season1MyTeam, season1ConfirmedCountry } = readSeason1NodeRoutes(
  process.env,
);
if (!season1ConfirmedCountry || !season1MyTeam)
  throw Error('SEASON1_COUNTRY_READ_EXPLICIT_ENABLE_REQUIRED');

const port = Number(process.env.WORLD_API_PORT ?? 4101);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('INVALID_WORLD_API_PORT');

const issuer = season1MyTeam.origin + '/auth/v1';
const route = createRegisteredSeason1CountryRoute(season1MyTeam, {
  auth: {
    projectRef: season1MyTeam.projectRef,
    expectedIssuer: issuer,
    jwksUrl: issuer + '/.well-known/jwks.json',
    audience: 'authenticated',
  },
  routeOptions: { allowedOrigins: ['https://econmind.group'] },
});

const server = createServer((request, response) => {
  if (request.url?.split('?', 1)[0] === SEASON1_CONFIRMED_COUNTRY_PATH) {
    void route(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else
        response.writeHead(503, { 'cache-control': 'private, no-store' }).end();
    });
    return;
  }
  request.resume();
  response.writeHead(404, { 'cache-control': 'private, no-store' }).end();
});

server.listen(port, '127.0.0.1');
