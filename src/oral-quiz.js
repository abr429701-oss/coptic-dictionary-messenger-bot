// Oral quiz (اختبار الشفوي) — Messenger twin of the Telegram flow
// (~/workspace/final-code-fix/src/oral-quiz.js), open to all students
// since 30 Nov 2026 (was an admin-only trial).
//
// SINGLE-VOICE design (user order 2026-11-29, replaces the 3-separate-
// voices design everywhere): the admin records ONE voice per word,
// speaking the numbers himself — "واحد [النطق الأول]، اتنين [النطق
// التاني]، تلاتة [النطق التالت]" — in a single file. The student listens
// to that one voice and answers with a TEXT reply carrying the number
// (Messenger has no poll mechanism — Telegram's quiz poll is replaced
// by a number reply, evaluated here), then records the word
// immediately. Each word is worth 2 marks: 1 for the answer + 1 for the
// recording. The recording is validated by metadata only (2–60 s,
// ≥ 1 KB) and is never kept. correctSlot is the recording's fixed
// correct number (0|1|2) — NO shuffling: the single voice fixes the
// order.
//
// Data source (29 Nov 2026, user order — /addquiz additions MUST reach
// Messenger): the Telegram Worker's LIVE /quiz-data endpoint, the ONLY
// quiz-data source — no bundled JSON copy, no auto-sync of
// data/oral-quiz.json. The endpoint serves every /addquiz builder
// lesson, always current with no re-deploy:
//   GET /quiz-data → {ok, lessons:[{lessonId, lessonTitle, wordCount}]}
//   GET /quiz-data?lesson=<id> → {ok, lesson:{lessonId, lessonTitle,
//     words:[{word, wordId, audio, correctSlot}]}}
// where audio is the single voice as ONE base64 string and correctSlot
// is 0|1|2. Auth is the shared GETCODE_REGISTRY_SECRET (Bearer). The
// call goes through the TELEGRAM_BOT service binding (a Worker cannot
// fetch another Worker on the same account via its public
// *.workers.dev URL — Cloudflare error 1042), exactly like the
// registry fetch: an absolute-URL Request, no AbortSignal. If the
// endpoint is unreachable or returns no-lesson, the quiz is
// unavailable — said plainly, never a crash and never a stale fallback.
// The old 3-file shape ({files:[...]}) is OBSOLETE: the loader drops
// old-shape words, so a lesson has no quiz data until the admin
// re-records its words with the new /addquiz (L1_03 currently has
// none).
//
// Audio handling: the full lesson is fetched ONCE at quiz start and
// kept in the quiz state — a 4-word single-voice lesson is ~45 KB of
// base64, well under the 128 KB DO value limit, so the per-word
// re-fetch from the 3-voice build is gone. The state keeps the word
// list WITH its audio (word + wordId + audio + correctSlot); each
// word's base64 rides the word task ("oralquiz-word") in the same
// request that plays it. The task executor (src/messenger-core.js)
// decodes the base64 and uploads the bytes — no reliance on Meta
// fetching a URL.
//
// Shared cross-bot state (2026-11-29, keyed by the student's CODE):
// progress + completion live on the Telegram Worker, reached through
// the same binding + Bearer:
//   GET /quiz-progress?code=<code>&lesson=<lessonId>
//     → {ok, found, completed:{score,total,at}|null,
//        progress:{lessonId,wordIndex,marks,score,total,updatedAt}|null}
//       wordIndex is the NEXT word to solve.
//   POST /quiz-progress {code, lessonId, wordIndex, marks, score, total}
//     → {ok, progress} — saved after EACH solved word.
//   POST /quiz-done {code, lessonId, score, total}
//     → {ok, done} — saved at quiz end (also deletes the progress
//       record). Marks cross the wire as [{poll:0|1, record:0|1}, …]
//       (Telegram's shape); locally they are {answer, record} — the
//       toSharedMarks / fromSharedMarks mappers convert at the edge.
// A student with no code has no shared state (per-platform only).
// The per-platform results stay in this Worker's DO under
// oral:quiz:<psid> (the adminStore dep), mirroring Telegram's
// oral:quiz:<userId> shape — the local layer underneath the shared
// one.
//
// Per-word Shafawy posting (2026-11-29): after EACH solved word (pick
// + recording both done) the RUNNING lesson score is POSTed to the
// Shafawy Sheet via the existing shafawy-sheet.js task (platform
// "مسنجر", fire-and-forget — a Sheet failure never changes the
// reply). The macro upserts by code+lesson and recomputes the total,
// so repeated increasing posts are safe and the final post is
// idempotent.
//
// Differences from Telegram, all Messenger-shaped:
// - No poll: the answer is a bare number ("١" / "2"), parsed by
//   parseQuizAnswer (Arabic-Indic digits folded, like every number
//   in this bot). A non-number while awaiting an answer re-asks.
// - No ctx.waitUntil / inBackground: the word's voice rides a plan
//   task ("oralquiz-word") so the SAME order lands on both live
//   paths — the Botcake envelope carries no voices, and the webhook
//   path sends plan texts before tasks. The task sends the voice and
//   the question, in order, directly. The per-word grade rides the
//   same word task (task.grade); the final grade rides the finish
//   task ("oralquiz-grade").
// - Recording validation: Messenger's webhook audio attachment
//   carries no duration metadata, so the duration is read from the
//   MP4 container's mvhd box (best effort — unparseable means accept
//   on size alone, fail open, never reject a real recording).

