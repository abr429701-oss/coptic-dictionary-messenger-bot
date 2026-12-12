// Welcome how-to voice note (10 Dec 2026, user order): a brand-new
// user hears the 42s Egyptian-Arabic how-to voice note (ElevenLabs
// Sattar voice, R2 key `welcome-voice.ogg`) on their VERY FIRST
// message — then the approved how-to video (11 Dec 2026, phase 2,
// R2 `howto-video.mp4`) — then the name prompt / welcome / any other
// reply: voice → video → name prompt — and only once. A pre-existing
// record never gets either, and the second message never re-triggers
// them (welcomeVoiceSent on the user record).
// The voice is the v4 take 2 file (41.5s, 172,721 bytes — the name is
// pronounced «كيمي»); the v3 takes are stale (they say «خيمي»).
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL, WELCOME_VOICE_URL, HOWTO_VIDEO_URL, handleMessengerMessaging } from "../src/messenger.js";
import { FIRST_TIME_TEXT } from "../src/messenger-core.js";

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const NEW_PSID = "555000111222";

// In-memory UserStore Durable Object (same shape as
// botcake-first-user.test.js).
function fakeKv() {
  const store = new Map();
  const storage = {
    get: async (key) => store.get(key),
    put: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); },
    list: async ({ prefix = "", startAfter, limit } = {}) => {
      let entries = [...store].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      if (startAfter) entries = entries.filter(([key]) => key > startAfter);
      return new Map(limit ? entries.slice(0, limit) : entries);
    },
    setAlarm: async () => {},
  };
  const object = new UserStore({ storage }, {});
  return {
    store,
    object,
    idFromName: (name) => name,
    get: () => ({ fetch: (url, options) => object.fetch(new Request(url, options)) }),
  };
}

// Minimal Ogg: sendWordVoice only checks the "OggS" magic when
// repeats=1 (the welcome narration rides untouched to the upload),
// so a stub file is enough to exercise the upload path.
const STUB_OGG = new Uint8Array([
  0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
]);

// Recording fetch stub: every Graph call answers like Meta, the R2
// welcome-voice fetch answers with Ogg bytes, and every call is
// recorded (url + body) so tests can assert exactly which sends a
// turn made, and in which order. A FormData body is kept as-is (it
// is the audio upload); a JSON body is parsed.
function recordingFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = options.body ?? null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    if (String(url) === WELCOME_VOICE_URL) {
      return new Response(STUB_OGG, { headers: { "content-type": "audio/ogg" } });
    }
    return Response.json({ recipient_id: NEW_PSID, message_id: "mid.test-1" });
  };
}

async function postBotcake(body, kv, calls) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = recordingFetch(calls);
  const tasks = [];
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev" }, ctx);
    assert.equal(response.status, 200);
    const envelope = await response.json();
    await Promise.allSettled(tasks);
    return { envelope, tasks };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

// Same as recordingFetch, but Meta rejects the video attachment send
// (e.g. a transient Graph failure): the video call is recorded, then
// answered with an error, so the turn must still deliver the name
// prompt instead of stranding the new user.
function recordingFetchFailingVideo(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = options.body ?? null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    if (String(url) === WELCOME_VOICE_URL) {
      return new Response(STUB_OGG, { headers: { "content-type": "audio/ogg" } });
    }
    if (body?.message?.attachment?.type === "video") {
      return Response.json({ error: { message: "video send failed", code: 500 } }, { status: 500 });
    }
    return Response.json({ recipient_id: NEW_PSID, message_id: "mid.test-1" });
  };
}

async function postBotcakeFailingVideo(body, kv, calls) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = recordingFetchFailingVideo(calls);
  const tasks = [];
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev" }, ctx);
    assert.equal(response.status, 200);
    const envelope = await response.json();
    await Promise.allSettled(tasks);
    return { envelope, tasks };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

// Direct text sends: POSTs to the Send API carrying a text message (as
// opposed to the typing_on sender_action, which carries no message,
// and the audio upload, which carries FormData).
function directTextSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
}

// The welcome-voice upload: a POST to the Send API carrying FormData
// (the Ogg bytes), as opposed to a JSON text/attachment send.
function welcomeVoiceUploads(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof FormData !== "undefined" && c.body instanceof FormData);
}

