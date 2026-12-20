/**
 * Local stand-in for the Judge.me backends (api.judge.me, cdnwidget.judge.me, tracking.aws.judge.me): the review
 * widgets are rendered by Judge.me's own scripts from the review data embedded in each page (public/extensions copy,
 * pointed here by scripts/prepare.py). Tracking events are accepted and dropped; API reads answer empty, so nothing
 * is ever sent to Judge.me.
 */
async function handle(request: Request) {
  if (request.method !== "GET") return new Response(null, { status: 204 });
  return new Response("{}", { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
