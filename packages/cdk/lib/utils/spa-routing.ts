// Folders of static files in the web bucket: Vite's build output (assets) and
// the folders of packages/web/public. Files at the top level have a dot in
// their name (index.html, sw.js, maintenance.json, ...).
export const SPA_STATIC_DIRS = ['assets', 'images', 'locales', 'geojson'];

// CloudFront Function (viewer request) for the single-page app. A path that is
// not a static file is a page of the app, so it is served index.html. Other
// paths go to S3 as they are, so a missing file stays a 403 instead of
// index.html with 200, and so does a request that WAF blocks (#1198).
export const spaRoutingFunctionCode = `var STATIC_DIRS = ${JSON.stringify(SPA_STATIC_DIRS)};
function handler(event) {
  var request = event.request;
  var first = request.uri.split('/')[1] || '';
  if (first.indexOf('.') === -1 && STATIC_DIRS.indexOf(first) === -1) {
    request.uri = '/index.html';
  }
  return request;
}
`;
