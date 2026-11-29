// Oral quiz (اختبار الشفوي) — Messenger twin of the Telegram flow
// (~/workspace/final-code-fix/src/oral-quiz.js), admin-only trial.
//
// Same shape as Telegram: the admin's 3 pronunciations of each word
// (1 correct + 2 wrong, files[0] is the correct one) are sent as THREE
// separate voice messages, each followed by its slot number (١ / ٢ /
// ٣, shuffled), then the student answers with a TEXT reply carrying
// the number (Messenger has no poll mechanism — Telegram's quiz poll
// is replaced by a number reply, evaluated here), then the student
// records the word immediately. Each word is worth 2 marks: 1 for the
// answer + 1 for the recording. The recording is validated by metadata
// only (2–60 s, ≥ 1 KB) and is never kept.
//
// Data source (29 Nov 2026, user order — /addquiz additions MUST reach
// Messenger): the Telegram Worker's LIVE /quiz-data endpoint, the ONLY
// quiz-data source — no bundled JSON copy, no auto-sync of
// data/oral-quiz.json. The endpoint serves the bundled trial lesson
// AND every /addquiz builder lesson, always current with no re-deploy:
//   GET /quiz-data → {ok, lessons:[{lessonId, lessonTitle, wordCount}]}
//   GET /quiz-data?lesson=<id> → {ok, lesson:{lessonId, lessonTitle,
//     words:[{word, wordId, files:[base64, base64, base64]}]}}
// Auth is the shared GETCODE_REGISTRY_SECRET (Bearer). The call goes
// through the TELEGRAM_BOT service binding (a Worker cannot fetch
// another Worker on the same account via its public *.workers.dev URL
// — Cloudflare error 1042), exactly like the registry fetch: an
// absolute-URL Request, no AbortSignal. If the endpoint is unreachable
// or returns no-lesson, the quiz is unavailable — said plainly, never
// a crash and never a stale fallback.
//
// Audio handling: the full lesson is fetched once per word turn
// (list at menu time, full lesson at quiz start and again for each
// following word). The audio is NEVER stored in the quiz state: one
// full lesson is ~115 KB of base64 and the DO user record shares one
// 128 KB value — storing it would blow the limit. The state keeps
// only the word list (word + wordId); each word's base64 rides the
// word task ("oralquiz-word") in the same request that fetched it.
// The task executor (src/messenger-core.js) decodes the base64 and
// uploads the bytes — no reliance on Meta fetching a URL.
//
// Differences from Telegram, all Messenger-shaped:
// - No poll: the answer is a bare number ("١" / "2"), parsed by
//   parseQuizAnswer (Arabic-Indic digits folded, like every number
//   in this bot). A non-number while awaiting an answer re-asks.
// - No ctx.waitUntil / inBackground: the word's voices ride a plan
//   task ("oralquiz-word") so the SAME order lands on both live
//   paths — the Botcake envelope carries no voices, and the webhook
//   path sends plan texts before tasks. The task sends the voices,
//   their number captions and the question, in order, directly.
// - The grade POST also rides a plan task ("oralquiz-grade"): the
//   finish returns the final score text on the envelope and the Sheet
//   write runs as the task. A Sheet failure never changes the reply.
// - Results live in this Worker's DO under oral:quiz:<psid> (the
//   adminStore dep), mirroring Telegram's oral:quiz:<userId> shape.
// - Recording validation: Messenger's webhook audio attachment
//   carries no duration metadata, so the duration is read from the
//   MP4 container's mvhd box (best effort — unparseable means accept
//   on size alone, fail open, never reject a real recording).

export const ORAL_QUIZ_BUTTON = "🎙 اختبار الشفوي";
export const ORAL_QUIZ_LESSON_ID = "m_learn_l1_03";
export const ORAL_QUIZ_MARKS_PER_WORD = 2;
// Caption of each of the 3 voice messages, by slot (shuffled) position.
export const ORAL_QUIZ_SLOT_CAPTIONS = ["١", "٢", "٣"];
export const ORAL_QUIZ_RESULT_PREFIX = "oral:quiz:";
export const ORAL_QUIZ_CANCEL_TEXT = "✅ تم إلغاء اختبار الشفوي.";
export const ORAL_QUIZ_NO_LESSON_TEXT = "افتح درس فيه اختبار شفوي الأول، وبعدين اضغط «🎙 اختبار الشفوي».";
export const ORAL_QUIZ_UNAVAILABLE_TEXT = "⚠️ الاختبار الشفوي غير متاح حاليًا — جرّب لاحقًا.";