function welcomeVoiceFetches(calls) {
  return calls.filter((c) => c.url === WELCOME_VOICE_URL);
}

// The welcome how-to video send: a POST to the Send API carrying a
// JSON video attachment by public URL (the lesson-video send path —
// Meta fetches the R2 file, the Worker never downloads it).
function welcomeVideoSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && c.body?.message?.attachment?.type === "video");
}

// (a) New user, first message (a word): the voice goes out FIRST,
// then the how-to video, then the name prompt follows; the record is
// flagged so neither repeats.
test("welcome voice: new user's first word gets the voice first, then the name prompt", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: NEW_PSID, text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 1, "the R2 welcome-voice file is fetched once");
  const uploads = welcomeVoiceUploads(calls);
  assert.equal(uploads.length, 1, "exactly one welcome-voice audio upload");
  const videos = welcomeVideoSends(calls);
  assert.equal(videos.length, 1, "exactly one welcome how-to video send");
  assert.equal(videos[0].body.message.attachment.payload.url, HOWTO_VIDEO_URL, "the video is the canonical R2 how-to video");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for a first-ever user");
  assert.equal(direct[0].body.message.text, FIRST_TIME_TEXT, "the text after the voice is the name prompt");
  assert.ok(
    calls.indexOf(uploads[0]) < calls.indexOf(videos[0]),
    "the voice upload lands BEFORE the video",
  );
  assert.ok(
    calls.indexOf(videos[0]) < calls.indexOf(direct[0]),
    "the video lands BEFORE the name prompt",
  );
  assert.equal(envelope.text, "", "envelope cleared after the direct send (no stale text for the next run)");
  assert.equal(envelope.voice_url, "", "the welcome voice never rides the envelope (the flow cannot send it)");
  assert.equal(envelope.video_url, "", "the welcome video never rides the envelope either (the flow cannot resend it)");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.awaitingName, true, "still awaitingName (the name gate ran as today)");
  assert.equal(record?.welcomeVoiceSent, true, "flag persisted on the user record");
});

// (b) Second message from the same user: no voice again.
test("welcome voice: second message sends no voice", async () => {
  const kv = fakeKv();
  const calls = [];
  await postBotcake({ psid: NEW_PSID, text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" }, kv, calls);
  calls.length = 0;
  // The name attempt completes registration (isValidFullName).
  const { envelope } = await postBotcake({ psid: NEW_PSID, text: "Ebram Samy" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 0, "no welcome-voice fetch on the second message");
  assert.equal(welcomeVoiceUploads(calls).length, 0, "no welcome-voice upload on the second message");
  assert.equal(welcomeVideoSends(calls).length, 0, "no welcome video on the second message either");
  const direct = directTextSends(calls);
  assert.ok(direct.length >= 1, "the welcome still goes out directly on name completion");
  assert.match(direct[0].body.message.text, /مرحبًا بك/u, "first direct send is the welcome caption");
  assert.equal(envelope.text, "", "envelope cleared after the direct welcome send");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.name, "Ebram Samy", "name registered");
  assert.equal(record?.welcomeVoiceSent, true, "flag still set");
});

// (c) First message is /start: the voice goes out first, then the
// normal new-user flow — the name prompt (a brand-new user has no
// stored name, so /start asks for it, exactly as today).
test("welcome voice: first message /start gets the voice first, then the name prompt", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: NEW_PSID, text: "/start" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 1, "the R2 welcome-voice file is fetched once");
  const uploads = welcomeVoiceUploads(calls);
  assert.equal(uploads.length, 1, "exactly one welcome-voice audio upload");
  const videos = welcomeVideoSends(calls);
  assert.equal(videos.length, 1, "exactly one welcome how-to video send, after the voice");
  assert.equal(videos[0].body.message.attachment.payload.url, HOWTO_VIDEO_URL, "the video is the canonical R2 how-to video");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send");
  assert.equal(direct[0].body.message.text, FIRST_TIME_TEXT, "the text after the voice is the name prompt");
  assert.ok(
    calls.indexOf(uploads[0]) < calls.indexOf(videos[0]),
    "the voice upload lands BEFORE the video",
  );
  assert.ok(
    calls.indexOf(videos[0]) < calls.indexOf(direct[0]),
    "the video lands BEFORE the name prompt",
  );
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.awaitingName, true, "awaitingName (the /start name gate ran as today)");
  assert.equal(record?.welcomeVoiceSent, true, "flag persisted on the user record");
});

