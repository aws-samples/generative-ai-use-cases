import * as fs from 'fs';
import * as path from 'path';
import {
  SPA_STATIC_DIRS,
  spaRoutingFunctionCode,
} from '../../lib/utils/spa-routing';

type Request = { uri: string };
const handler = new Function(
  `${spaRoutingFunctionCode}; return handler;`
)() as (event: { request: Request }) => Request;
const routed = (uri: string) => handler({ request: { uri } }).uri;

describe('SPA routing function', () => {
  it('serves index.html for the pages of the app', () => {
    for (const uri of [
      '/',
      '/chat',
      '/chat/2f1d6c8e-0000-4000-8000-000000000000',
      '/use-case-builder/execute/abc',
      // A page whose last part has a dot is still a page
      '/agent/my.agent',
    ]) {
      expect(routed(uri)).toBe('/index.html');
    }
  });

  it('leaves the static files as they are', () => {
    for (const uri of [
      '/index.html',
      '/sw.js',
      '/maintenance.json',
      '/favicon.svg',
      '/assets/index-abc123.js',
      '/images/aws.svg',
      '/locales/translation/ja.yaml',
      '/geojson/world-countries.geojson',
    ]) {
      expect(routed(uri)).toBe(uri);
    }
  });

  it('knows every folder of packages/web/public', () => {
    const publicDir = path.join(__dirname, '../../../web/public');
    const dirs = fs
      .readdirSync(publicDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(dirs.length).toBeGreaterThan(0);
    for (const dir of dirs) {
      expect(SPA_STATIC_DIRS).toContain(dir);
    }
  });
});
