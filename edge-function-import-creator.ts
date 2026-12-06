// Supabase Edge Function: import-creator
// Finds a YouTube creator's latest videos (from YouTube's public RSS feed) and adds them to the app.
// Needs the master password. Turn OFF "Verify JWT" for this function (the master password protects it).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const rpc = (fn: string, args: Record<string, unknown>) =>
  fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const pw = String(body.pw ?? "");
    const channel = String(body.channel ?? "").trim();
    let name = String(body.name ?? "").trim();

    const auth = await rpc("admin_login", { pw });
    if (!auth.ok) return json({ error: "Wrong master password" }, 401);

    let cid = (channel.match(/UC[\w-]{22}/) || [])[0];
    if (!cid) {
      let u = channel;
      if (u.startsWith("@")) u = "https://www.youtube.com/" + u;
      if (!/^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(u)) {
        return json({ error: "Paste a youtube.com channel link, a video link, or an @handle" }, 400);
      }
      const page = await (await fetch(u, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" },
        signal: AbortSignal.timeout(10000),
      })).text();
      cid = (page.match(/"channelId":"(UC[\w-]{22})"/) || page.match(/channel_id=(UC[\w-]{22})/) ||
        page.match(/"externalId":"(UC[\w-]{22})"/) || [])[1];
      if (!cid) return json({ error: "Could not find that channel. Try the channel's own page link, or its /channel/UC… link." }, 404);
    }

    const feed = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(10000),
    })).text();
    const items = [...feed.matchAll(
      /<entry>[\s\S]*?<yt:videoId>([\w-]{11})<\/yt:videoId>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<published>([\s\S]*?)<\/published>[\s\S]*?<\/entry>/g,
    )].map((m) => ({ id: m[1], title: decode(m[2]).slice(0, 150), published: m[3].slice(0, 10) }));
    if (!items.length) return json({ error: "No videos found for that channel" }, 404);

    if (!name) name = decode((feed.match(/<author>\s*<name>([\s\S]*?)<\/name>/) || [])[1] || "YouTube creator");
    const r = await rpc("admin_import_videos", {
      pw, cname: name, cid, curl: channel.slice(0, 300), items,
    });
    const out = await r.json();
    if (!r.ok) return json({ error: out.message || "Import failed" }, 400);
    return json({ ...out, name });
  } catch (e) {
    return json({ error: "Import failed: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