// A first message that creates no record of its own (e.g. /help: the
// name gate answers the command and writes nothing, and no search
// history is recorded for a command) still never re-triggers the
// voice, because the flag itself creates the record.
test("welcome voice: a first /help still flags the user, so the next message gets no voice", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: NEW_PSID, text: "/help" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 1, "the voice fires on the first /help too");
  assert.equal(welcomeVoiceUploads(calls).length, 1, "exactly one welcome-voice audio upload");
  assert.equal(welcomeVideoSends(calls).length, 1, "the video fires on the first /help too (same gating as the voice)");
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.welcomeVoiceSent, true, "flag persisted even though /help writes no record of its own");
  calls.length = 0;
  await postBotcake({ psid: NEW_PSID, text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 0, "no voice on the next message");
  assert.equal(welcomeVoiceUploads(calls).length, 0, "no voice upload on the next message");
  assert.equal(welcomeVideoSends(calls).length, 0, "no video on the next message either");
});

// Safe failure mode (11 Dec 2026): the video send fails, but the
// new user still gets the voice and the name prompt — never stranded
// with no next step — and the flag still prevents a retry.
test("welcome video: a failed video send still delivers the name prompt", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcakeFailingVideo({ psid: NEW_PSID, text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" }, kv, calls);
  assert.equal(welcomeVoiceUploads(calls).length, 1, "the welcome voice still goes out");
  assert.equal(welcomeVideoSends(calls).length, 1, "the video send was attempted once");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send despite the video failure");
  assert.equal(direct[0].body.message.text, FIRST_TIME_TEXT, "the name prompt still lands");
  assert.equal(envelope.video_url, "", "no video rides the envelope");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.awaitingName, true, "still awaitingName");
  assert.equal(record?.welcomeVoiceSent, true, "flag persisted, so the next message does not retry voice or video");
});

// Webhook transport: a plan carrying welcomeVoiceUrl + welcomeVideoUrl
// sends voice, then video, then the texts — and the word voice (if
// any) still goes last, as today.
test("welcome video: webhook transport sends the video between the voice and the texts", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const body = options?.body;
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      calls.push({ kind: "form" });
    } else if (String(url) === WELCOME_VOICE_URL) {
      calls.push({ kind: "welcome-fetch", url: String(url) });
      return new Response(STUB_OGG, { headers: { "content-type": "audio/ogg" } });
    } else {
      let payload = null;
      try { payload = JSON.parse(body); } catch { payload = null; }
      if (payload?.sender_action) {
        calls.push({ kind: payload.sender_action });
      } else if (payload?.message?.attachment?.type === "video") {
        calls.push({ kind: "video", url: payload.message.attachment.payload.url });
      } else {
        calls.push({ kind: "text", payload });
      }
    }
    return Response.json({ recipient_id: NEW_PSID, message_id: "mid.test-1" });
  };
  const planFor = {
    text: async () => ({
      texts: [{ text: FIRST_TIME_TEXT }],
      voiceUrl: null,
      welcomeVoiceUrl: WELCOME_VOICE_URL,
      welcomeVideoUrl: HOWTO_VIDEO_URL,
    }),
    pick: async () => null,
  };
  const event = {
    sender: { id: NEW_PSID },
    recipient: { id: "page-1" },
    timestamp: 1794791000000,
    message: { mid: "mid.1", text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" },
  };
  const env = { MESSENGER_PAGE_TOKEN: PAGE_TOKEN };
  assert.equal(await handleMessengerMessaging(env, event, planFor, fetchImpl), true);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["typing_on", "welcome-fetch", "form", "video", "text"],
    "typing first, then voice fetch + upload, then the video, then the text",
  );
  assert.equal(calls.find((c) => c.kind === "video").url, HOWTO_VIDEO_URL, "the video is the canonical R2 how-to video");
});