// Live quiz-data endpoint on the Telegram Worker (see the header).
// The binding fetch rewrites the public host to the internal one;
// the public URL here is only the address shape it expects.
export const QUIZ_DATA_BASE_URL = "https://coptic-dictionary-bot.abr429701.workers.dev";
export const QUIZ_DATA_PATH = "/quiz-data";

// One endpoint call. Never throws: null on any failure (no secret,
// network error, non-2xx, unparsable body) — the caller treats it as
// "quiz unavailable". No AbortSignal in the init: the service binding
// rejects it.
async function quizDataCall(path, { baseUrl, secret, fetchImpl } = {}) {
  const key = String(secret ?? "").trim();
  if (!key) return null;
  const fetchFn = fetchImpl ?? globalThis.fetch;
  try {
    const resp = await fetchFn(`${String(baseUrl ?? QUIZ_DATA_BASE_URL).replace(/\/$/, "")}${path}`, {
      method: "GET",
      headers: { authorization: `Bearer ${key}` },
    });
    if (!resp?.ok) return null;
    try { return await resp.json(); } catch { return null; }
  } catch {
    return null;
  }
}

// Lessons with quiz data: [{lessonId, lessonTitle, wordCount}].
// Null when the endpoint cannot be reached (the menu then shows no
// quiz button — never a stale list).
export async function listQuizLessons(opts = {}) {
  const data = await quizDataCall(QUIZ_DATA_PATH, opts);
  if (!data || data.ok !== true || !Array.isArray(data.lessons)) return null;
  return data.lessons
    .filter((l) => l?.lessonId)
    .map((l) => ({ lessonId: String(l.lessonId), lessonTitle: String(l.lessonTitle ?? l.lessonId), wordCount: Number(l.wordCount ?? 0) }));
}

// One full lesson: {lessonId, lessonTitle, words:[{word, wordId,
// files:[base64, base64, base64]}]}. Words with fewer than 3 variants
// cannot be quizzed fairly and are dropped. Null on no-lesson or any
// failure.
export async function fetchQuizLesson(lessonId, opts = {}) {
  const id = String(lessonId ?? "").trim();
  if (!id) return null;
  const data = await quizDataCall(`${QUIZ_DATA_PATH}?lesson=${encodeURIComponent(id)}`, opts);
  if (!data || data.ok !== true || !data.lesson || !Array.isArray(data.lesson.words)) return null;
  const words = data.lesson.words
    .filter((w) => w?.word && Array.isArray(w.files) && w.files.length >= 3)
    .map((w) => ({ word: String(w.word), wordId: String(w.wordId ?? ""), files: w.files.slice(0, 3).map((f) => String(f)) }));
  if (!words.length) return null;
  return { lessonId: id, lessonTitle: String(data.lesson.lessonTitle ?? id), words };
}

// The word a turn plays: by wordId from the state's snapshot when
// possible (an /editquiz edit mid-quiz must not shift the word under
// the student), else by index.
export function quizLessonWord(lesson, wordId, index) {
  const words = Array.isArray(lesson?.words) ? lesson.words : [];
  if (wordId) {
    const found = words.find((w) => String(w.wordId ?? "") === String(wordId));
    if (found) return found;
  }
  return words[index] ?? null;
}

export function quizTotalMarks(words) {
  return (Array.isArray(words) ? words.length : 0) * ORAL_QUIZ_MARKS_PER_WORD;
}

// Shuffle the 3 variant indices so the correct recording lands in a random
// slot each attempt (students must listen, not memorize a position).
// Returns { order, correctPos }: order[position] is the variant index played
// at that position; correctPos is the position holding variant 0.
export function shuffleQuizOrder(random = Math.random) {
  const order = [0, 1, 2];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, correctPos: order.indexOf(0) };
}

// Quiz state (parity slice — NO audio in it, see the header):
// {lessonId, lessonTitle, words:[{word, wordId}], wordIndex, order,
// correctPos, awaiting:"answer"|"record", marks:[{answer, record}]}.
export function newQuizState({ lessonId, lessonTitle, words, wordIndex = 0, order = [0, 1, 2], correctPos = 0, awaiting = "answer", marks = [] } = {}) {
  return {
    lessonId,
    lessonTitle,
    words: (Array.isArray(words) ? words : []).map((w) => ({ word: String(w?.word ?? ""), wordId: String(w?.wordId ?? "") })),
    wordIndex,
    order,
    correctPos,
    awaiting,
    marks,
  };
}