export const ORAL_QUIZ_BUTTON = "🎙 اختبار الشفوي";
export const ORAL_QUIZ_LESSON_ID = "m_learn_l1_03";
export const ORAL_QUIZ_MARKS_PER_WORD = 2;
export const ORAL_QUIZ_RESULT_PREFIX = "oral:quiz:";
export const ORAL_QUIZ_CANCEL_TEXT = "✅ تم إلغاء اختبار الشفوي.";
export const ORAL_QUIZ_NO_LESSON_TEXT = "افتح درس فيه اختبار شفوي الأول، وبعدين اختار «🎙 اختبار الشفوي».";
export const ORAL_QUIZ_UNAVAILABLE_TEXT = "⚠️ الاختبار الشفوي غير متاح حاليًا — جرّب لاحقًا.";
// No quiz words recorded for this lesson yet (a FRESH list says so —
// never use this text when the list fetch itself failed; that case is
// ORAL_QUIZ_UNAVAILABLE_TEXT above). Same pinned text as WhatsApp.
export const ORAL_QUIZ_NO_WORDS_TEXT = "🎙 اختبار الشفوي لسه مفيهوش كلمات في الدرس ده.";

// Live quiz endpoints on the Telegram Worker (see the header).
// The binding fetch rewrites the public host to the internal one;
// the public URL here is only the address shape it expects.
export const QUIZ_DATA_BASE_URL = "https://coptic-dictionary-bot.abr429701.workers.dev";
export const QUIZ_DATA_PATH = "/quiz-data";
export const QUIZ_PROGRESS_PATH = "/quiz-progress";
export const QUIZ_DONE_PATH = "/quiz-done";

// One endpoint call (GET or POST with a JSON body). The detailed
// form reports WHY a call failed ({ data, error }) so a caller that
// must decide on fresh data can log the actual error and fall back
// to a cached value instead of failing silently; the plain form
// keeps the old contract (null on any failure — fail open). No
// AbortSignal in the init: the service binding rejects it, so a
// timeout (opts.timeoutMs) is a Promise.race that leaves the
// in-flight call alone. The error string never carries the secret.
async function quizEndpointCallDetailed(path, { method = "GET", body = null, baseUrl, secret, fetchImpl, timeoutMs = 0 } = {}) {
  const key = String(secret ?? "").trim();
  if (!key) return { data: null, error: "no secret configured" };
  const fetchFn = fetchImpl ?? globalThis.fetch;
  let timer = null;
  try {
    const call = fetchFn(`${String(baseUrl ?? QUIZ_DATA_BASE_URL).replace(/\/$/, "")}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        ...(body != null ? { "content-type": "application/json" } : {}),
      },
      ...(body != null ? { body: JSON.stringify(body) } : {}),
    });
    let resp;
    if (Number(timeoutMs) > 0) {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${Number(timeoutMs)}ms`)), Number(timeoutMs));
      });
      try {
        resp = await Promise.race([call, timeout]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } else {
      resp = await call;
    }
    if (!resp?.ok) return { data: null, error: `HTTP ${resp?.status ?? "unknown"}` };
    try {
      return { data: await resp.json(), error: null };
    } catch {
      return { data: null, error: "unparsable body" };
    }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : "unknown error" };
  }
}

