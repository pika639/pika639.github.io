// Redirect helper: /r?u=<encoded reddit url>
// Lets iOS open Reddit links in the in-app browser instead of jumping
// to the Reddit app via Universal Links (redirects don't trigger them).
export async function onRequest({ request }) {
  const u = new URL(request.url).searchParams.get("u") || "";
  let target;
  try {
    target = new URL(u);
  } catch {
    return new Response("bad url", { status: 400 });
  }
  if (target.protocol !== "https:" || !/(^|\.)reddit\.com$/.test(target.hostname)) {
    return new Response("only reddit.com", { status: 400 });
  }
  return Response.redirect(target.toString(), 302);
}
