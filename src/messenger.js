// src/messenger.js
//
// Facebook Messenger webhook transport (2026-11-16) — core loop only:
// webhook intake + dictionary search + voice. Learn, exams, certificates
// and get-code are NOT built here; they come later.
//
// This module knows nothing about the Telegram bot's internals: it verifies
// Meta's signature, shapes Messenger payloads, and calls the Send API. The
// search plan (which record, which card, which voice) is injected by
// src/index.js as `planFor` callbacks, so this file stays independently
// testable and imports nothing from index.js (no import cycle).
//
// Rules carried over from the WhatsApp port (hard-won, do not re-litigate):
// - Quick replies are a supplement only: the full text list is always sent.
// - Text goes first, voice second, as two separate messages: an audio
//   message cannot carry the word card. The voice goes out ONCE, as one
//   OGG with the word repeated 3× inside (700ms gaps — Telegram's rule,
//   via ogg-repeat.js); the user hears 3 separate voice messages as a bug,
//   so the transport never sends the voice more than once per turn.
// - A list's quick replies live on the Page's LATEST message, so the list
//   (with its quick replies) is always the last message of its turn:
//   nothing is ever sent after a list in the same turn.
// - Secrets (App Secret, Page Token, verify token) are never logged.

import { repeatSingleWordOgg } from "./ogg-repeat.js";

export const MESSENGER_SEND_URL = "https://graph.facebook.com/v21.0/me/messages";
export const MESSENGER_GRAPH_BASE_URL = "https://graph.facebook.com/v21.0";
export const MESSENGER_PICK_PREFIX = "pick|";
export const MESSENGER_QUICK_REPLY_MAX = 13; // Meta's limit per message
export const MESSENGER_QUICK_REPLY_TITLE_MAX = 20; // Meta's limit, in characters
// Telegram plays the word 3× with 700ms gaps inside ONE repeated OGG;
// Messenger does the same: the voice file is fetched, repeated into one
// OGG and uploaded once. The repeats below are the repeats INSIDE that
// one file — the transport sends exactly one audio message per turn.
export const MESSENGER_VOICE_REPEATS = 3;
export const MESSENGER_VOICE_REPEAT_GAP_MS = 700;
// Welcome how-to voice note (10 Dec 2026, user order): the 42s
// Egyptian-Arabic how-to note (ElevenLabs Sattar voice) a brand-new
// user hears on their very first message, BEFORE any other reply.
// R2 key `welcome-voice.ogg` in bucket `coptic-lessons` (public URL
// below); re-uploading a new take to the same key needs no code
// change. v4 take 2 is live (41.5s, 172,721 bytes — the dictionary
// name is pronounced «كيمي», Kimi); the v3 takes are STALE (they say
// «خيمي») — do not use them. Sent once, as-is (repeats=1: the
// narration is never repeated inside the file, unlike a word voice).
export const WELCOME_VOICE_URL = "https://pub-e39b5be260724e0ea1bbf6a7db089987.r2.dev/welcome-voice.ogg";
// Welcome how-to video (11 Dec 2026, user order, phase 2 of the
// welcome-video project): the approved v2 how-to video a brand-new
// user watches on their VERY FIRST message, AFTER the welcome voice
// and BEFORE the name prompt (voice → video → name prompt). Same
// public R2 bucket as the voice; Meta fetches it by URL (the
// lesson-video send path), so the Worker never downloads it.
// 720x1280, 100.64s. Sent once, alongside the voice, only when the
// plan carries welcomeVideoUrl (tagged by withWelcomeVoice in
// src/index.js, same gating as the voice).
export const HOWTO_VIDEO_URL = "https://pub-e39b5be260724e0ea1bbf6a7db089987.r2.dev/howto-video.mp4";
// A send slower than this gets ONE warn line (diagnosis, not noise): the
// user reports the voice arriving very late, and a slow audio send is
// Meta fetching the file from GitHub raw on every send.
export const MESSENGER_SLOW_SEND_MS = 3000;

// -----------------------------------------------------------------------------
// Signature verification (X-Hub-Signature-256)
// -----------------------------------------------------------------------------

async function hmacSha256Hex(secret, data) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

