// src/oral-attendance.js — oral attendance (إثبات حضور الشفوي) for the
// Messenger bot. Telegram twin (final-code-fix src/oral-attendance.js):
// per lesson the student opens that lesson's ورقة الشفوي (the "🗣 الشفوي"
// photo), reads 3 words from it and records them as a voice message. The
// bot verifies AUTOMATICALLY from the recording's bytes only (the shared
// validateQuizRecording in oral-quiz.js: size ≥ 1 KB, and the MP4 mvhd
// duration when one parses, 2–60 s — Messenger has no duration metadata
// on the attachment, so the duration check is best-effort and fails
// open on size alone). No pronunciation grading, no human listening,
// and nothing is kept — the recording is not stored at all; only the
// attendance mark is saved, once per lesson, in the per-user parity
// state (per-platform — NOT shared with Telegram/WhatsApp).
//
// Honest limit: bytes cannot prove the recording actually contains the
// 3 words, or that it is not silence — a silent recording of plausible
// length would pass. The check proves a real voice message of plausible
// length was sent, nothing more.
//
// Admin-only trial (user order 2026-11-28): the "🎙 سجّل الشفوي" quick
// reply is hidden from students, and a typed copy of its label from
// anyone else is ignored silently. Open to students only on the user's
// word.

import { LEARN_LEVELS } from "./learn-manifest.js";

export const ORAL_RECORD_BUTTON = "🎙 سجّل الشفوي";
export const ORAL_MIN_SECONDS = 2;
export const ORAL_MAX_SECONDS = 60;
// Bytes: a real 2s Opus voice message is several KB; under 1KB is an
// empty/broken upload, not a recording.
export const ORAL_MIN_FILE_SIZE = 1000;

export function findOralLesson(lessonId, levels = LEARN_LEVELS) {
  const id = String(lessonId ?? "").trim();
  if (!id) return null;
  for (const level of levels ?? []) {
    const lesson = (level?.lessons ?? []).find((l) => l?.id === id);
    if (lesson) return lesson;
  }
  return null;
}

// A lesson has a ورقة شفوي when its manifest items include the "oral" photo.
export function lessonHasOral(lesson) {
  return Array.isArray(lesson?.items) && lesson.items.some((item) => item?.key === "oral");
}

export function oralLessonTitle(lessonId, levels = LEARN_LEVELS) {
  const id = String(lessonId ?? "").trim();
  for (const level of levels ?? []) {
    const lesson = (level?.lessons ?? []).find((l) => l?.id === id);
    if (lesson) return `${level?.title ?? ""} — ${lesson.title}`.replace(/^ — /u, "");
  }
  return id;
}

// The choice text under the oral-paper photo: the record quick reply
// offers this; tapping it starts the wait and the prompt below goes out.
export function oralRecordChoiceText(lessonTitle) {
  return `🎙 سجّل الشفوي؟\nاقرأ 3 كلمات من ورقة الشفوي في درس «${lessonTitle}» وسجّلهم صوتيًا هنا.`;
}

export function oralPromptText(lessonTitle) {
  return `🎙 افتح ورقة الشفوي «🗣 الشفوي» في درس «${lessonTitle}»، واقرأ منها 3 كلمات وسجّلهم صوتيًا هنا.\n(للإلغاء: /cancel)`;
}

export function oralAcceptedText(lessonTitle) {
  return `✅ تم تسجيل حضورك في «${lessonTitle}».`;
}

export function oralRejectedText(reason) {
  if (reason === "short") return "⚠️ التسجيل قصير جدًا — اقرأ 3 كلمات من ورقة الشفوي وسجّل تاني.";
  if (reason === "long") return "⚠️ التسجيل طويل جدًا — اقرأ 3 كلمات بس من ورقة الشفوي وسجّل تاني.";
  return "⚠️ التسجيل مش واضح — سجّل تاني.";
}

export const ORAL_ALREADY_TEXT = "انت سجلت الدرس ده خلاص";

export const ORAL_CANCEL_TEXT = "✅ تم إلغاء تسجيل الشفوي.";

export const ORAL_NO_LESSON_TEXT = "افتح درس فيه ورقة الشفوي الأول، وبعدين اضغط «🎙 سجّل الشفوي».";

export const ORAL_LESSON_HAS_NO_ORAL_TEXT = "الدرس ده مفيهوش ورقة شفوي.";
