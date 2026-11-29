// Quiz recording via a garbled Botcake blob (live bug 29 Nov 2026): a
// voice note forwarded as a 452-char plain text — no bare URL, so the
// old whole-URL hedge could not help and the turn went to dictionary
// search. The Worker now extracts an audio URL embedded in the blob
// (extractQuizAudioUrl) and routes the turn to the record path with
// the CLEAN url. A blob with no audio URL at all still has nothing to
// download — the flow edit remains the only path for that shape.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const PSID = "555000111333";

const b64 = (s) => Buffer.from(s).toString("base64");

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

// The recording download returns 5000 bytes (passes validation on size
// alone); the Send API and the Shafawy POST answer OK. Every call is
// recorded so the test can prove the download hit the EXTRACTED url.
function quizFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    const u = String(url);
    if (u.includes("cdn.test")) {
      return { ok: true, headers: { get: () => "audio/mp4" }, arrayBuffer: async () => new Uint8Array(5000).buffer.slice(0) };
    }
    if (u.includes("script.google.com")) {
      return { ok: true, json: async () => ({ ok: true, row: 3, total: 7 }) };
    }
    return Response.json({ recipient_id: PSID, message_id: "mid.test-1" });
  };
}

async function postBotcake(body, kv, calls) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = quizFetch(calls);
  const tasks = [];
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, MESSENGER_ADMIN_PSID: PSID, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev" }, ctx);
    assert.equal(response.status, 200);
    const envelope = await response.json();
    await Promise.allSettled(tasks);
    return { envelope, tasks };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

// Admin mid-quiz: word 0 answered, recording awaited. Two words so the
// recording advances to word 1 instead of finishing the quiz.
function seedRecordWait(kv) {
  kv.store.set(`user:msgr:${PSID}`, {
    name: "Tester",
    parity: {
      oralQuiz: {
        lessonId: "m_learn_l1_03",
        lessonTitle: "الدرس الاول",
        words: [
          { word: "Ⲁⲧ", wordId: "w0", audio: b64("OggS-at-single"), correctSlot: 1 },
          { word: "Ⲧⲁ", wordId: "w1", audio: b64("OggS-ta-single"), correctSlot: 0 },
        ],
        wordIndex: 0,
        correctSlot: 1,
        awaiting: "record",
        marks: [{ answer: 1 }],
      },
    },
  });
}

function storedQuiz(kv) {
  return kv.store.get(`user:msgr:${PSID}`)?.parity?.oralQuiz ?? null;
}

// The live blob shape: a JSON-ish garble with the audio URL inside,
// slashes JSON-escaped — 452 chars live, here a shorter stand-in.
const BLOB_WITH_AUDIO = '{"mid":"m_test123","attachments":[{"type":"audio","payload":{"url":"https:\\/\\/cdn.test\\/voice.mp4?oh=abc&x=1"}}],"text":"Voice message sent from Messenger"}';
const AUDIO_URL = "https://cdn.test/voice.mp4?oh=abc&x=1";

test("blob with an embedded audio URL routes to the record path (not dictionary search)", async () => {
  const kv = fakeKv();
  seedRecordWait(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: BLOB_WITH_AUDIO }, kv, calls);
  // The download hit the EXTRACTED url — never the raw blob.
  const downloads = calls.filter((c) => c.url === AUDIO_URL);
  assert.equal(downloads.length, 1, "the recording download fetched the extracted audio URL");
  assert.ok(!calls.some((c) => c.url.includes("Voice message")), "the raw blob was never fetched as a URL");
  // The quiz advanced: word 0's recording accepted, now on word 1.
  const quiz = storedQuiz(kv);
  assert.equal(quiz?.wordIndex, 1, "advanced to the next word");
  assert.equal(quiz?.marks?.[0]?.record, 1, "word 0's recording counted");
  assert.equal(quiz?.awaiting, "answer", "now awaiting the next word's answer");
  // The next word's voice + question went out directly via the task
  // (sendQuizWord carries them in the task, not the envelope) — the
  // reply is the next word's question, not a dictionary result.
  const directTexts = calls
    .filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string")
    .map((c) => c.body.message.text);
  assert.ok(directTexts.some((t) => /Ⲧⲁ/u.test(t)), "the next word's question was sent directly");
  assert.equal(envelope.text ?? "", "", "the envelope carries no text (the question rides the task)");
});

test("blob with no audio URL downloads nothing and the wait stays open", async () => {
  const kv = fakeKv();
  seedRecordWait(kv);
  const calls = [];
  const blob = '{"mid":"m_test456","attachments":[{"type":"audio"}],"text":"Voice message sent from Messenger"}';
  await postBotcake({ psid: PSID, text: blob }, kv, calls);
  assert.ok(!calls.some((c) => c.url.includes("cdn.test")), "no audio download without an embedded URL");
  const quiz = storedQuiz(kv);
  assert.equal(quiz?.wordIndex, 0, "still on word 0");
  assert.equal(quiz?.awaiting, "record", "still awaiting the recording");
});

test("blob with escaped & separators decodes them before the download (Bad URL timestamp, live 29 Nov 2026)", async () => {
  // Live: the CDN answered 403 "Bad URL timestamp" — the extracted URL
  // carried "&amp;" / "\u0026" in place of "&", so the "oe" timestamp
  // param never parsed. The download must hit the CLEAN url.
  for (const blob of [
    '{\"mid\":\"m_test789\",\"attachments\":[{\"type\":\"audio\",\"payload\":{\"url\":\"https:\\/\\/cdn.test\\/voice.mp4?oh=abc&amp;x=1\"}}],\"text\":\"Voice message sent from Messenger\"}',
    '{\"mid\":\"m_test790\",\"attachments\":[{\"type\":\"audio\",\"payload\":{\"url\":\"https:\\/\\/cdn.test\\/voice.mp4?oh=abc\\u0026x=1\"}}],\"text\":\"Voice message sent from Messenger\"}',
  ]) {
    const kv = fakeKv();
    seedRecordWait(kv);
    const calls = [];
    await postBotcake({ psid: PSID, text: blob }, kv, calls);
    const downloads = calls.filter((c) => c.url === AUDIO_URL);
    assert.equal(downloads.length, 1, "the recording download fetched the decoded audio URL");
    assert.ok(!calls.some((c) => c.url.includes("&amp;") || c.url.includes("\\u0026")), "no escaped separator reached the download");
    assert.equal(storedQuiz(kv)?.wordIndex, 1, "the quiz advanced");
  }
});

test("blob with the audio URL wrapped in parens extracts the clean URL (live 29 Nov 2026: oe carried a trailing ')')", async () => {
  // Live: the CDN answered 403 "Bad URL timestamp" because the
  // extracted URL's oe param ended with ")" — the blob wraps the URL
  // in parentheses and the regex swallowed the closing paren.
  const kv = fakeKv();
  seedRecordWait(kv);
  const calls = [];
  const blob = "(https://cdn.test/voice.aac?oh=abc&oe=6B126283)";
  await postBotcake({ psid: PSID, text: blob }, kv, calls);
  const cleanUrl = "https://cdn.test/voice.aac?oh=abc&oe=6B126283";
  const downloads = calls.filter((c) => c.url === cleanUrl);
  assert.equal(downloads.length, 1, "the recording download fetched the paren-free audio URL");
  assert.ok(!calls.some((c) => c.url.includes(")")), "no closing paren reached the download");
  assert.equal(storedQuiz(kv)?.wordIndex, 1, "the quiz advanced");
});