// The ordered message list a word turn sends (task "oralquiz-word"):
// voice bytes, its number caption, voice bytes, its number caption,
// voice bytes, its number caption, then the question. The captions
// are separate text messages — Messenger audio attachments carry no
// caption. The audio rides as base64 (decoded + uploaded by the task
// executor); the state never holds it.
export function quizWordMessages(word, order) {
  const files = Array.isArray(word?.files) ? word.files : [];
  const messages = [];
  (Array.isArray(order) ? order : [0, 1, 2]).forEach((variant, position) => {
    const b64 = files[variant];
    if (typeof b64 !== "string" || !b64) return;
    messages.push({ kind: "audioBytes", base64: b64, contentType: "audio/ogg" });
    messages.push({ kind: "text", text: ORAL_QUIZ_SLOT_CAPTIONS[position] });
  });
  messages.push({ kind: "text", text: quizAnswerQuestionText(word?.word ?? "") });
  return messages;
}

export function base64ToBytes(b64) {
  const text = atob(String(b64 ?? ""));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

export function quizAnswerQuestionText(word) {
  return `🎙 كلمة ${word} — اسمع التلات نطقات اللي فوق، وبعدين ابعت رقم النطق الصح: ١ أو ٢ أو ٣.`;
}

export function quizAnswerReaskText() {
  return "⚠️ ابعت رقم ١ أو ٢ أو ٣.";
}

// A bare number reply: "١"/"2" → slot 0/1/2. Anything else → null
// (the wait stays open and the student is re-asked). Arabic-Indic,
// Persian and fullwidth digits fold to Western first, like every
// number in this bot.
export function parseQuizAnswer(text) {
  const folded = String(text ?? "")
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[０-９]/gu, (d) => String(d.charCodeAt(0) - 0xff10))
    .trim();
  if (!/^[123]$/u.test(folded)) return null;
  return Number(folded) - 1;
}

export function quizRecordPromptText(word) {
  return `🎙 دلوقتي انطق كلمة ${word} وسجّلها هنا.\n(للإلغاء: /cancel)`;
}

export function quizAnswerFeedbackText(word, chosenPos, correctPos) {
  const line = chosenPos === correctPos
    ? `✅ صح! النطق رقم ${correctPos + 1} هو الصح.`
    : `❌ غلط — النطق الصح هو رقم ${correctPos + 1}.`;
  return `${line}\n\n${quizRecordPromptText(word)}`;
}

export function quizRejectedText(word, reason) {
  if (reason === "short") return `⚠️ التسجيل قصير جدًا — انطق كلمة ${word} وسجّل تاني.`;
  if (reason === "long") return `⚠️ التسجيل طويل جدًا — انطق كلمة ${word} مرة واحدة بس وسجّل تاني.`;
  return `⚠️ التسجيل مش واضح — انطق كلمة ${word} وسجّل تاني.`;
}

export function quizFinalText(score, total, marks, words, lessonTitle) {
  const lines = [`🏁 خلصت اختبار الشفوي لدرس «${lessonTitle}»!`, `جبت ${score} من ${total} درجة.`, ""];
  const list = Array.isArray(words) ? words : [];
  for (let i = 0; i < list.length; i += 1) {
    const mark = marks?.[i] ?? { answer: 0, record: 0 };
    lines.push(`${list[i].word}: ${(mark.answer ?? 0) + (mark.record ?? 0)}/2`);
  }
  return lines.join("\n");
}

export function quizResultKey(userId) {
  return `${ORAL_QUIZ_RESULT_PREFIX}${userId}`;
}

