// Oral attendance (إثبات حضور الشفوي, admin-only trial, 2026-11-29) —
// pure helpers + prompt/accept/reject texts for src/oral-attendance.js.
// The voice validation itself is validateQuizRecording (src/oral-quiz.js,
// covered by test/oral-quiz.test.js); the flow through the parity
// handlers is covered by test/messenger-parity.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ORAL_RECORD_BUTTON, ORAL_MIN_SECONDS, ORAL_MAX_SECONDS, ORAL_MIN_FILE_SIZE,
  findOralLesson, lessonHasOral, oralLessonTitle,
  oralRecordChoiceText, oralPromptText, oralAcceptedText, oralRejectedText,
  ORAL_ALREADY_TEXT, ORAL_CANCEL_TEXT, ORAL_NO_LESSON_TEXT,
  ORAL_LESSON_HAS_NO_ORAL_TEXT,
} from "../src/oral-attendance.js";
import { LEARN_LEVELS } from "../src/learn-manifest.js";
import { findLesson } from "../src/messenger-parity.js";

test("findOralLesson / lessonHasOral: only L1 03–17 have an oral paper", () => {
  assert.equal(findOralLesson("m_learn_l1_03", LEARN_LEVELS)?.id, "m_learn_l1_03");
  assert.equal(findOralLesson("m_learn_l1_17", LEARN_LEVELS)?.id, "m_learn_l1_17");
  // findOralLesson is a plain lookup — any lesson id resolves; whether
  // the lesson HAS an oral paper is lessonHasOral's job.
  assert.equal(findOralLesson("m_learn_l1_01", LEARN_LEVELS)?.id, "m_learn_l1_01");
  assert.equal(findOralLesson("m_learn_l2_01", LEARN_LEVELS)?.id, "m_learn_l2_01");
  assert.equal(findOralLesson("m_learn_nope", LEARN_LEVELS), null);
  assert.equal(lessonHasOral(findLesson("m_learn_l1_03", LEARN_LEVELS).lesson), true);
  assert.equal(lessonHasOral(findLesson("m_learn_l1_01", LEARN_LEVELS).lesson), false);
  assert.equal(lessonHasOral(findLesson("m_learn_l2_06", LEARN_LEVELS).lesson), false);
  assert.equal(lessonHasOral(null), false);
  // The title carries the level prefix, like Telegram's lesson titles.
  assert.equal(oralLessonTitle("m_learn_l1_03"), "المستوى الأول — الدرس الاول");
  // An unknown id comes back as-is (the caller then reports no-lesson).
  assert.equal(oralLessonTitle("m_learn_nope"), "m_learn_nope");
});

test("oral texts: prompt names the 3 words, accepted names the lesson, rejected names the reason", () => {
  assert.equal(ORAL_RECORD_BUTTON, "🎙 سجّل الشفوي");
  assert.equal(ORAL_MIN_SECONDS, 2);
  assert.equal(ORAL_MAX_SECONDS, 60);
  assert.equal(ORAL_MIN_FILE_SIZE, 1000);
  assert.match(oralRecordChoiceText("الدرس الاول"), /🎙 سجّل الشفوي؟/u);
  assert.match(oralRecordChoiceText("الدرس الاول"), /«الدرس الاول»/u);
  assert.match(oralPromptText("الدرس الاول"), /3 كلمات/u);
  assert.match(oralPromptText("الدرس الاول"), /«الدرس الاول»/u);
  assert.match(oralAcceptedText("الدرس الاول"), /تم تسجيل حضورك في «الدرس الاول»/u);
  assert.match(oralRejectedText("short"), /قصير جدًا/u);
  assert.match(oralRejectedText("long"), /طويل جدًا/u);
  // Any other reason falls back to the generic unclear-recording text.
  assert.match(oralRejectedText("tiny"), /مش واضح/u);
  assert.match(oralRejectedText("missing"), /مش واضح/u);
  assert.equal(ORAL_ALREADY_TEXT, "انت سجلت الدرس ده خلاص");
  assert.match(ORAL_CANCEL_TEXT, /تم إلغاء تسجيل الشفوي/u);
  assert.match(ORAL_NO_LESSON_TEXT, /افتح درس فيه ورقة الشفوي/u);
  assert.equal(ORAL_LESSON_HAS_NO_ORAL_TEXT, "الدرس ده مفيهوش ورقة شفوي.");
});
