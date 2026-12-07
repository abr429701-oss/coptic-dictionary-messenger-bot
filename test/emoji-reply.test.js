// Emoji-only replies (user order 4 Dec 2026, Messenger only): a
// message of only emoji(s) gets the Coptic word for the emoji (option 1,
// the word card with voice) or, for an unmapped emoji, the emoji mirrored
// + the guide line (option 2). The reply rides the Worker's direct send
// (the Botcake flow drops server-prepared text), exactly like the word
// cards and FAQ replies before it.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore, resolveEmojiRecord, emojiMeaningPartIndex } from "../src/index.js";
import { parseEmojiOnly, EMOJI_COPTIC_MAP, EMOJI_FALLBACK_TEXT } from "../src/emoji-reply.js";
import { matchFaq } from "../src/faq.js";
import { normalize, meaningOptions, splitMeaning, formatRecord } from "../src/messenger-core.js";
import { plainTextCard, MESSENGER_SEND_URL } from "../src/messenger.js";
import records from "../data/dictionary.json" with { type: "json" };

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const PSID = "555000111444";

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

function recordingFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    return Response.json({ recipient_id: PSID, message_id: "mid.test-1" });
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

function directTextSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
}

// Post several texts sharing one mock fetch, draining the waitUntil
// tasks once at the end. The word voice goes out in waitUntil after a
// deliberate 3s delay (src/index.js, /botcake handler), so awaiting it
// per post would cost 3s x N; the direct text sends (what these tests
// assert) happen inside worker.fetch, and the voice tasks only touch
// the mock fetch afterwards (audio sends, never text sends).
async function postBotcakeMany(kv, texts) {
  const restoreFetch = globalThis.fetch;
  const calls = [];
  const tasks = [];
  globalThis.fetch = recordingFetch(calls);
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  const env = { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev" };
  const results = [];
  try {
    for (const text of texts) {
      const before = directTextSends(calls).length;
      const response = await worker.fetch(new Request("https://bot.test/botcake", {
        method: "POST",
        headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
        body: JSON.stringify({ psid: PSID, text }),
      }), env, ctx);
      assert.equal(response.status, 200);
      const envelope = await response.json();
      results.push({ text, envelope, freshDirect: directTextSends(calls).slice(before) });
    }
    return results;
  } finally {
    await Promise.allSettled(tasks);
    globalThis.fetch = restoreFetch;
  }
}

// The canonical map: 45 emoji keys -> 30 distinct Coptic words.
test("map shape: 45 emoji keys, 30 distinct Coptic words", () => {
  assert.equal(Object.keys(EMOJI_COPTIC_MAP).length, 45);
  assert.equal(new Set(Object.values(EMOJI_COPTIC_MAP).map((e) => e.coptic)).size, 30);
  for (const [emoji, entry] of Object.entries(EMOJI_COPTIC_MAP)) {
    assert.equal(typeof entry.coptic, "string");
    assert.ok(entry.coptic, `empty coptic for ${emoji}`);
    assert.ok(entry.meaning_must_contain, `empty keyword for ${emoji}`);
    assert.ok(normalize(entry.meaning).includes(normalize(entry.meaning_must_contain)), `meaning lacks keyword for ${emoji}`);
  }
});

// Every mapped entry resolves to a dictionary record (by Coptic spelling
// + meaning keyword, never by record_id — 1,365 ids are duplicated) whose
// word card shows the mapped sense first: the card text contains the
// Coptic spelling and the meaning keyword.
test("every mapped emoji resolves to a record whose card carries the mapped sense", () => {
  for (const [emoji, entry] of Object.entries(EMOJI_COPTIC_MAP)) {
    const record = resolveEmojiRecord(entry);
    assert.ok(record, `no record for ${emoji} ${entry.coptic}`);
    assert.equal(
      normalize(String(record.coptic ?? "").replace(/\s*\([^)]*\)\s*$/u, "").trim()),
      normalize(entry.coptic),
      `spelling mismatch for ${emoji}`,
    );
    assert.ok(
      normalize(record.meaning ?? "").includes(normalize(entry.meaning_must_contain)),
      `record meaning lacks keyword for ${emoji} ${entry.coptic}`,
    );
    const partIndex = emojiMeaningPartIndex(record, entry);
    assert.ok(partIndex >= 0, `no meaning part carries the keyword for ${emoji} ${entry.coptic}`);
    assert.ok(
      normalize(splitMeaning(record.meaning)[partIndex]).includes(normalize(entry.meaning_must_contain)),
      `mapped part lacks keyword for ${emoji} ${entry.coptic}`,
    );
    const options = meaningOptions(record, normalize(entry.coptic), partIndex);
    assert.ok(options.length > 0, `no meaning options for ${emoji}`);
    const card = plainTextCard(formatRecord(record, options[0].part, entry.coptic));
    assert.ok(normalize(card).includes(normalize(entry.coptic)), `card lacks Coptic spelling for ${emoji}`);
    assert.ok(normalize(card).includes(normalize(entry.meaning_must_contain)), `card lacks keyword for ${emoji} ${entry.coptic}`);
  }
});