// True only when `signatureHeader` ("sha256=<hex>") is the HMAC-SHA256 of
// `rawBody` under `appSecret`. False for a missing/malformed header or
// secret — the caller 403s on false.
export async function verifyMessengerSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret || typeof signatureHeader !== "string") return false;
  const match = /^sha256=([0-9a-fA-F]{64})$/u.exec(signatureHeader.trim());
  if (!match) return false;
  let expected;
  try {
    expected = await hmacSha256Hex(appSecret, rawBody);
  } catch {
    return false;
  }
  return timingSafeEqualHex(expected, match[1].toLowerCase());
}

// -----------------------------------------------------------------------------
// Payload shaping
// -----------------------------------------------------------------------------

// The Telegram word card is HTML (<b>Label:</b> value). Messenger takes
// plain text and renders NO markup: a * would show literally around the
// word, so bold is dropped entirely — labels stay plain, no asterisks
// anywhere in the output.
export function plainTextCard(html) {
  return String(html ?? "")
    .replace(/<b>(.*?)<\/b>/gu, "$1")
    .replace(/<[^>]*>/gu, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

// Meta caps a quick-reply title at 20 characters. Truncate by code point
// (not UTF-16 unit) so a Coptic or emoji title is never split mid-character.
export function truncateQuickReplyTitle(title) {
  const chars = Array.from(String(title ?? "").trim());
  return chars.length <= MESSENGER_QUICK_REPLY_TITLE_MAX
    ? chars.join("")
    : chars.slice(0, MESSENGER_QUICK_REPLY_TITLE_MAX).join("");
}

// items: [{ title, payload }]. Caps at 13 replies (Meta's limit); empty
// titles/payloads are dropped. Payloads are the caller's responsibility to
// keep under Meta's 1000-character limit ("pick|<index>" is a few chars).
export function buildQuickReplies(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && String(item.title ?? "").trim() && String(item.payload ?? ""))
    .slice(0, MESSENGER_QUICK_REPLY_MAX)
    .map((item) => ({
      content_type: "text",
      title: truncateQuickReplyTitle(item.title),
      payload: String(item.payload),
    }));
}

export function messengerTextMessage(text, quickReplies = []) {
  const message = { text: String(text ?? "") };
  if (Array.isArray(quickReplies) && quickReplies.length) {
    message.quick_replies = quickReplies;
  }
  return message;
}

// Audio is sent by public URL (the prebuilt file on the GitHub `audio`
// branch); is_reusable lets Meta cache it instead of re-fetching per user.
export function messengerAudioMessage(audioUrl) {
  return {
    attachment: {
      type: "audio",
      payload: { url: String(audioUrl), is_reusable: true },
    },
  };
}

// Generic media attachment by public URL (lesson photo/video from R2):
// the same shape as the audio message, with the caller's attachment type.
export function messengerAttachmentMessage(type, url) {
  const safeType = ["image", "video", "audio"].includes(type) ? type : "image";
  return {
    attachment: {
      type: safeType,
      payload: { url: String(url), is_reusable: true },
    },
  };
}

// -----------------------------------------------------------------------------
// Send API
// -----------------------------------------------------------------------------

// POST https://graph.facebook.com/v21.0/me/messages with the Page token.
// Returns { ok, messageId, attachmentId } on success, { ok: false, error }
// otherwise. attachmentId is Meta's reusable id for the sent asset (only
// present when the send used is_reusable); the caller reuses it so Meta
// does not re-fetch the file. The token is never logged; failures log only
// the HTTP status and Meta's error message (which contains no secret).
// A send slower than MESSENGER_SLOW_SEND_MS logs one warn line with its
// duration — the voice-delay diagnostic — and nothing else.
export async function sendMessengerMessage(env, recipientId, message, fetchImpl = globalThis.fetch) {
  const token = env?.MESSENGER_PAGE_TOKEN;
  if (!token) return { ok: false, error: "missing-page-token" };
  let response;
  const started = Date.now();
  try {
    response = await fetchImpl(MESSENGER_SEND_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        recipient: { id: String(recipientId) },
        message,
        messaging_type: "RESPONSE",
      }),
    });
  } catch (error) {
    console.error("Messenger send failed (network)", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "network" };
  }
  let result = null;
  try {
    result = await response.json();
  } catch {
    /* Meta answers JSON; a non-JSON body is a failure */
  }
  if (!response.ok || !result?.message_id) {
    console.error("Messenger send failed", response.status, result?.error?.message ?? "unknown");
    return { ok: false, error: result?.error?.message ?? `http-${response.status}` };
  }
  const elapsedMs = Date.now() - started;
  if (elapsedMs > MESSENGER_SLOW_SEND_MS) {
    console.warn(`Messenger slow send (${elapsedMs}ms, ${message?.attachment?.type ?? "text"})`);
  }
  return { ok: true, messageId: result.message_id, attachmentId: result.attachment_id ?? null, recipientId: result.recipient_id ?? String(recipientId) };
}

