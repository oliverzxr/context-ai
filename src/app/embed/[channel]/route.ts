import { z } from "zod";
import { activeChannel, exactWebOrigin, webAccess } from "@/server/web-channel";

export const runtime = "nodejs";

const document = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ContextAI · Support chat</title><link rel="stylesheet" href="/contextai-chat.css"><script defer src="/contextai-chat.js"></script></head>
<body><main class="chat">
<header><span id="avatar" class="chat-avatar" aria-hidden="true">✧</span><div><strong id="agent">ContextAI</strong><p id="company"></p></div>
<button id="close" type="button" aria-label="Close chat">×</button></header>
<div id="transcript" class="transcript" role="log" aria-live="polite" aria-label="Messages" tabindex="0"></div>
<div id="suggestions" class="suggestions"></div>
<p id="status" class="chat-status" role="status"></p>
<form id="message-form" hidden><label id="message-label" for="message">Your message</label>
<div><input id="message" maxlength="1500" required autocomplete="off"><button type="submit" id="send">Send</button></div>
<button id="human" type="button">Talk to a person</button></form>
</main></body></html>`;

export async function GET(request: Request, context: { params: Promise<{ channel: string }> }) {
  const { channel } = await context.params;
  if (z.uuid().safeParse(channel).success) {
    try {
      const { db, workspace } = await webAccess(request);
      const record = await activeChannel(db.query, channel, workspace);
      const origins = record.origins.filter(exactWebOrigin);
      const html = workspace ? document.replace('<html lang="en">', '<html lang="en" data-private-preview="true">') : document;
      if (origins.length) return new Response(html, { headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors ${origins.join(" ")}; base-uri 'none'; form-action 'none'`,
      } });
    } catch { /* Fail closed when the channel or database is unavailable. */ }
  }
  return new Response("Chat unavailable.", { status: 404, headers: { "Cache-Control": "no-store", "Content-Security-Policy": "frame-ancestors 'none'" } });
}