// 😊 is the one entry where the FIRST file-order record for the spelling
// is a different sense: the verb (id 2322, «سُرَّ...») comes first and
// the noun (id 26519, «...فرح...») carries the mapped sense. The
// resolver must pick the noun, not the verb.
test("homograph: 😊 resolves to the noun (فرح), not the verb first in file order", () => {
  const entry = EMOJI_COPTIC_MAP["😊"];
  const record = resolveEmojiRecord(entry);
  assert.equal(record.id, 26519);
  assert.ok(normalize(record.meaning).includes(normalize("فرح")));
});

// Normalization: variation selectors and skin tones are stripped before
// lookup; repeats collapse to one emoji; several different emojis use
// the first one.
test("parse: VS16, skin tones, repeats and mixed emojis", () => {
  assert.equal(parseEmojiOnly("❤️").emoji, "❤");
  assert.equal(parseEmojiOnly("❤️").entry.coptic, "ⲁⲅⲁⲡⲏ");
  assert.equal(parseEmojiOnly("✝️").emoji, "✝");
  assert.equal(parseEmojiOnly("🕊️").emoji, "🕊");
  assert.equal(parseEmojiOnly("☀️").emoji, "☀");
  assert.equal(parseEmojiOnly("🕯️").emoji, "🕯");
  assert.equal(parseEmojiOnly("👍🏽").emoji, "👍");
  assert.equal(parseEmojiOnly("👍🏽").entry.coptic, "ⲛⲁⲛⲉ");
  assert.equal(parseEmojiOnly("👍🏻").emoji, "👍");
  assert.equal(parseEmojiOnly("😂😂😂").emoji, "😂");
  assert.equal(parseEmojiOnly("😂 😂").emoji, "😂");
  assert.equal(parseEmojiOnly("  😂  ").emoji, "😂");
  assert.equal(parseEmojiOnly("❤️🙏").emoji, "❤");
  assert.equal(parseEmojiOnly("❤️🙏").entry.coptic, "ⲁⲅⲁⲡⲏ");
  assert.equal(parseEmojiOnly("🙏❤️").emoji, "🙏");
});

// Unmapped emojis and ZWJ sequences fall back (entry null, mirror kept).
test("parse: unmapped emojis and ZWJ sequences are unmapped", () => {
  for (const emoji of ["🤔", "🚀", "🎄", "🙌", "👏", "💪", "🍇", "🌿"]) {
    const parsed = parseEmojiOnly(emoji);
    assert.ok(parsed, `${emoji} should parse as emoji-only`);
    assert.equal(parsed.entry, null, `${emoji} must be unmapped`);
    assert.equal(parsed.mirror, emoji);
  }
  const heartFire = parseEmojiOnly("❤️‍🔥");
  assert.ok(heartFire, "heart-on-fire should parse as emoji-only");
  assert.equal(heartFire.entry, null, "a ZWJ sequence is NOT a single emoji");
  assert.equal(heartFire.mirror, "❤‍🔥");
  const family = parseEmojiOnly("👨‍👩‍👧");
  assert.ok(family, "family should parse as emoji-only");
  assert.equal(family.entry, null, "a ZWJ family is NOT a single emoji");
});

// Emoji + text is NOT emoji-only — it goes to normal search.
test("parse: emoji + text, plain text and empty are not emoji-only", () => {
  assert.equal(parseEmojiOnly("سلام ❤️"), null);
  assert.equal(parseEmojiOnly("❤️ سلام"), null);
  assert.equal(parseEmojiOnly("😂!"), null);
  assert.equal(parseEmojiOnly("hello"), null);
  assert.equal(parseEmojiOnly("مال"), null);
  assert.equal(parseEmojiOnly(""), null);
  assert.equal(parseEmojiOnly("   "), null);
  assert.equal(parseEmojiOnly("123"), null);
});

// The FAQ matcher returns null for emoji (the emoji check runs after it,
// and must not be shadowed by any intent).
test("FAQ returns null for emoji-only messages", () => {
  assert.equal(matchFaq("😂"), null);
  assert.equal(matchFaq("❤️"), null);
  assert.equal(matchFaq("🤔"), null);
});