async function quizEndpointCall(path, opts = {}) {
  const { data } = await quizEndpointCallDetailed(path, opts);
  return data;
}

// Lessons with quiz data: [{lessonId, lessonTitle, wordCount}].
// Null when the endpoint cannot be reached (the menu then shows no
// quiz button — never a stale list). The detailed form also reports
// the failure reason ({ lessons, error }) for callers that fall back
// to a cache and must log the actual error.
export async function listQuizLessons(opts = {}) {
  const { lessons } = await listQuizLessonsDetailed(opts);
  return lessons;
}

export async function listQuizLessonsDetailed(opts = {}) {
  const { data, error } = await quizEndpointCallDetailed(QUIZ_DATA_PATH, opts);
  if (!data || data.ok !== true || !Array.isArray(data.lessons)) {
    return { lessons: null, error: error ?? "bad /quiz-data response" };
  }
  return {
    lessons: data.lessons
      .filter((l) => l?.lessonId)
      .map((l) => ({ lessonId: String(l.lessonId), lessonTitle: String(l.lessonTitle ?? l.lessonId), wordCount: Number(l.wordCount ?? 0) })),
    error: null,
  };
}

// A valid new-shape word: one single voice as base64 + a correct slot
// 0|1|2. Anything else (notably the old {files:[...]} shape) is not a
// quiz word and is dropped by the loader — never served.
export function isValidQuizWord(word) {
  if (!word || typeof word !== "object") return false;
  if (typeof word.word !== "string" || !word.word.trim()) return false;
  if (typeof word.wordId !== "string" || !word.wordId) return false;
  if (typeof word.audio !== "string" || !word.audio) return false;
  return Number.isInteger(word.correctSlot) && word.correctSlot >= 0 && word.correctSlot <= 2;
}

export function normalizeQuizWord(word, index = 0) {
  if (!word || typeof word !== "object") return null;
  const normalized = {
    word: String(word.word ?? "").trim(),
    wordId: String(word.wordId ?? "") || `w${index}`,
    audio: String(word.audio ?? ""),
    correctSlot: Number.isInteger(word.correctSlot) ? word.correctSlot : -1,
  };
  return isValidQuizWord(normalized) ? normalized : null;
}