// Webhook transport, failure mode: a failed video send still delivers
// the name prompt.
test("welcome video: webhook transport still sends the texts when the video send fails", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const body = options?.body;
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      calls.push({ kind: "form" });
    } else if (String(url) === WELCOME_VOICE_URL) {
      calls.push({ kind: "welcome-fetch", url: String(url) });
      return new Response(STUB_OGG, { headers: { "content-type": "audio/ogg" } });
    } else {
      let payload = null;
      try { payload = JSON.parse(body); } catch { payload = null; }
      if (payload?.sender_action) {
        calls.push({ kind: payload.sender_action });
      } else if (payload?.message?.attachment?.type === "video") {
        calls.push({ kind: "video-failed" });
        return Response.json({ error: { message: "video send failed", code: 500 } }, { status: 500 });
      } else {
        calls.push({ kind: "text", payload });
      }
    }
    return Response.json({ recipient_id: NEW_PSID, message_id: "mid.test-1" });
  };
  const planFor = {
    text: async () => ({
      texts: [{ text: FIRST_TIME_TEXT }],
      voiceUrl: null,
      welcomeVoiceUrl: WELCOME_VOICE_URL,
      welcomeVideoUrl: HOWTO_VIDEO_URL,
    }),
    pick: async () => null,
  };
  const event = {
    sender: { id: NEW_PSID },
    recipient: { id: "page-1" },
    timestamp: 1794791000000,
    message: { mid: "mid.1", text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" },
  };
  const env = { MESSENGER_PAGE_TOKEN: PAGE_TOKEN };
  assert.equal(await handleMessengerMessaging(env, event, planFor, fetchImpl), true);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["typing_on", "welcome-fetch", "form", "video-failed", "text"],
    "the video failure is logged and the name-prompt text still goes out",
  );
});

// (d) Existing user (a record already exists): no voice at all —
// even though this turn's word card may carry its own word voice.
test("welcome voice: existing user gets no welcome voice", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${NEW_PSID}`, { name: "Ebram" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: NEW_PSID, text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" }, kv, calls);
  assert.equal(welcomeVoiceFetches(calls).length, 0, "the R2 welcome-voice file is never fetched");
  assert.equal(welcomeVoiceUploads(calls).length, 0, "no welcome-voice upload");
  assert.equal(welcomeVideoSends(calls).length, 0, "no welcome video for a pre-existing user either");
  assert.equal(envelope.video_url, "", "no video rides the envelope for a pre-existing user");
  assert.ok(
    !calls.some((c) => c.body?.message?.attachment?.payload?.url === WELCOME_VOICE_URL),
    "no audio attachment carries the welcome-voice URL either",
  );
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send, no double");
  const record = kv.store.get(`user:msgr:${NEW_PSID}`);
  assert.equal(record?.welcomeVoiceSent, undefined, "no flag written for a pre-existing user");
});

// Webhook transport: a plan carrying welcomeVoiceUrl sends the voice
// FIRST — before attachments/texts — and the word voice (if any)
// still goes last, as today.
test("welcome voice: webhook transport sends the welcome voice before the texts", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const body = options?.body;
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      calls.push({ kind: "form", file: body.get("filedata") });
    } else if (String(url) === WELCOME_VOICE_URL) {
      calls.push({ kind: "welcome-fetch", url: String(url) });
      return new Response(STUB_OGG, { headers: { "content-type": "audio/ogg" } });
    } else {
      calls.push({ kind: "json", payload: JSON.parse(body) });
    }
    return Response.json({ recipient_id: NEW_PSID, message_id: "mid.test-1" });
  };
  const planFor = {
    text: async () => ({
      texts: [{ text: FIRST_TIME_TEXT }],
      voiceUrl: null,
      welcomeVoiceUrl: WELCOME_VOICE_URL,
    }),
    pick: async () => null,
  };
  const event = {
    sender: { id: NEW_PSID },
    recipient: { id: "page-1" },
    timestamp: 1794791000000,
    message: { mid: "mid.1", text: "ϩⲉⲛⲥⲁⲃⲉⲉⲩ" },
  };
  const env = { MESSENGER_PAGE_TOKEN: PAGE_TOKEN };
  assert.equal(await handleMessengerMessaging(env, event, planFor, fetchImpl), true);
  assert.deepEqual(
    calls.map((c) => (c.kind === "form" ? "form" : (c.kind === "welcome-fetch" ? "welcome-fetch" : (c.payload.sender_action ?? "text")))),
    ["typing_on", "welcome-fetch", "form", "text"],
    "typing first, then the welcome-voice fetch + upload, then the text",
  );
});