// The DO-backed results store is the parity module's adminStore
// ({ get, put } — null on a miss). Same shape as Telegram's
// oral:quiz:<userId> record: { userId, name, lessons: { lessonId:
// { score, total, marks, attempts, at } } }.
export async function getOralQuizResult(store, userId) {
  if (!store?.get) return null;
  try {
    const value = await store.get(quizResultKey(userId));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

// A retake overwrites the lesson entry (attempts counts every finished run).
export async function saveOralQuizResult(store, userId, name, lessonId, score, total, marks) {
  const key = quizResultKey(userId);
  const record = (await getOralQuizResult(store, userId)) ?? { userId: String(userId), name: String(name ?? ""), lessons: {} };
  if (!record.lessons || typeof record.lessons !== "object") record.lessons = {};
  const previous = record.lessons[lessonId];
  record.lessons[lessonId] = {
    score,
    total,
    marks,
    attempts: (previous?.attempts ?? 0) + 1,
    at: new Date().toISOString(),
  };
  if (name) record.name = String(name);
  if (store?.put) await store.put(key, record);
  return record;
}

export function quizAlreadyDoneText(lessonTitle, score, total) {
  return `✅ انت خلصت اختبار الشفوي لدرس «${lessonTitle}» قبل كده — جبت ${score} من ${total} درجة.\nالاختبار الشفوي لكل درس بيتعمل مرة واحدة بس.`;
}

// One attempt per lesson: a COMPLETED result for the lesson, or null.
// An abandoned attempt (state but no saved result) does not count.
// The admin is exempt (trial) — the caller checks isAdmin first.
export async function quizLessonCompleted(store, userId, lessonId) {
  const done = (await getOralQuizResult(store, userId))?.lessons?.[String(lessonId)];
  return done ? { score: done.score ?? 0, total: done.total ?? 0 } : null;
}

// ---------------------------------------------------------------------------
// Recording validation (metadata only — the recording is never kept)
// ---------------------------------------------------------------------------

export const QUIZ_RECORD_MIN_BYTES = 1000;
export const QUIZ_RECORD_MIN_SECONDS = 2;
export const QUIZ_RECORD_MAX_SECONDS = 60;
export const QUIZ_RECORD_MAX_BYTES = 10 * 1024 * 1024;

// Duration of an MP4/M4A file from its mvhd box (timescale + duration),
// in seconds. Messenger voice notes are MP4/AAC. The mvhd box sits
// inside moov, which is usually first (faststart) but may sit after
// the media data — scan the whole buffer for the marker. Returns null
// when no well-formed mvhd is found (fail open: the caller accepts on
// size alone). Pure, so tests feed synthetic boxes.
export function parseMp4Duration(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  if (data.length < 32) return null;
  // Find "mvhd" (0x6d766864).
  let at = -1;
  for (let i = 0; i + 4 <= data.length; i += 1) {
    if (data[i] === 0x6d && data[i + 1] === 0x76 && data[i + 2] === 0x68 && data[i + 3] === 0x64) { at = i; break; }
  }
  if (at < 0) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const read32 = (offset) => (offset + 4 <= data.length ? view.getUint32(offset, false) : 0);
  const version = data[at + 4] ?? 0;
  if (version === 1) {
    // v1: creation(8) + modification(8) + timescale(4) + duration(8).
    const timescale = read32(at + 20);
    if (!timescale) return null;
    const hi = read32(at + 24);
    const lo = read32(at + 28);
    const duration = hi * 0x100000000 + lo;
    if (!Number.isFinite(duration) || duration < 0) return null;
    return duration / timescale;
  }
  if (version === 0) {
    // v0: creation(4) + modification(4) + timescale(4) + duration(4).
    const timescale = read32(at + 12);
    const duration = read32(at + 16);
    if (!timescale || !Number.isFinite(duration)) return null;
    return duration / timescale;
  }
  return null;
}

// Validate downloaded recording bytes: { ok } or { ok: false, reason:
// "short" | "long" }. Size first (≥ 1 KB), then the mvhd duration
// when one parses (2–60 s); an unparseable container fails open on
// size alone — a real recording is never rejected for an unreadable
// header. Oversize (> 10 MB) is "long".
export function validateQuizRecording(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  if (!data.length || data.byteLength < QUIZ_RECORD_MIN_BYTES) return { ok: false, reason: "short" };
  if (data.byteLength > QUIZ_RECORD_MAX_BYTES) return { ok: false, reason: "long" };
  const seconds = parseMp4Duration(data);
  if (seconds == null) return { ok: true, durationSeconds: null };
  if (seconds < QUIZ_RECORD_MIN_SECONDS) return { ok: false, reason: "short", durationSeconds: seconds };
  if (seconds > QUIZ_RECORD_MAX_SECONDS) return { ok: false, reason: "long", durationSeconds: seconds };
  return { ok: true, durationSeconds: seconds };
}