// E2E through POST /botcake: every mapped emoji gets its verified word
// card, sent directly by the Worker with the envelope cleared.
test("e2e: every mapped emoji returns its verified word card", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const entries = Object.entries(EMOJI_COPTIC_MAP);
  const results = await postBotcakeMany(kv, entries.map(([emoji]) => emoji));
  assert.equal(results.length, entries.length);
  for (let i = 0; i < entries.length; i++) {
    const [emoji, entry] = entries[i];
    const { envelope, freshDirect } = results[i];
    assert.equal(envelope.text, "", `envelope text cleared for ${emoji}`);
    assert.equal(envelope.has_text, "no", `envelope has_text cleared for ${emoji}`);
    assert.equal(freshDirect.length, 1, `exactly one direct text send for ${emoji}`);
    const card = freshDirect[0].body.message.text;
    assert.ok(normalize(card).includes(normalize(entry.coptic)), `card lacks Coptic spelling for ${emoji}`);
    assert.ok(normalize(card).includes(normalize(entry.meaning_must_contain)), `card lacks keyword for ${emoji} ${entry.coptic}`);
    assert.ok(envelope.voice_url, `voice_url kept for ${emoji}`);
  }
});

// E2E: the VS16 / skin-tone / repeat forms reach the same word.
test("e2e: ❤️, 👍🏽 and 😂😂😂 reach their words", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const cases = [
    ["❤️", "ⲁⲅⲁⲡⲏ", "محبة"],
    ["👍🏽", "ⲛⲁⲛⲉ", "جيد"],
    ["😂😂😂", "ⲥⲱⲃⲓ", "ضحك"],
    ["⛪", "ⲉⲕⲕ̀ⲗⲏⲥⲓⲁ", "كنيسة"],
    ["🔥", "ⲭ̀ⲣⲱⲙ", "نار"],
  ];
  const results = await postBotcakeMany(kv, cases.map(([text]) => text));
  for (let i = 0; i < cases.length; i++) {
    const [text, coptic, keyword] = cases[i];
    const { envelope, freshDirect } = results[i];
    assert.equal(envelope.text, "", `envelope cleared for ${text}`);
    assert.equal(freshDirect.length, 1, `one direct send for ${text}`);
    assert.ok(normalize(freshDirect[0].body.message.text).includes(normalize(coptic)), `card lacks ${coptic} for ${text}`);
    assert.ok(normalize(freshDirect[0].body.message.text).includes(normalize(keyword)), `card lacks ${keyword} for ${text}`);
  }
});

// E2E: unmapped emojis get the mirror + guide line, verbatim.
test("e2e: unmapped emojis get the mirror + guide line", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  for (const emoji of ["🤔", "🚀", "🎄"]) {
    const calls = [];
    const { envelope } = await postBotcake({ psid: PSID, text: emoji }, kv, calls);
    assert.equal(envelope.text, "", `envelope cleared for ${emoji}`);
    const direct = directTextSends(calls);
    assert.equal(direct.length, 1, `one direct send for ${emoji}`);
    assert.equal(direct[0].body.message.text, `${emoji} ${EMOJI_FALLBACK_TEXT}`);
  }
});

// E2E: a ZWJ sequence gets the fallback too (mirroring the sequence).
test("e2e: ZWJ sequence gets the fallback", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "❤️‍🔥" }, kv, calls);
  assert.equal(envelope.text, "");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1);
  assert.equal(direct[0].body.message.text, `❤‍🔥 ${EMOJI_FALLBACK_TEXT}`);
});

// E2E: emoji + text falls through to normal search (no emoji reply,
// no direct send, the search list rides the envelope).
test("e2e: emoji + text falls through to search", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "سلام ❤️" }, kv, calls);
  assert.equal(envelope.text, "", "envelope cleared after direct send (no stale text for the next run)");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct send for the search reply");
  assert.ok(!normalize(direct[0].body.message.text).includes(normalize("ⲁⲅⲁⲡⲏ")), "not the ❤️ word card");
  assert.ok(!direct[0].body.message.text.includes(EMOJI_FALLBACK_TEXT), "not the fallback");
});

// E2E: a brand-new user sending an emoji first still gets the name
// prompt first — the emoji check runs after the name gate.
test("e2e: new user sending an emoji first gets the name prompt", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "😂" }, kv, calls);
  assert.equal(envelope.text, "", "envelope cleared after the direct send (no stale text for the next run)");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct send (first-ever only)");
  assert.match(direct[0].body.message.text, /الرجاء إدخال اسمك/u, "direct send is the name prompt");
  assert.ok(!normalize(direct[0].body.message.text).includes(normalize("ⲥⲱⲃⲓ")), "no word card before the name");
});