// Typing indicator ("يكتب..."): POST sender_action typing_on / typing_off
// to the same Send API endpoint. The user sees "typing..." while the plan
// is computed (dictionary search, Sheets lookups) — Telegram shows it,
// Messenger must too. A missing token or a failed send never blocks the
// reply: the indicator is best effort, the message is the contract. Meta
// answers a sender action with { recipient_id } and no message_id.
export async function sendMessengerSenderAction(env, recipientId, action, fetchImpl = globalThis.fetch) {
  const token = env?.MESSENGER_PAGE_TOKEN;
  if (!token) return { ok: false, error: "missing-page-token" };
  let response;
  try {
    response = await fetchImpl(MESSENGER_SEND_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        recipient: { id: String(recipientId) },
        sender_action: action,
        messaging_type: "RESPONSE",
      }),
    });
  } catch (error) {
    console.error("Messenger sender action failed (network)", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "network" };
  }
  let result = null;
  try {
    result = await response.json();
  } catch {
    /* Meta answers JSON; a non-JSON body is a failure */
  }
  if (!response.ok || !result?.recipient_id) {
    console.error("Messenger sender action failed", response.status, result?.error?.message ?? "unknown");
    return { ok: false, error: result?.error?.message ?? `http-${response.status}` };
  }
  return { ok: true, recipientId: result.recipient_id };
}