// One full lesson: {lessonId, lessonTitle, words:[{word, wordId,
// audio, correctSlot}]}. Null on no-lesson or any failure.
export async function fetchQuizLesson(lessonId, opts = {}) {
  const id = String(lessonId ?? "").trim();
  if (!id) return null;
  const data = await quizEndpointCall(`${QUIZ_DATA_PATH}?lesson=${encodeURIComponent(id)}`, opts);
  if (!data || data.ok !== true || !data.lesson || !Array.isArray(data.lesson.words)) return null;
  const words = data.lesson.words.map((w, i) => normalizeQuizWord(w, i)).filter(Boolean);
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

// Total score of a marks list. Tolerates both the local shape
// ({answer, record}) and the shared shape ({poll, record}).
export function quizScore(marks = []) {
  return (Array.isArray(marks) ? marks : []).reduce(
    (sum, m) => sum + ((m?.answer ?? m?.poll ?? 0) === 1 ? 1 : 0) + ((m?.record ?? 0) === 1 ? 1 : 0),
    0,
  );
}

// Quiz state (audio lives IN it — see the header; one lesson is
// ~45 KB base64, well under the 128 KB DO value limit):
// {lessonId, lessonTitle, words:[{word, wordId, audio, correctSlot}],
//  wordIndex, correctSlot, awaiting:"answer"|"record",
//  marks:[{answer, record}], code, studentName}.
export function newQuizState({ lessonId, lessonTitle, words, wordIndex = 0, correctSlot = null, awaiting = "answer", marks = [], code = "", studentName = "" } = {}) {
  return {
    lessonId,
    lessonTitle,
    words: (Array.isArray(words) ? words : []).map((w) => ({
      word: String(w?.word ?? ""),
      wordId: String(w?.wordId ?? ""),
      audio: String(w?.audio ?? ""),
      correctSlot: Number.isInteger(w?.correctSlot) ? w.correctSlot : -1,
    })),
    wordIndex,
    correctSlot,
    awaiting,
    marks,
    code: String(code ?? ""),
    studentName: String(studentName ?? ""),
  };
}

// The ordered message list a word turn sends (task "oralquiz-word"):
// an optional leading text (the resume notice), then the ONE voice,
// then the question. The audio rides as base64 (decoded + uploaded
// by the task executor); the state holds it, the envelope never does.
export function quizWordMessages(word, leadingText = null) {
  const messages = [];
  if (typeof leadingText === "string" && leadingText) messages.push({ kind: "text", text: leadingText });
  if (typeof word?.audio === "string" && word.audio) {
    messages.push({ kind: "audioBytes", base64: word.audio, contentType: "audio/ogg" });
  }
  messages.push({ kind: "text", text: quizAnswerQuestionText(word?.word ?? "") });
  return messages;
}

export function base64ToBytes(b64) {
  const text = atob(String(b64 ?? ""));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

// The prompt (user order 2026-11-29): with ONE voice there are no
// "three pronunciations above" — it refers to the single voice.
export function quizAnswerQuestionText(word) {
  return `🎙 كلمة ${word} — اسمع الفويس، وبعدين ابعت رقم النطق الصح: ١ أو ٢ أو ٣.`;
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

export function quizAnswerFeedbackText(word, chosenPos, correctSlot) {
  const line = chosenPos === correctSlot
    ? `✅ صح! النطق رقم ${correctSlot + 1} هو الصح.`
    : `❌ غلط — النطق الصح هو رقم ${correctSlot + 1}.`;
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
    lines.push(`${list[i].word}: ${((mark.answer ?? mark.poll ?? 0) + (mark.record ?? 0))}/2`);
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

export function quizResumeText(lessonTitle, wordIndex) {
  return `▶️ هنكمل اختبار الشفوي لدرس «${lessonTitle}» من الكلمة رقم ${wordIndex + 1}.`;
}

// One attempt per lesson: a COMPLETED result for the lesson, or null.
// An abandoned attempt (state but no saved result) does not count.
// The admin is exempt (trial) — the caller checks isAdmin first.
export async function quizLessonCompleted(store, userId, lessonId) {
  const done = (await getOralQuizResult(store, userId))?.lessons?.[String(lessonId)];
  return done ? { score: done.score ?? 0, total: done.total ?? 0 } : null;
}

// ---------------------------------------------------------------------------
// Shared cross-bot quiz state (2026-11-29) — the Telegram Worker's
// /quiz-progress + /quiz-done endpoints, via the service binding.
// Marks cross the wire as [{poll:0|1, record:0|1}, …] (Telegram's
// shape); locally they are {answer, record}.
// ---------------------------------------------------------------------------

export function isValidQuizCode(code) {
  return /^\d{6,10}$/u.test(String(code ?? "").trim());
}

// Local marks → shared marks.
export function toSharedMarks(marks) {
  return (Array.isArray(marks) ? marks : []).map((m) => ({
    poll: (m?.answer ?? m?.poll ?? 0) === 1 ? 1 : 0,
    record: (m?.record ?? 0) === 1 ? 1 : 0,
  }));
}

// Shared marks → local marks.
export function fromSharedMarks(marks) {
  return (Array.isArray(marks) ? marks : []).map((m) => ({
    answer: m?.poll === 1 ? 1 : 0,
    record: m?.record === 1 ? 1 : 0,
  }));
}

// Read both halves at once: { done, progress }, each null when absent.
// Never throws — an unreachable endpoint reads as "no shared state".
export async function getSharedQuizState(opts, code, lessonId) {
  const empty = { done: null, progress: null };
  if (!isValidQuizCode(code) || !lessonId) return empty;
  const data = await quizEndpointCall(
    `${QUIZ_PROGRESS_PATH}?code=${encodeURIComponent(String(code).trim())}&lesson=${encodeURIComponent(String(lessonId))}`,
    opts,
  );
  if (!data || data.ok !== true) return empty;
  const doneRaw = data.completed ?? null;
  const progressRaw = data.progress ?? null;
  const done = doneRaw && typeof doneRaw === "object" && Number.isFinite(Number(doneRaw.score))
    ? { score: Number(doneRaw.score), total: Number(doneRaw.total), at: String(doneRaw.at ?? "") }
    : null;
  const progress = progressRaw && typeof progressRaw === "object" && Number.isInteger(progressRaw.wordIndex) && progressRaw.wordIndex >= 0
    ? {
      lessonId: String(lessonId),
      wordIndex: progressRaw.wordIndex,
      marks: fromSharedMarks(progressRaw.marks),
      score: Number(progressRaw.score ?? quizScore(progressRaw.marks)),
      total: Number(progressRaw.total ?? 0),
      updatedAt: String(progressRaw.updatedAt ?? ""),
    }
    : null;
  return { done, progress };
}

// Save progress after a word is solved (answer + recording both
// done). wordIndex is the NEXT word to solve. Returns the saved
// progress, or null when the code/lesson is invalid or the endpoint
// is unreachable (fail open — the quiz continues locally).
export async function saveSharedQuizProgress(opts, code, lessonId, { wordIndex, marks, score, total }) {
  if (!isValidQuizCode(code) || !lessonId || !Number.isInteger(wordIndex) || wordIndex < 0) return null;
  const data = await quizEndpointCall(QUIZ_PROGRESS_PATH, {
    ...opts,
    method: "POST",
    body: {
      code: String(code).trim(),
      lessonId: String(lessonId),
      wordIndex,
      marks: toSharedMarks(marks),
      score: Number(score ?? quizScore(marks)),
      total: Number(total ?? 0),
    },
  });
  return data?.ok === true ? (data.progress ?? null) : null;
}

// Mark a lesson completed for the code (at quiz end) and clear any
// in-progress record, so a later start blocks instead of resuming.
// Returns the saved done record, or null on invalid input /
// unreachable endpoint.
export async function saveSharedQuizDone(opts, code, lessonId, { score, total }) {
  if (!isValidQuizCode(code) || !lessonId) return null;
  const data = await quizEndpointCall(QUIZ_DONE_PATH, {
    ...opts,
    method: "POST",
    body: { code: String(code).trim(), lessonId: String(lessonId), score: Number(score ?? 0), total: Number(total ?? 0) },
  });
  return data?.ok === true ? (data.done ?? null) : null;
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
    // v1: version/flags(4) + creation(8) + modification(8) + timescale(4) + duration(8).
    const timescale = read32(at + 24);
    if (!timescale) return null;
    const hi = read32(at + 28);
    const lo = read32(at + 32);
    const duration = hi * 0x100000000 + lo;
    if (!Number.isFinite(duration) || duration < 0) return null;
    return duration / timescale;
  }
  if (version === 0) {
    // v0: version/flags(4) + creation(4) + modification(4) + timescale(4) + duration(4).
    const timescale = read32(at + 16);
    const duration = read32(at + 20);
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
