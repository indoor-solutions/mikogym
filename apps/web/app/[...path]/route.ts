// Next serves files in public/ before this route, so only non-file paths arrive here. Mirrors the upstream
// nginx `try_files ... @root` (vendor/opengym/web/nginx.conf.template:164-176): the SPA derives its API base
// from location.pathname, so any other path goes back to `/` with the query string kept (CA-053).
export function GET(request: Request): Response {
  const { search } = new URL(request.url);
  return new Response(null, { status: 302, headers: { location: `/${search}` } });
}