// React to a user's message with a ❤️ (LOVE): POST the Messenger
// "Message Reactions" edge, /{message-id}/reactions, with the Page token.
// The Page reacts as itself on the user's message — no new message is
// sent, so this costs 0 Botcake messages and 0 Worker requests beyond
// this one direct Graph call. Best-effort only, like the typing
// indicator: a missing token, a missing message id, or a failed call
// never blocks or breaks the reply; failures log one line (status +
// Meta's message) and return { ok: false }. The reaction value is the
// Graph edge's uppercase enum (LOVE, LIKE, WOW, HAHA, SAD, ANGRY, ...).
// Live verification of the exact edge shape is still pending (the
// webhook path that carries a message id is unsubscribed, and the live
// Botcake flow sends no message id — see parseBotcakeInput); a failed
// shape fails safe here and shows up in the Worker logs.
export async function sendMessengerReaction(env, messageId, reaction = "LOVE", fetchImpl = globalThis.fetch) {
  const token = env?.MESSENGER_PAGE_TOKEN;
  const mid = String(messageId ?? "").trim();
  if (!token) return { ok: false, error: "missing-page-token" };
  if (!mid) return { ok: false, error: "missing-message-id" };
  let response;
  try {
    response = await fetchImpl(`${MESSENGER_GRAPH_BASE_URL}/${encodeURIComponent(mid)}/reactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reaction: String(reaction || "LOVE").toUpperCase() }),
    });
  } catch (error) {
    console.error("Messenger reaction failed (network)", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "network" };
  }
  let result = null;
  try {
    result = await response.json();
  } catch {
    /* Meta answers JSON; a non-JSON body is a failure */
  }
  if (!response.ok || result?.success !== true) {
    console.error("Messenger reaction failed", response.status, result?.error?.message ?? "unknown");
    return { ok: false, error: result?.error?.message ?? `http-${response.status}` };
  }
  return { ok: true };
}

// Multipart photo upload (a ready certificate arrives as bytes, not a URL):
// POST the same Send API endpoint with recipient + message as JSON fields
// and the bytes as `filedata`. Meta answers the same { message_id } shape.
// Returns { ok, messageId } on success, { ok: false, error } otherwise.
export async function sendMessengerPhotoBytes(env, recipientId, photoBytes, fetchImpl = globalThis.fetch) {
  const token = env?.MESSENGER_PAGE_TOKEN;
  if (!token) return { ok: false, error: "missing-page-token" };
  const bytes = photoBytes?.bytes;
  if (!bytes || (typeof bytes === "object" && "length" in bytes && bytes.length === 0)) {
    return { ok: false, error: "missing-bytes" };
  }
  const form = new FormData();
  form.append("recipient", JSON.stringify({ id: String(recipientId) }));
  form.append("message", JSON.stringify({ attachment: { type: "image", payload: {} } }));
  form.append(
    "filedata",
    new Blob([bytes], { type: photoBytes.contentType || "image/png" }),
    photoBytes.fileName || "image.png",
  );
  let response;
  const started = Date.now();
  try {
    response = await fetchImpl(MESSENGER_SEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  } catch (error) {
    console.error("Messenger photo send failed (network)", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "network" };
  }
  let result = null;
  try {
    result = await response.json();
  } catch {
    /* Meta answers JSON; a non-JSON body is a failure */
  }
  if (!response.ok || !result?.message_id) {
    console.error("Messenger photo send failed", response.status, result?.error?.message ?? "unknown");
    return { ok: false, error: result?.error?.message ?? `http-${response.status}` };
  }
  const elapsedMs = Date.now() - started;
  if (elapsedMs > MESSENGER_SLOW_SEND_MS) {
    console.warn(`Messenger slow send (${elapsedMs}ms, image-upload)`);
  }
  return { ok: true, messageId: result.message_id, recipientId: result.recipient_id ?? String(recipientId) };
}

// Multipart audio upload (a word voice arrives as bytes, not a URL — the
// repeated OGG is built in this Worker): the same shape as the photo
// upload, with an audio attachment and the bytes as `filedata`. Meta
// answers the same { message_id } shape. Returns { ok, messageId }.
export async function sendMessengerAudioBytes(env, recipientId, audio, fetchImpl = globalThis.fetch) {
  const token = env?.MESSENGER_PAGE_TOKEN;
  if (!token) return { ok: false, error: "missing-page-token" };
  const bytes = audio?.bytes;
  if (!bytes || (typeof bytes === "object" && "byteLength" in bytes && bytes.byteLength === 0)) {
    return { ok: false, error: "missing-bytes" };
  }
  const form = new FormData();
  form.append("recipient", JSON.stringify({ id: String(recipientId) }));
  form.append("message", JSON.stringify({ attachment: { type: "audio", payload: {} } }));
  form.append(
    "filedata",
    new Blob([bytes], { type: audio.contentType || "audio/ogg" }),
    audio.fileName || "voice.ogg",
  );
  let response;
  const started = Date.now();
  try {
    response = await fetchImpl(MESSENGER_SEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  } catch (error) {
    console.error("Messenger audio send failed (network)", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "network" };
  }
  let result = null;
  try {
    result = await response.json();
  } catch {
    /* Meta answers JSON; a non-JSON body is a failure */
  }
  if (!response.ok || !result?.message_id) {
    console.error("Messenger audio send failed", response.status, result?.error?.message ?? "unknown");
    return { ok: false, error: result?.error?.message ?? `http-${response.status}` };
  }
  const elapsedMs = Date.now() - started;
  if (elapsedMs > MESSENGER_SLOW_SEND_MS) {
    console.warn(`Messenger slow send (${elapsedMs}ms, audio-upload)`);
  }
  return { ok: true, messageId: result.message_id, recipientId: result.recipient_id ?? String(recipientId) };
}

// One voice message with the word repeated inside it (Telegram's rule):
// fetch the single-word OGG, repeat it MESSENGER_VOICE_REPEATS times with
// MESSENGER_VOICE_REPEAT_GAP_MS gaps into one OGG stream, and upload that
// once. Prebuilt files carry the "once-v1" marker; recordings do not, so
// the repeat is retried without the marker requirement. Anything that is
// not a repeatable OGG (fetch failed, not OGG, unparseable) falls back to
// ONE send of the original URL — the word once, never three messages.
export async function sendWordVoice(env, senderId, voiceUrl, fetchImpl = globalThis.fetch, repeats = MESSENGER_VOICE_REPEATS) {
  const fallback = () => sendMessengerMessage(env, senderId, messengerAudioMessage(voiceUrl), fetchImpl);
  try {
    const response = await fetchImpl(voiceUrl, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return fallback();
    const bytes = await response.arrayBuffer();
    if (!bytes || bytes.byteLength < 4) return fallback();
    if (new TextDecoder().decode(new Uint8Array(bytes, 0, 4)) !== "OggS") return fallback();
    // `repeats` is the user's voice-repeat preference (/voiceonce = 1,
    // /voicethree = 3, default 3). repeats <= 1 returns the file
    // untouched, so a recorded voice that already carries the word 3×
    // natively is never repeated again.
    let repeated = repeatSingleWordOgg(bytes, { times: repeats, pauseMs: MESSENGER_VOICE_REPEAT_GAP_MS, requireMarker: true });
    if (repeated === bytes && repeats > 1) {
      repeated = repeatSingleWordOgg(bytes, { times: repeats, pauseMs: MESSENGER_VOICE_REPEAT_GAP_MS, requireMarker: false });
    }
    const payload = repeated !== bytes ? repeated : bytes;
    const uploaded = await sendMessengerAudioBytes(env, senderId, { bytes: payload, contentType: "audio/ogg", fileName: "voice.ogg" }, fetchImpl);
    return uploaded.ok ? uploaded : fallback();
  } catch {
    return fallback();
  }
}

// -----------------------------------------------------------------------------
// Event handling
// -----------------------------------------------------------------------------

// One messaging event. planFor.text(query, senderId, attachments) /
// planFor.pick(indexOrPayload, senderId) /
// planFor.audio(attachment, senderId) return a plan
// { texts: [{ text, quickReplies }], voiceUrl, voiceRepeats?, attachments?, photoBytes?, task?, wordCard? }
// or null to stay silent. `wordCard` is set by the brain when the turn
// shows a word card (search pick, deep link, /random, /wod, meaning
// step) — the transport then love-reacts the user's message (a direct
// Graph call, never a Botcake send); menus, lists, help, admin, learn,
// errors and no-result turns never carry it, so they never react.
// attachment (a Messenger voice message) when the message carries no
// text or quick reply — the /record flow owns it. planFor.text also
// receives the message's attachments (third arg): a captioned photo /
// video arrives as text + attachment, and the live monitor logs it as
// kind "media" with the caption as its text.
// Send order per plan: typing_on first (the user sees "يكتب..." while the
// plan is computed), then the welcome voice when the plan carries one
// (plan.welcomeVoiceUrl — a brand-new user's first message, 10 Dec 2026:
// the voice goes FIRST, before anything else), then the welcome how-to
// video when the plan carries one (plan.welcomeVideoUrl, 11 Dec 2026:
// voice → video → name prompt), then attachments (lesson
// media by URL), then a photo upload, then the texts in order, then the
// voice — exactly one audio message, the word repeated 3× inside one OGG (text before voice,
// the WhatsApp port's proven order; the 3× repeat is Telegram's rule,
// where one repeated OGG plays 3×). A failed voice send never blocks
// anything else. The last
// text carries the quick replies, and nothing is ever sent after it in the
// same turn — except the voice, so a plan must not combine quick replies
// with a voice (no current plan does: word cards carry no replies, menus
// carry no voice). Returns true when at least one message was sent.
export async function handleMessengerMessaging(env, event, planFor, fetchImpl = globalThis.fetch) {
  const message = event?.message;
  if (!message || message.is_echo) return false;
  const senderId = event?.sender?.id;
  if (!senderId) return false;
  // The user sees "يكتب..." while the plan is computed — Telegram shows it,
  // Messenger must too. A failed indicator never blocks the reply; when
  // nothing is sent at all, turn it off again so no stale indicator lingers.
  // (The first real message turns it off automatically.)
  await sendMessengerSenderAction(env, senderId, "typing_on", fetchImpl);
  let plan = null;
  try {
    const payload = message.quick_reply?.payload;
    if (typeof payload === "string" && payload.startsWith(MESSENGER_PICK_PREFIX)) {
      const index = Number(payload.slice(MESSENGER_PICK_PREFIX.length));
      plan = Number.isInteger(index) && index >= 0 ? await planFor.pick(index, senderId) : null;
    } else if (typeof payload === "string" && payload) {
      // A parity quick reply: route the raw payload to the owning agent.
      plan = await planFor.pick(payload, senderId);
    } else if (typeof message.text === "string" && message.text.trim()) {
      plan = await planFor.text(message.text, senderId, message.attachments);
    } else if (Array.isArray(message.attachments) && (typeof planFor.audio === "function" || typeof planFor.image === "function")) {
      // An audio attachment with no text: a voice message. An image
      // attachment with no text: a photo — only the get-code screenshot
      // wait owns it (planFor.image answers, or null); anything else
      // stays silent here, as photos did before. planFor.audio decides
      // whether a session owns the voice turn. A sticker (incl. the 👍
      // like) is an "image" attachment with a sticker_id — it is NOT a
      // photo and never reaches planFor.image, so it can never confirm
      // the get-code activation.
      const audio = message.attachments.find((a) => a?.type === "audio");
      if (audio && typeof planFor.audio === "function") plan = await planFor.audio(audio, senderId);
      else if (typeof planFor.image === "function") {
        const image = message.attachments.find((a) => a?.type === "image" && !a?.payload?.sticker_id);
        if (image) plan = await planFor.image(image, senderId);
      }
    }
  } catch (error) {
    console.error("Messenger plan failed", error instanceof Error ? error.message : "unknown");
    await sendMessengerSenderAction(env, senderId, "typing_off", fetchImpl);
    return false;
  }
  if (!plan) {
    await sendMessengerSenderAction(env, senderId, "typing_off", fetchImpl);
    return false;
  }
  let sent = false;
  // Welcome how-to voice (10 Dec 2026): a brand-new user's first
  // message gets the voice FIRST, before any other reply — the brain
  // tags the plan with welcomeVoiceUrl (src/index.js) and the
  // transport sends it here, ahead of attachments/texts, exactly
  // once (repeats=1: the 42s narration rides as-is, never repeated).
  // The how-to video (11 Dec 2026, phase 2) follows it immediately
  // (plan.welcomeVideoUrl, sent in the block below), so the order is
  // voice → video → name prompt. A failed send never blocks the rest of the turn.
  if (plan.welcomeVoiceUrl) {
    const result = await sendWordVoice(env, senderId, plan.welcomeVoiceUrl, fetchImpl, 1);
    if (result.ok) sent = true;
  }
  // Welcome how-to video (11 Dec 2026, phase 2): right after the
  // welcome voice, before the name prompt / any other reply — the
  // lesson-video send path (a video attachment by public URL, Meta
  // fetches it). A failed send never blocks the rest of the turn:
  // the name prompt below still goes out, so a new user is never
  // stranded with no next step.
  if (plan.welcomeVideoUrl) {
    try {
      const result = await sendMessengerMessage(env, senderId, messengerAttachmentMessage("video", plan.welcomeVideoUrl), fetchImpl);
      if (result.ok) sent = true;
      else console.error("Messenger welcome video send failed", result.error ?? "unknown");
    } catch (error) {
      console.error("Messenger welcome video send failed", error instanceof Error ? error.message : "unknown");
    }
  }
  for (const attachment of plan.attachments ?? []) {
    if (!attachment?.url) continue;
    const result = await sendMessengerMessage(env, senderId, messengerAttachmentMessage(attachment.type ?? "image", attachment.url), fetchImpl);
    if (result.ok) sent = true;
  }
  if (plan.photoBytes) {
    const result = await sendMessengerPhotoBytes(env, senderId, plan.photoBytes, fetchImpl);
    if (result.ok) sent = true;
  }
  for (const item of plan.texts ?? []) {
    const result = await sendMessengerMessage(env, senderId, messengerTextMessage(item.text, item.quickReplies), fetchImpl);
    if (result.ok) sent = true;
  }
  // Word card shown: love-react the user's message (❤️). A direct Graph
  // call on the incoming message's id — not a new message, so it costs
  // nothing and cannot disturb the send order (word cards carry no quick
  // replies). It runs after the card text is out, so it never delays the
  // reply; a failure is swallowed (the card is the contract).
  if (sent && plan.wordCard && message?.mid) {
    try {
      await sendMessengerReaction(env, message.mid, "LOVE", fetchImpl);
    } catch (error) {
      console.error("Messenger reaction failed", error instanceof Error ? error.message : "unknown");
    }
  }
  if (plan.voiceUrl) {
    const result = await sendWordVoice(env, senderId, plan.voiceUrl, fetchImpl, plan.voiceRepeats ?? MESSENGER_VOICE_REPEATS);
    if (result.ok) sent = true;
  }
  if (plan.task && typeof planFor.executeTask === "function") {
    try {
      await planFor.executeTask(plan.task, senderId, fetchImpl);
    } catch (error) {
      console.error("Messenger task failed", error instanceof Error ? error.message : "unknown");
    }
  }
  if (!sent) await sendMessengerSenderAction(env, senderId, "typing_off", fetchImpl);
  return sent;
}

// The whole webhook body: every entry's messaging events, in order. One bad
// event never kills the batch.
export async function handleMessengerWebhookBody(env, body, planFor, fetchImpl = globalThis.fetch) {
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const event of events) {
      try {
        await handleMessengerMessaging(env, event, planFor, fetchImpl);
      } catch (error) {
        console.error("Messenger event failed", error instanceof Error ? error.message : "unknown");
      }
    }
  }
}
