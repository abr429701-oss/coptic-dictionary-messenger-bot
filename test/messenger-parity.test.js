// Messenger parity (learn / certificates / get-code / full admin) —
// unit tests for src/messenger-parity.js. No live network: every live
// source (cert Sheets, Apps Script macro, exam Forms, DO store) is a
// fake injected through createMessengerParity(deps).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createMessengerParity,
  ADMIN_AUDIT,
  ADMIN_CATEGORIES,
  ADMIN_COMMANDS,
  ADMIN_DISPATCH_COMMANDS,
  adminAuditCounts,
  adminCommandStatus,
  levelMenuItems,
  levelsText,
  levelMenuText,
  parityHelpText,
  parityWelcomeText,
  mainMenuText,
  sharePlan,
  linksPlan,
  LINKS_TEXT,
  donatePlan,
  DONATE_TEXT,
  splitShareText,
  SHARE_TEXT,
  SHARE_POSTER_URL,
  SHARE_CLOSING_TEXT,
  adminMenuText,
  lessonPlan,
  findLesson,
  LESSON_ORAL_BUTTON,
  LESSON_EXAM_BUTTON,
  LESSON_EXERCISE_BUTTON,
  lessonChoiceItems,
  lessonChoiceText,
  r2UrlFor,
  codeMatches,
  bakedPatternFor,
  examUrlFor,
  normalizeGetCodePhoneMsgr,
  getCodePhoneValidMsgr,
  foldDigits,
  isCertCodeShape,
  directLine,
  directLines,
  certResultToPlan,
  parseBanArgs,
  normalizeTargetPsid,
  formatUsersList,
  formatBansList,
  resolveMenuNumber,
  LEARN_APP_URL,
  R2_MEDIA_BASE_URL,
} from "../src/messenger-parity.js";
import { LEARN_LEVELS } from "../src/learn-manifest.js";
import { GET_CODE_EXAMPLE_PHOTO_URL } from "../src/getcode.js";
import { createDispatchCommands, PARKED_DISPATCH_MESSAGES } from "../src/dispatch-commands.js";

const ADMIN_PSID = "123456789012345";
const USER_PSID = "987654321098765";

function lastTextWithReplies(plan) {
  const withReplies = (plan.texts ?? []).filter((t) => t.quickReplies?.length);
  assert.equal(withReplies.length, 1, "exactly one text carries quick replies (the last one)");
  assert.equal(withReplies[0], plan.texts[plan.texts.length - 1], "quick replies ride on the LAST text");
  return withReplies[0];
}

// Fake macro implementing the real formula (apps-script/Code.gs
// generateAndStoreCode): code = parseInt(last 8 digits) + 1234567.
function fakeMacro(name, phone) {
  const last8 = String(phone ?? "").slice(-8);
  return { code: String(parseInt(last8, 10) + 1234567), error: null };
}

function makeParity(deps = {}) {
  return createMessengerParity({
    adminPsids: [ADMIN_PSID],
    certLookup: async () => ({ kind: "not-found" }),
    getCode: async (name, phone) => fakeMacro(name, phone),
    macroUrl: "https://macro.test/exec",
    getStats: async () => ({
      recordCount: 17226, totalSearches: 5000, searchesToday: 120,
      users: 42, bans: 1, voicedWords: 15000, emptyMeaning: 3,
      topWords: [{ word: "ⲁⲑⲙⲟϣⲓ", count: 12 }],
      misses: [{ word: "xyz" }],
      topUsers: [{ id: USER_PSID, searches: 30 }],
      usage: { today: 900, total: 8000 },
    }),
    listUsers: async () => ({
      users: [
        { id: USER_PSID, name: "لمياء", username: "lamiaa", blocked: false },
        { id: "111222333", name: "مستخدم محظور", blocked: true },
      ],
      total: 2,
    }),
    listBans: async () => ({ 111222333: { reason: "سبام", until: null } }),
    banUser: async () => true,
    unbanUser: async (psid) => psid === "111222333",
    listRecipients: async () => [USER_PSID, "111222333"],
    getUserRecord: async (psid) => ({
      record: { name: "لمياء", points: 5, warns: [{ at: "2026-11-16T00:00:00.000Z", reason: "اختبار" }], notes: [] },
      history: [{ q: "ⲁⲑⲙⲟϣⲓ" }],
    }),
    updateUserRecord: async () => true,
    deleteUserRecord: async () => true,
    listUserPage: async ({ query } = {}) => ({
      users: query
        ? [{ id: USER_PSID, name: "لمياء", record: { points: 5 } }]
        : [
            { id: USER_PSID, name: "لمياء", record: { points: 5 } },
            { id: "111222333", name: "آخر", record: { points: 2 } },
          ],
      total: 2,
    }),
    ...deps,
  });
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

test("admin audit covers all 332 Telegram commands exactly once, plus 3 Messenger extras", () => {
  const counts = adminAuditCounts();
  assert.equal(counts.total, 335);
  assert.equal(counts.impl, 250);
  assert.equal(counts.dispatch, 12);
  assert.equal(counts.na, 73);
  const seen = new Set();
  for (const row of ADMIN_AUDIT) {
    assert.ok(!seen.has(row.command), `duplicate audit row: ${row.command}`);
    seen.add(row.command);
  }
  for (const cat of ADMIN_CATEGORIES) {
    for (const name of cat.commands) {
      assert.ok(seen.has(name), `category command missing from audit: ${name}`);
    }
  }
  assert.equal(ADMIN_CATEGORIES.length, 13);
  assert.equal(ADMIN_CATEGORIES.reduce((n, c) => n + c.commands.length, 0), 332);
});

test("admin audit statuses: Telegram-only, dispatch, and implemented samples", () => {
  assert.equal(adminCommandStatus("menuadmin").status, "na");
  assert.match(adminCommandStatus("menuadmin").reason, /تيليجرام/u);
  assert.equal(adminCommandStatus("livemon").status, "impl", "live monitor is implemented (DO log + forward)");
  assert.equal(adminCommandStatus("conversations").status, "impl", "conversation list reads the DO recency index");
  assert.equal(adminCommandStatus("userchat").status, "impl", "user chat reads the DO per-user log");
  assert.equal(adminCommandStatus("livesearch").status, "na", "live search stays Telegram-only");
  assert.equal(adminCommandStatus("record").status, "impl");
  assert.equal(adminCommandStatus("record_choose").status, "impl");
  assert.equal(adminCommandStatus("record_stop").status, "impl");
  assert.equal(adminCommandStatus("exportcsv").status, "na");
  assert.equal(adminCommandStatus("schedule").status, "impl", "scheduled broadcasts are implemented (parity flow + cron tick)");
  assert.equal(adminCommandStatus("2fa").status, "na");
  assert.equal(adminCommandStatus("quiz").status, "dispatch", "parked quiz stays dispatch with its parked reason");
  assert.equal(adminCommandStatus("quiz").reason, "الاختبارات داخل المحادثة غير مبنية في ماسنجر — الامتحانات برابط من /learn");
  assert.equal(adminCommandStatus("wordinfo").status, "impl", "dispatch commands are wired now (src/dispatch-commands.js)");
  assert.equal(adminCommandStatus("lang").status, "na", "language switching has no Messenger meaning");
  assert.match(adminCommandStatus("lang").reason, /عربي فقط/u);
  assert.equal(adminCommandStatus("ban").status, "impl");
  assert.equal(adminCommandStatus("motd").status, "impl");
  // /donate (10 Dec 2026): built in Messenger (donatePlan) — impl, not
  // na — and ungated, so a student typing /donate reaches the text
  // instead of the admin-only silence.
  assert.equal(adminCommandStatus("donate").status, "impl", "donate is implemented on Messenger now");
  assert.equal(adminCommandStatus("donation").status, "na", "donation (no slash command) stays na");
  assert.equal(adminCommandStatus("no-such-command"), null);
  assert.ok(!ADMIN_DISPATCH_COMMANDS.has("ban"), "ban must be gated, not dispatched");
});

// ---------------------------------------------------------------------------
// Learn structure
// ---------------------------------------------------------------------------

test("learn structure: 2 levels, 17 + 10 lessons from the live manifest", () => {
  assert.equal(LEARN_LEVELS.length, 2);
  assert.equal(LEARN_LEVELS[0].lessons.length, 17);
  assert.equal(LEARN_LEVELS[1].lessons.length, 10);
  const l1 = levelMenuItems("m_learn_l1");
  assert.equal(l1.length, 23, "L1: get-code + 17 lessons + final exam + cert + search + back + home");
  assert.equal(l1[0].type, "getcode");
  assert.equal(l1[17].type, "lesson", "last lesson is item 18 (1-based)");
  assert.equal(l1[18].type, "finalexam", "final exam sits right after the last lesson");
  assert.equal(l1[18].label, "الامتحان النهائي المستوى الأول");
  assert.equal(l1[18].payload, "learn|finalexam:1");
  assert.equal(l1[19].type, "cert");
  assert.equal(l1[20].type, "search");
  assert.equal(l1[21].type, "back");
  assert.equal(l1[22].type, "home");
  assert.equal(l1[1].lessonId, "m_learn_l1_01");
  const l2 = levelMenuItems("m_learn_l2");
  assert.equal(l2.length, 15, "L2: 10 lessons + final exam + cert + search + back + home");
  assert.equal(l2[0].type, "lesson");
  assert.equal(l2[10].type, "finalexam");
  assert.equal(l2[10].label, "الامتحان النهائي المستوى الثاني");
  assert.equal(l2[10].payload, "learn|finalexam:2");
  assert.equal(l2[11].type, "cert");
  assert.equal(levelMenuItems("nope"), null);
  assert.match(levelsText(), /المستوى الأول \(17 درسًا\)/u);
  assert.match(levelsText(), /المستوى الثاني \(10 درسًا\)/u);
  assert.ok(levelsText().includes(LEARN_APP_URL), "levels text links out to the learn webapp");
  assert.match(levelMenuText("m_learn_l1"), /فيديو تعريفي عن اللغة القبطية/u);
});

test("r2UrlFor builds direct public R2 URLs (fast path, no proxy)", () => {
  assert.equal(
    r2UrlFor("1ZrWw4d-UUBGcWZyFiqc-pRQcWvQH3fE8", "video"),
    `${R2_MEDIA_BASE_URL}/1ZrWw4d-UUBGcWZyFiqc-pRQcWvQH3fE8.mp4`,
  );
  assert.equal(
    r2UrlFor("1IxPinWPhnvEUtNypz6tDu1TKy2QIM1Ym", "photo"),
    `${R2_MEDIA_BASE_URL}/1IxPinWPhnvEUtNypz6tDu1TKy2QIM1Ym.jpg`,
  );
  assert.equal(r2UrlFor("", "video"), null);
});

test("lessonPlan follows manifest order with R2 media and a gated exam step", () => {
  const plan = lessonPlan("m_learn_l1_03");
  assert.ok(plan);
  assert.equal(plan.steps[0].type, "media");
  assert.equal(plan.steps[0].kind, "video");
  assert.ok(plan.steps[0].url.startsWith(R2_MEDIA_BASE_URL), "video is a direct R2 URL");
  assert.equal(plan.steps[1].type, "media");
  assert.equal(plan.steps[1].kind, "photo");
  assert.ok(plan.steps[1].url.endsWith(".jpg"), "photo is a direct R2 URL");
  // Every step carries its manifest key — the lesson view routes on it.
  assert.deepEqual(plan.steps.map((s) => s.key), ["video", "oral", "exam"]);
  const l2 = lessonPlan("m_learn_l2_02");
  assert.deepEqual(l2.steps.map((s) => s.key), ["video", "summary", "exercise"]);
  assert.deepEqual(lessonPlan("m_learn_l1_01").steps.map((s) => s.key), ["video"]);
  const exam = plan.steps.find((s) => s.type === "exam");
  assert.ok(exam, "lesson 3 has an exam step");
  assert.equal(exam.formId, "1Gts_xgdk3-g7elOTmSXtpouZMvFVLwdQ4fleO3usLYg");
  assert.equal(lessonPlan("m_learn_l9_99"), null);
  assert.equal(findLesson("m_learn_l2_01").level.id, "m_learn_l2");
});

test("lessonChoiceItems: Telegram fixed order oral → exam → exercise, only items the lesson has", () => {
  // L1_03: oral + exam. L2_06: exam + exercise (summary is shown at
  // open, not a choice). L2_01: summary only → no choice. L1_01: video
  // only → no choice.
  assert.deepEqual(lessonChoiceItems("m_learn_l1_03").map((i) => i.key), ["oral", "exam"]);
  assert.deepEqual(lessonChoiceItems("m_learn_l1_03").map((i) => i.label), [LESSON_ORAL_BUTTON, LESSON_EXAM_BUTTON]);
  assert.deepEqual(lessonChoiceItems("m_learn_l2_06").map((i) => i.key), ["exam", "exercise"]);
  assert.deepEqual(lessonChoiceItems("m_learn_l2_01"), []);
  assert.deepEqual(lessonChoiceItems("m_learn_l1_01"), []);
  assert.deepEqual(lessonChoiceItems("m_learn_nope"), []);
  const { lesson } = findLesson("m_learn_l1_03");
  const text = lessonChoiceText(lesson, lessonChoiceItems("m_learn_l1_03"));
  assert.match(text, /^🎓 الدرس الاول\nاختر:\n/u);
  assert.match(text, new RegExp(`^1\\. ${LESSON_ORAL_BUTTON}$`, "mu"));
  assert.match(text, new RegExp(`^2\\. ${LESSON_EXAM_BUTTON}$`, "mu"));
  assert.doesNotMatch(text, new RegExp(LESSON_EXERCISE_BUTTON, "u"));
});

test("/learn sends the levels list with quick replies on the last (only) text", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(USER_PSID, "/learn");
  assert.ok(plan);
  assert.equal(plan.texts.length, 1);
  assert.match(plan.texts[0].text, /المستوى الأول/u);
  const last = lastTextWithReplies(plan);
  assert.equal(last.quickReplies.length, 2);
  assert.equal(last.quickReplies[0].payload, "learn|level:m_learn_l1");
  assert.ok(plan.menuList, "plan carries menuList for the bare-number hook");
  assert.equal(plan.menuList.kind, "learn-home");
  assert.equal(plan.voiceUrl, null);
});

test("level menu lists ALL lessons on one page; quick replies cap at 13", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(USER_PSID, "/learn");
  const level = await parity.handlePick(USER_PSID, "learn|level:m_learn_l1");
  assert.ok(level);
  const lines = level.texts[0].text.split("\n");
  const plain = (l) => l.replace(/^[\u200E\u200F]/u, "");
  assert.ok(lines.some((l) => plain(l).startsWith("23. ")), "all 23 items are in the text list");
  const last = lastTextWithReplies(level);
  assert.ok(last.quickReplies.length <= 13, "Meta caps quick replies at 13");
  assert.equal(last.quickReplies[0].payload, "learn|getcode");
  assert.equal(level.menuList.items.length, 23);
});

test("final-exam button: quick-reply pick and typed command send the exact link text", async () => {
  const parity = makeParity();
  const pick1 = await parity.handlePick(USER_PSID, "learn|finalexam:1");
  assert.ok(pick1.texts.some((t) => t.text.includes("يمكن الدخول على الامتحان النهائي للمستوى الأول عن طريق هذا الرابط: https://is.gd/bAORp1")));
  const typed2 = await parity.handleText(USER_PSID, "/finalexam2");
  assert.ok(typed2.texts.some((t) => t.text.includes("يمكن الدخول على الامتحان النهائي للمستوى الثاني عن طريق هذا الرابط: https://is.gd/KJUjDl")));
  const typed1 = await parity.handleText(USER_PSID, "/finalexam1");
  assert.ok(typed1.texts.some((t) => t.text.includes("https://is.gd/bAORp1")));
});

test("bare-number picks resolve against the live menu, including Arabic-Indic digits", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/learn");
  const level = await parity.handleText(USER_PSID, "1");
  assert.match(level.texts[0].text, /المستوى الأول/u);
  const out = await parity.handleText(USER_PSID, "99");
  assert.match(out.texts[0].text, /خارج القائمة/u);
  const lesson = await parity.handleText(USER_PSID, "٢");
  assert.ok(lesson.attachments?.length >= 1, "pick 2 opens a lesson with media");
  const inLesson = await parity.handleText(USER_PSID, "99");
  assert.match(inLesson.texts[0].text, /التالي.*السابق/u, "a number inside a lesson gets the nav hint, not an out-of-range error");
  assert.equal(resolveMenuNumber({ items: [{ a: 1 }] }, 2), null);
  assert.equal(resolveMenuNumber({ items: [{ a: 1 }] }, 1).a, 1);
});

test("lesson send: video only, then a choice message; oral photo / exam link wait for the tap", async () => {
  const parity = makeParity();
  const plan = await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  assert.ok(plan);
  assert.equal(plan.lessonOpen, true, "lesson-open plans ride the Botcake direct send");
  // ONLY the video goes out at open — the oral photo waits for its tap.
  assert.equal(plan.attachments.length, 1, "video attachment only");
  assert.equal(plan.attachments[0].type, "video");
  assert.ok(plan.attachments[0].url.startsWith(R2_MEDIA_BASE_URL));
  // The choice message names both items the lesson has — and ONLY them.
  const joined = plan.texts.map((t) => t.text).join("\n");
  assert.match(joined, /^🎓 الدرس الاول\nاختر:\n/um);
  assert.match(joined, /🗣 الشفوي/u);
  assert.match(joined, /📝 الامتحان الإلكتروني/u);
  assert.match(joined, /^1\. 🗣 الشفوي$/um);
  assert.match(joined, /^2\. 📝 الامتحان الإلكتروني$/um);
  assert.doesNotMatch(joined, /التدريب/u);
  // No exam link at open — it goes out when the student taps the exam.
  assert.ok(!plan.texts.some((t) => /docs\.google\.com\/forms\/d\//u.test(t.text)), "no exam link at open");
  assert.ok(!plan.texts.some((t) => t.text.includes("أرسل رقمك الكودي لفتح الامتحان")), "no code prompt");
  const last = lastTextWithReplies(plan);
  assert.deepEqual(
    last.quickReplies.map((q) => q.payload),
    [
      "learn|item:oral:m_learn_l1_03", "learn|item:exam:m_learn_l1_03",
      "learn|prev:m_learn_l1_03", "learn|next:m_learn_l1_03",
      "learn|back:m_learn_l1", "learn|home",
    ],
    "item choices first, then nav, on the last text",
  );
  // The exam quick-reply title drops its emoji (Meta's 20-char cap).
  assert.equal(last.quickReplies.find((q) => q.payload.startsWith("learn|item:exam")).title, "الامتحان الإلكتروني");
});

test("lesson numbers: a bare number inside a lesson picks the matching choice item", async () => {
  const parity = makeParity();
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handleText(USER_PSID, "1");
  assert.ok(oral.attachments?.some((a) => a.type === "image"), "1 opens the oral paper");
  const exam = await parity.handleText(USER_PSID, "2");
  assert.ok(exam.texts.some((t) => /📝 الامتحان الإلكتروني: https:\/\/docs\.google\.com\/forms\/d\//u.test(t.text)), "2 opens the exam link");
  const out = await parity.handleText(USER_PSID, "3");
  assert.match(out.texts[0].text, /التالي.*السابق/u, "3 is out of range — nav hint, not an item");
  // Arabic-Indic digits pick the same way.
  const arabic = await parity.handleText(USER_PSID, "١");
  assert.ok(arabic.attachments?.some((a) => a.type === "image"), "١ picks the oral paper too");
});

test("lesson send: L2 lesson opens with video + summary photo, then a choice (exam / exercise)", async () => {
  const parity = makeParity();
  const plan = await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l2_06");
  assert.ok(plan);
  assert.equal(plan.attachments.length, 2, "video + summary photo");
  assert.equal(plan.attachments[0].type, "video");
  assert.equal(plan.attachments[1].type, "image");
  const joined = plan.texts.map((t) => t.text).join("\n");
  assert.match(joined, /📝 الامتحان الإلكتروني/u);
  assert.match(joined, /📝 التدريب/u);
  assert.doesNotMatch(joined, /الشفوي/u);
  const last = lastTextWithReplies(plan);
  assert.deepEqual(
    last.quickReplies.map((q) => q.payload),
    [
      "learn|item:exam:m_learn_l2_06", "learn|item:exercise:m_learn_l2_06",
      "learn|prev:m_learn_l2_06", "learn|next:m_learn_l2_06",
      "learn|back:m_learn_l2", "learn|home",
    ],
  );
});

test("lesson send: video-only lesson gets no choice message; summary-only L2 lesson gets none either", async () => {
  const parity = makeParity();
  const videoOnly = await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_01");
  assert.ok(videoOnly);
  assert.equal(videoOnly.attachments.length, 1, "video only");
  assert.equal(videoOnly.attachments[0].type, "video");
  assert.ok(!videoOnly.texts.some((t) => t.text.includes("اختر:")), "no choice message");
  const lastVideoOnly = lastTextWithReplies(videoOnly);
  assert.deepEqual(
    lastVideoOnly.quickReplies.map((q) => q.payload),
    ["learn|next:m_learn_l1_01", "learn|back:m_learn_l1", "learn|home"],
    "first lesson: no prev, no items, just nav",
  );
  const summaryOnly = await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l2_01");
  assert.equal(summaryOnly.attachments.length, 2, "video + summary photo");
  assert.ok(!summaryOnly.texts.some((t) => t.text.includes("اختر:")), "no choice message");
});

// Fake binding for the oral-tap quiz tests: /quiz-data answers the
// lesson list (with the lesson, or empty when withQuizData is false)
// + the full two-word lesson, and the registry answers "not found"
// (no code → no shared quiz state). Mirrors
// test/oral-quiz.test.js's makeBindingFetch.
const b64 = (s) => Buffer.from(s).toString("base64");
const ORAL_TAP_QUIZ_LESSON = {
  lessonId: "m_learn_l1_03",
  lessonTitle: "الدرس الاول",
  words: [
    { word: "Ⲁⲧ", wordId: "w0", audio: b64("OggS-at-single"), correctSlot: 1 },
    { word: "Ⲧⲁ", wordId: "w1", audio: b64("OggS-ta-single"), correctSlot: 0 },
  ],
};
function makeOralQuizParity({ withQuizData = true, quizListFails = false } = {}) {
  const registryFetchImpl = async (url) => {
    const u = new URL(String(url));
    if (u.pathname === "/quiz-data") {
      const lessonId = u.searchParams.get("lesson");
      if (!lessonId) {
        if (quizListFails) throw new Error("quiz-data list fetch failed");
        return {
          ok: true,
          json: async () => ({
            ok: true,
            lessons: withQuizData
              ? [{ lessonId: ORAL_TAP_QUIZ_LESSON.lessonId, lessonTitle: ORAL_TAP_QUIZ_LESSON.lessonTitle, wordCount: 2 }]
              : [],
          }),
        };
      }
      if (!withQuizData || lessonId !== ORAL_TAP_QUIZ_LESSON.lessonId) {
        return { ok: true, json: async () => ({ ok: false, error: "no-lesson" }) };
      }
      return { ok: true, json: async () => ({ ok: true, lesson: ORAL_TAP_QUIZ_LESSON }) };
    }
    return { ok: true, json: async () => ({ found: false }) };
  };
  return makeParity({
    getcodeRegistryBaseUrl: "https://telegram.test",
    getcodeRegistrySecret: "test-registry-secret",
    registryFetchImpl,
  });
}

test("lesson item picks: oral → photo + quiz start; exam → direct link; exercise → text", async () => {
  const parity = makeOralQuizParity();
  await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_03");
  // Oral pick: the oral-paper photo AND the quiz start, in one turn.
  const oral = await parity.handlePick(ADMIN_PSID, "learn|item:oral:m_learn_l1_03");
  assert.ok(oral);
  assert.equal(oral.attachments.length, 1, "the oral-paper photo");
  assert.equal(oral.attachments[0].type, "image");
  const oralJoined = oral.texts.map((t) => t.text).join("\n");
  assert.match(oralJoined, /🗣 ورقة الشفوي/u);
  assert.doesNotMatch(oralJoined, /سجّل الشفوي/u, "no attendance prompt anymore");
  assert.equal(oral.task?.type, "oralquiz-word", "the quiz starts in the same turn");
  const oralLast = lastTextWithReplies(oral);
  assert.ok(!oralLast.quickReplies.some((q) => q.payload === "learn|item:record:m_learn_l1_03"), "no record choice under the photo");
  assert.ok(!oralLast.quickReplies.some((q) => q.payload.startsWith("learn|oralquiz:")), "no separate quiz entry");
  // Exam pick: the link goes out directly, no code prompt.
  const exam = await parity.handlePick(ADMIN_PSID, "learn|item:exam:m_learn_l1_03");
  assert.match(exam.texts.map((t) => t.text).join("\n"), /📝 الامتحان الإلكتروني: https:\/\/docs\.google\.com\/forms\/d\//u);
  assert.ok(!exam.texts.some((t) => t.text.includes("أرسل رقمك الكودي")), "no code prompt");
  // Exercise pick on an L2 lesson: the exercise text.
  await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l2_06");
  const exercise = await parity.handlePick(ADMIN_PSID, "learn|item:exercise:m_learn_l2_06");
  assert.match(exercise.texts.map((t) => t.text).join("\n"), /التدريب/u);
});

test("lesson item labels: typed labels do the same as the quick replies; no lesson open → hint", async () => {
  const parity = makeOralQuizParity();
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handleText(USER_PSID, "🗣 الشفوي");
  assert.equal(oral.attachments.length, 1, "typed oral label sends the photo");
  assert.equal(oral.attachments[0].type, "image");
  assert.equal(oral.task?.type, "oralquiz-word", "a student starts the quiz too (open to all, 30 Nov 2026)");
  const exam = await parity.handleText(USER_PSID, "📝 الامتحان الإلكتروني");
  assert.match(exam.texts.map((t) => t.text).join("\n"), /📝 الامتحان الإلكتروني: https:\/\/docs\.google\.com\/forms\/d\//u);
  const fresh = makeOralQuizParity();
  const hint = await fresh.handleText(USER_PSID, "🗣 الشفوي");
  assert.match(hint.texts.map((t) => t.text).join("\n"), /افتح درس الأول/u);
});

test("oral tap (admin, quiz data): photo + quiz starts with the first word's voice", async () => {
  const parity = makeOralQuizParity();
  await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handlePick(ADMIN_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(oral.attachments.length, 1, "the oral-paper photo");
  assert.equal(oral.attachments[0].type, "image");
  assert.equal(oral.task?.type, "oralquiz-word");
  assert.equal(oral.task.messages.length, 2, "one voice + the question, no captions");
  assert.equal(oral.task.messages[0].kind, "audioBytes");
  assert.equal(oral.task.messages[0].base64, ORAL_TAP_QUIZ_LESSON.words[0].audio, "the first word's voice");
  assert.match(oral.task.messages[1].text, /Ⲁⲧ/);
  assert.match(oral.task.messages[1].text, /اسمع الفويس/);
  // The same turn by typing the label.
  const typed = await parity.handleText(ADMIN_PSID, "🗣 الشفوي");
  assert.equal(typed.task?.type, "oralquiz-word", "typed label starts the quiz too");
  // And by bare number 1 (fresh lesson view — a quiz wait owns the
  // turn once it has started, so the number must come first).
  const numbered = makeOralQuizParity();
  await numbered.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_03");
  const byNumber = await numbered.handleText(ADMIN_PSID, "1");
  assert.equal(byNumber.task?.type, "oralquiz-word", "bare number 1 picks the oral item and starts the quiz");
  assert.ok(byNumber.attachments?.some((a) => a.type === "image"), "bare number 1 sends the photo too");
});

test("oral tap with no quiz data: photo + no-words text, no quiz start", async () => {
  const parity = makeOralQuizParity({ withQuizData: false });
  await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handlePick(ADMIN_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(oral.attachments.length, 1, "the photo still goes out");
  assert.equal(oral.attachments[0].type, "image");
  assert.equal(oral.task, undefined, "no quiz start without words");
  assert.match(oral.texts.map((t) => t.text).join("\n"), /اختبار الشفوي لسه مفيهوش كلمات في الدرس ده/u, "the pinned no-words text (same as WhatsApp)");
  assert.doesNotMatch(oral.texts.map((t) => t.text).join("\n"), /سجّل الشفوي/u);
});

test("oral tap when the quiz list fetch fails: photo + unavailable text, never 'no words'", async () => {
  const parity = makeOralQuizParity({ quizListFails: true });
  await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handlePick(ADMIN_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(oral.attachments.length, 1, "the photo still goes out");
  assert.equal(oral.attachments[0].type, "image");
  assert.equal(oral.task, undefined, "no quiz start when the list is unknown");
  assert.match(oral.texts.map((t) => t.text).join("\n"), /الاختبار الشفوي غير متاح حاليًا/u, "a failed fetch says unavailable");
  assert.doesNotMatch(oral.texts.map((t) => t.text).join("\n"), /لسه مفيهوش كلمات/u, "never claims 'no words' on a failed fetch");
});

test("oral tap (non-admin): photo + quiz starts (open to all, 30 Nov 2026)", async () => {
  const parity = makeOralQuizParity();
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  const oral = await parity.handlePick(USER_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(oral.attachments.length, 1, "the photo still goes out");
  assert.equal(oral.attachments[0].type, "image");
  assert.equal(oral.task?.type, "oralquiz-word", "the quiz starts for students too");
});

test("typing the old record label does NOT start attendance", async () => {
  const parity = makeOralQuizParity();
  // With no lesson open: the label falls through to dictionary search.
  assert.equal(await parity.handleText(ADMIN_PSID, "🎙 سجّل الشفوي"), null);
  assert.equal(await parity.handleText(ADMIN_PSID, "🎙 سجل الشفوي"), null, "shadda-less variant too");
  // With a lesson open (student: the oral tap starts the quiz, so the
  // label lands on the quiz wait, not attendance): the label gets the
  // quiz re-ask, and a voice afterwards gets the answer-first hint —
  // never an attendance recording.
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  await parity.handlePick(USER_PSID, "learn|item:oral:m_learn_l1_03");
  const label = await parity.handleText(USER_PSID, "🎙 سجّل الشفوي");
  assert.match(label.texts.map((t) => t.text).join("\n"), /ابعت رقم ١ أو ٢ أو ٣/u, "the quiz re-ask, not attendance");
  const audio = await parity.handleAudio(USER_PSID, { type: "audio", payload: { url: "https://cdn.test/voice.mp4" } });
  assert.doesNotMatch(audio.texts.map((t) => t.text).join("\n"), /تم تسجيل حضورك/u);
  assert.match(audio.texts.map((t) => t.text).join("\n"), /جاوب على السؤال الأول/u);
});

test("stale learn|oralquiz payload: pointer text for the admin and the student (open to all, 30 Nov 2026)", async () => {
  const parity = makeOralQuizParity();
  const admin = await parity.handlePick(ADMIN_PSID, "learn|oralquiz:m_learn_l1_03");
  assert.ok(admin);
  assert.equal(admin.task, undefined, "no quiz starts from the stale route");
  assert.match(admin.texts.map((t) => t.text).join("\n"), /اختار «🗣 الشفوي» من عرض الدرس لبدء اختبار الشفوي\./u);
  const student = await parity.handlePick(USER_PSID, "learn|oralquiz:m_learn_l1_03");
  assert.match(student.texts.map((t) => t.text).join("\n"), /اختار «🗣 الشفوي» من عرض الدرس لبدء اختبار الشفوي\./u);
  // A stale record payload no longer matches any route.
  assert.equal(await parity.handlePick(ADMIN_PSID, "learn|item:record:m_learn_l1_03"), null);
});

test("lesson nav: next/prev by pick and by word, back to the level, home", async () => {
  const parity = makeParity();
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  const next = await parity.handleText(USER_PSID, "التالي");
  assert.ok(next.attachments?.length >= 1);
  const prev = await parity.handlePick(USER_PSID, "learn|prev:m_learn_l1_04");
  assert.ok(prev.attachments?.length >= 1);
  const back = await parity.handleText(USER_PSID, "رجوع");
  assert.match(back.texts[0].text, /المستوى الأول/u);
  const home = await parity.handleText(USER_PSID, "القائمة");
  assert.match(home.texts[0].text, /القاموس القبطي/u);
  assert.equal(await parity.handlePick(USER_PSID, "pick|3"), null, "dictionary pick prefix is not a parity pick");
});

// ---------------------------------------------------------------------------
// Certificates
// ---------------------------------------------------------------------------

test("certResultToPlan maps every lookup outcome", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const ready = certResultToPlan({ kind: "photo", bytes, contentType: "image/png", fileName: "certificate.png", caption: "مبروك <b>لمياء</b>" });
  assert.equal(ready.texts[0].text, "مبروك لمياء");
  assert.equal(ready.photoBytes.bytes, bytes);
  assert.equal(ready.photoBytes.contentType, "image/png");
  const icon = certResultToPlan({ kind: "photo", url: "https://example.test/icon.png", caption: "يجب حل <b>الامتحان النهائي</b>" });
  assert.equal(icon.attachments[0].type, "image");
  assert.equal(icon.attachments[0].url, "https://example.test/icon.png");
  assert.match(icon.texts[0].text, /يجب حل الامتحان النهائي/u);
  assert.doesNotMatch(icon.texts[0].text, /\*/u, "no asterisks anywhere in a cert caption on Messenger");
  assert.equal(certResultToPlan({ kind: "text", text: "نص" }).texts[0].text, "نص");
  assert.equal(certResultToPlan({ kind: "not-found" }).texts[0].text, "الرقم الكودي غير صحيح.");
  assert.equal(certResultToPlan({ kind: "error", text: "خطأ" }).texts[0].text, "خطأ");
});

test("cert flow: code entry, must-do-final and being-prepared captions, session stays open", async () => {
  const calls = [];
  const parity = makeParity({
    certLookup: async (code, level) => {
      calls.push([code, level]);
      if (code === "5307205") return { kind: "photo", url: "https://example.test/icon.png", caption: "عفوا <b>لمياء</b>،\nيجب حل الامتحان النهائي للحصول على الشهادة. 📚✍️" };
      if (code === "28346014") return { kind: "photo", url: "https://example.test/icon.png", caption: "مبروك <b>أحمد</b>،\nأكملت كل الامتحانات — شهادتك قيد التجهيز، جرّب تاني بعد شوية. 🎓" };
      if (code === "1111111") return { kind: "photo", bytes: new Uint8Array([9]), contentType: "image/jpeg", fileName: "certificate.jpg", caption: "شهادة المستوى الأول" };
      return { kind: "not-found" };
    },
  });
  const ask = await parity.handleText(USER_PSID, "/cert1");
  assert.equal(ask.texts[0].text, "أدخل الرقم الكودي. ");
  const final = await parity.handleText(USER_PSID, "5307205");
  assert.match(final.texts[0].text, /يجب حل الامتحان النهائي/u);
  assert.equal(final.attachments[0].type, "image");
  assert.deepEqual(calls[0], ["5307205", "0"], "L1 maps to Telegram internal level 0");
  // Session stays open: a second code works without re-tapping.
  const prepared = await parity.handleText(USER_PSID, "28346014");
  assert.match(prepared.texts[0].text, /قيد التجهيز/u);
  const ready = await parity.handleText(USER_PSID, "1111111");
  assert.ok(ready.photoBytes, "ready certificate arrives as bytes for upload");
  assert.equal(ready.texts[0].text, "شهادة المستوى الأول");
  const wrong = await parity.handleText(USER_PSID, "0000000");
  assert.equal(wrong.texts[0].text, "الرقم الكودي غير صحيح.");
  const cancel = await parity.handleText(USER_PSID, "/cancel");
  assert.match(cancel.texts[0].text, /تم الإلغاء/u);
  const afterCancel = await parity.handleText(USER_PSID, "5307205");
  assert.equal(afterCancel, null, "after /cancel a bare code is not a cert code — it falls through to search");
});

test("cert flow: bad code shape never hits the Sheets; /cert picker asks the level", async () => {
  let calls = 0;
  const parity = makeParity({ certLookup: async () => { calls += 1; return { kind: "not-found" }; } });
  await parity.handleText(USER_PSID, "/cert2");
  const bad = await parity.handleText(USER_PSID, "abc");
  assert.equal(bad.texts[0].text, "الرقم الكودي غير صحيح.");
  assert.equal(calls, 0, "bad shape is rejected without a Sheets call");
  const picker = await parity.handleText(USER_PSID, "/cert");
  assert.match(picker.texts[0].text, /اختر مستوى الشهادة/u);
  const last = lastTextWithReplies(picker);
  assert.deepEqual(last.quickReplies.map((q) => q.payload), ["cert|level:1", "cert|level:2"]);
  const picked = await parity.handlePick(USER_PSID, "cert|level:2");
  assert.equal(picked.texts[0].text, "أدخل الرقم الكودي. ");
});

test("Arabic-Indic digits give the same result as Western digits (cert code, get-code phone)", async () => {
  const parity = makeParity({
    certLookup: async (code) => (code === "5307205" ? { kind: "text", text: "وجدتها" } : { kind: "not-found" }),
  });
  await parity.handleText(USER_PSID, "/cert1");
  const western = await parity.handleText(USER_PSID, "5307205");
  const eastern = await parity.handleText(USER_PSID, "٥٣٠٧٢٠٥");
  assert.deepEqual(eastern, western, "٥٣٠٧٢٠٥ must behave exactly like 5307205");
  assert.equal(western.texts[0].text, "وجدتها");
  assert.equal(isCertCodeShape("٥٣٠٧٢٠٥"), true, "the shape check folds digits too");
  assert.equal(isCertCodeShape("5307205"), true);
  assert.equal(foldDigits("١٢٣٤٥٦"), "123456");
  assert.equal(foldDigits("۱۲۳۴۵۶"), "123456");
  assert.equal(foldDigits("１２３４５６"), "123456");
  assert.equal(normalizeGetCodePhoneMsgr("٠١٢٠٧٨٢٩٣٨٨"), "01207829388");
  assert.equal(getCodePhoneValidMsgr("٠١٢٠٧٨٢٩٣٨٨"), true);
});

test("command displays: Arabic lines sit right (RLM), English/command lines sit left (LRM), no asterisks", () => {
  assert.equal(directLine("اكتب الأمر باللغة الإنجليزية مع علامة / لاستدعاء طلبك:"), "\u200Fاكتب الأمر باللغة الإنجليزية مع علامة / لاستدعاء طلبك:");
  assert.equal(directLine("/learn — الدروس"), "\u200E/learn — الدروس");
  assert.equal(directLine("1. الأوامر الأساسية (16 أمر)"), "\u200F1. الأوامر الأساسية (16 أمر)");
  assert.equal(directLine("1. /start"), "\u200E1. /start");
  assert.equal(directLine(""), "");
  const help = parityHelpText();
  assert.doesNotMatch(help, /\*/u, "help carries no asterisks");
  assert.ok(help.split("\n").some((l) => l === "\u200E/learn — تعلم اللغة القبطية من بوت منفصل"), "one command per line, LTR");
  const admin = adminMenuText();
  assert.doesNotMatch(admin, /\*/u, "admin menu carries no asterisks");
  assert.ok(admin.split("\n").some((l) => l === "\u200E/stats — الإحصاءات"), "quick commands one per line, in order");
});

// ---------------------------------------------------------------------------
// /share — v3 launch announcement + poster (full text, chunked)
// ---------------------------------------------------------------------------

test("/share plan: full announcement in paragraph-boundary chunks + poster image, closing line last; listed in menu, /start and /help", () => {
  const plan = sharePlan();
  assert.equal(plan.shareReply, true, "the /botcake handler direct-sends this plan");
  assert.deepEqual(plan.attachments, [{ type: "image", url: SHARE_POSTER_URL }]);
  assert.match(SHARE_POSTER_URL, /r2\.dev\/poster-v10\.jpg/u, "poster is the R2 upload");
  // Full announcement (3,677 chars) cannot fit one bubble (Meta's cap
  // is 2000 — proven live 25 Nov 2026), so it goes out in chunks split
  // at paragraph boundaries; joining them returns the verbatim text.
  const chunks = splitShareText(SHARE_TEXT);
  assert.deepEqual(plan.texts.map((t) => t.text), [...chunks, SHARE_CLOSING_TEXT], "announcement chunks, then the closing line");
  assert.equal(chunks.length, 2, "the v3 announcement splits into exactly two chunks");
  assert.ok(chunks[0].endsWith("والتراث القبطي."), "chunk 1 ends at the daily-notifications paragraph boundary");
  assert.ok(chunks[1].startsWith("ولكي تعمل هذه الميزة لديكم،"), "chunk 2 starts with the notifications opt-in paragraph");
  // Verbatim against the user's canonical file (v3, 3,677 chars):
  // the in-code text must match it byte-for-byte, trailing newline
  // included, and the chunks must rejoin to that same content.
  const canonicalV3 = readFileSync(new URL("../../share-announcement-v3-full.txt", import.meta.url), "utf-8");
  assert.equal(SHARE_TEXT, canonicalV3, "SHARE_TEXT is the canonical v3 file verbatim");
  assert.equal(chunks.join("\n\n"), canonicalV3, "chunks rejoin to the canonical v3 file verbatim");
  assert.deepEqual(plan.texts.map((t) => t.text), [...chunks, SHARE_CLOSING_TEXT], "announcement chunks, then the closing line");
  assert.ok(chunks.length >= 2, "the full announcement needs more than one bubble");
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 1900, "each chunk stays under the 1900-char safety margin");
    assert.ok([...chunk].length <= 2000, "each chunk fits Messenger's 2000-char cap by code points too");
  }
  assert.equal(chunks.join("\n\n"), SHARE_TEXT, "chunks rejoin to the verbatim announcement, nothing lost or added");
  assert.ok(SHARE_TEXT.length > 2000, "the full announcement stays over the cap (Telegram/WhatsApp keep it whole)");
  // Text markers carried over from v2 (verbatim from the user's file): tanwin spelling,
  // the full platform list, and the signature.
  assert.match(SHARE_TEXT, /إطلاق النسخة الثانية من تطبيق القاموس القبطي الناطق/u);
  assert.match(SHARE_TEXT, /تطورًا/u);
  assert.match(SHARE_TEXT, /مجموعة كبيرة/u);
  assert.match(SHARE_TEXT, /https:\/\/copticdictionry\.neocities\.org\/iphone/u);
  assert.match(SHARE_TEXT, /https:\/\/is\.gd\/khmi_windows/u);
  assert.match(SHARE_TEXT, /https:\/\/is\.gd\/khmi_mac_m1/u);
  assert.match(SHARE_TEXT, /https:\/\/is\.gd\/khmi_mac_intel/u);
  assert.match(SHARE_TEXT, /https:\/\/is\.gd\/khmi_linux/u);
  assert.match(SHARE_TEXT, /https:\/\/wa\.me\/message\/WSYPILDL7WV7C1/u);
  assert.match(SHARE_TEXT, /https:\/\/m\.me\/Copticdictionary/u);
  assert.match(SHARE_TEXT, /Ebram Merzik/u);
  // New v3 markers (verbatim from the user's file): the programmer's
  // contact paragraph, the 40MB offline-audio note, the Bible section
  // and the single-words-only disclaimer.
  assert.match(SHARE_TEXT, /40 ميجابايت/u);
  assert.match(SHARE_TEXT, /الكتاب المقدس/u);
  assert.match(SHARE_TEXT, /تنويه مهم/u);
  assert.match(SHARE_TEXT, /https:\/\/www\.facebook\.com\/ebram55/u);
  assert.match(SHARE_TEXT, /https:\/\/wa\.me\/@Ebram_El_masry/u);
  assert.match(SHARE_TEXT, /https:\/\/telegram\.me\/Abraam55/u);
  assert.equal(SHARE_CLOSING_TEXT, "نرجو منك نشر ومشاركة البوست السابق في صفحتك وجروباتك ولكل احبائك ليستفيد الجميع من هذا العمل الضخم ❤️❤️😍", "closing line byte-identical");
  const menu = mainMenuText();
  assert.match(menu, /7\. 📣 مشاركة الإعلان — إعلان إطلاق النسخة الثانية/u, "/share is menu item 7");
  const welcome = parityWelcomeText();
  assert.ok(welcome.split("\n").some((l) => l === "\u200E/share — مشاركة إعلان النسخة الثانية"), "/start lists /share");
  const help = parityHelpText();
  assert.ok(help.split("\n").some((l) => l === "\u200E/share — مشاركة إعلان النسخة الثانية"), "/help lists /share");
});

// /links is the LINKS LIST only (user correction 4 Dec 2026) — NOT
// the announcement: his 5 links verbatim, then the 7 remaining links
// from the v3 announcement in the announcement's order, with the
// CANONICAL emojis (user order 4 Dec 2026, unified across all three
// bots): 🍏 🪟 💻 🖥️ 🐧 instead of the announcement's number emojis
// 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣. No announcement text, no poster, no closing line.
// /share keeps the full announcement.
test("/links returns the 12-link list only: verbatim, no announcement, no poster, no closing; menu item relabelled", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(USER_PSID, "/links");
  assert.deepEqual(plan, linksPlan(), "/links returns exactly the links plan");
  assert.equal(plan.linksReply, true, "/links rides the Worker's direct send, like the FAQ replies");
  assert.equal(plan.attachments, undefined, "no poster on /links");
  // The list verbatim: header + his 5 links in his order + the 7
  // remaining announcement links in the announcement's order.
  assert.equal(LINKS_TEXT, `🔗 روابط القاموس القبطي Ⲭⲏⲙⲓ
📲 التطبيق (أندرويد): https://is.gd/copticdictionary
🌐 الموقع الإلكتروني: https://copticdictionry.neocities.org/
📱 تيليجرام: https://t.me/Coptic_Dictionary_bot
💬 ماسنجر: https://m.me/Copticdictionary
🟢 واتساب: https://wa.me/message/WSYPILDL7WV7C1
🍏 تطبيق الآيفون (iOS): https://copticdictionry.neocities.org/iphone
🎬 فيديو شرح تثبيت تطبيق الآيفون: https://is.gd/khmi_iphone_vid
🪟 تطبيق الويندوز (Windows): https://is.gd/khmi_windows
💻 تطبيق الماك بمعالجات Apple Silicon (M1 وما بعدها): https://is.gd/khmi_mac_m1
🖥️ تطبيق الماك بمعالجات Intel: https://is.gd/khmi_mac_intel
🐧 تطبيق لينكس (Linux): https://is.gd/khmi_linux
📚 بوت تعلم اللغات القديمة: https://t.me/Coptic2_bot`, "the 12-link list verbatim");
  assert.equal((LINKS_TEXT.match(/https:\/\/\S+/gu) ?? []).length, 12, "exactly 12 links");
  // Canonical emojis (user order 4 Dec 2026, unified across all three
  // bots) on the 7 extra links — the announcement's number emojis must
  // not appear anywhere in the /links list (they stay in /share only).
  for (const [emoji, label] of [
    ["🍏", "تطبيق الآيفون (iOS)"],
    ["🎬", "فيديو شرح تثبيت تطبيق الآيفون"],
    ["🪟", "تطبيق الويندوز (Windows)"],
    ["💻", "تطبيق الماك بمعالجات Apple Silicon (M1 وما بعدها)"],
    ["🖥️", "تطبيق الماك بمعالجات Intel"],
    ["🐧", "تطبيق لينكس (Linux)"],
    ["📚", "بوت تعلم اللغات القديمة"],
  ]) {
    assert.ok(LINKS_TEXT.split("\n").some((l) => l.startsWith(`${emoji} ${label}:`)), `/links uses ${emoji} for ${label}`);
  }
  for (const n of ["2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"]) {
    assert.ok(!LINKS_TEXT.includes(n), `no announcement number emoji ${n} in /links`);
  }
  // Byte-for-byte against the canonical list file: LINKS_TEXT plus its
  // trailing newline must equal links-list-v1-full.txt exactly.
  const canonical = readFileSync(new URL("../../links-list-v1-full.txt", import.meta.url));
  assert.ok(Buffer.from(`${LINKS_TEXT}\n`, "utf8").equals(canonical), "/links list matches links-list-v1-full.txt byte-for-byte");
  assert.equal(LINKS_TEXT, canonical.toString("utf8").replace(/\n$/, ""), "/links list matches the canonical file text");
  assert.ok(!LINKS_TEXT.includes("إطلاق النسخة الثانية"), "no announcement text in /links");
  assert.ok(!LINKS_TEXT.includes("Ebram Merzik"), "no announcement signature in /links");
  assert.ok(!LINKS_TEXT.includes(SHARE_CLOSING_TEXT), "no closing share-ask line in /links");
  assert.ok([...LINKS_TEXT].length < 2000, "the list fits one Messenger bubble");
  const menu = mainMenuText();
  assert.match(menu, /6\. 🔗 روابط القاموس — روابط القاموس القبطي Ⲭⲏⲙⲓ/u, "/links is menu item 6 with the links label");
  assert.match(menu, /7\. 📣 مشاركة الإعلان — إعلان إطلاق النسخة الثانية/u, "/share stays item 7");
  const welcome = parityWelcomeText();
  assert.ok(welcome.split("\n").some((l) => l === "\u200E/links — روابط القاموس"), "/start lists /links with the links label");
  const help = parityHelpText();
  assert.ok(help.split("\n").some((l) => l === "\u200E/links — روابط القاموس"), "/help lists /links with the links label");
});

// /donate (user order 10 Dec 2026, short reply; PHASE 2: standalone
// donations page): the donate text verbatim — two lines only, the
// short line + the standalone donations-page link. No payment details
// in the bot's own text. One Messenger bubble. Rides its own
// direct-send block (donateReply), never the envelope chunks.
test("/donate returns the donate text verbatim, one bubble, direct-sent; /start lists it", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(USER_PSID, "/donate");
  assert.deepEqual(plan, donatePlan(), "/donate returns exactly the donate plan");
  assert.equal(plan.donateReply, true, "/donate rides the Worker's direct send, like /links");
  assert.equal(plan.attachments, undefined, "no poster on /donate");
  assert.equal([...DONATE_TEXT].length, 88, "donate text is 88 chars");
  assert.ok(DONATE_TEXT.length < 2000, "donate text fits one Messenger bubble");
  assert.equal(DONATE_TEXT, `يمكنك التبرع للقاموس القبطي الناطق عن طريق:
https://copticdictionry.neocities.org/donate`, "the donate text verbatim");
  assert.ok(DONATE_TEXT.includes("https://copticdictionry.neocities.org/donate"), "donate link is the Neocities donations page");
  assert.ok(!DONATE_TEXT.includes("github.io/coptic-dictionary-web/donate"), "old GitHub Pages donate link is gone");
  assert.ok(!DONATE_TEXT.includes("ipn.eg"), "no payment link in the donate text");
  assert.ok(!DONATE_TEXT.includes("ko-fi"), "no payment link in the donate text");
  const welcome = parityWelcomeText();
  assert.ok(welcome.split("\n").some((l) => l === "\u200E/donate — تبرع لدعم القاموس"), "/start lists /donate with the donate label");
});

// ---------------------------------------------------------------------------
// /copticname — write your name in Coptic letters
// ---------------------------------------------------------------------------

test("/copticname asks for the name, then answers it in Coptic; /copticname <name> answers at once", async () => {
  const parity = makeParity();
  const ask = await parity.handleText(USER_PSID, "/copticname");
  assert.equal(ask.texts[0].text, "✍️ اكتب اسمك بالعربي أو بالإنجليزي:");
  assert.equal(ask.copticNameReply, true, "the ask rides the Worker's direct send, like get-code");
  const answer = await parity.handleText(USER_PSID, "ابرام");
  assert.equal(answer.texts[0].text, "كتابة اسمك بالقبطية: Ⲁⲃⲣⲁⲙ");
  assert.equal(answer.copticNameReply, true, "the answer rides the direct send too");
  // Inline form, Arabic and English.
  assert.equal((await parity.handleText(USER_PSID, "/copticname مينا")).texts[0].text, "كتابة اسمك بالقبطية: Ⲙⲏⲛⲁ");
  assert.equal((await parity.handleText(USER_PSID, "/copticname Shenouda")).texts[0].text, "كتابة اسمك بالقبطية: Ϣⲉⲛⲟⲩϯⲁ");
  assert.equal((await parity.handleText(USER_PSID, "/copticname 123")).texts[0].text, "⚠️ اكتب اسم صحيح بالعربي أو بالإنجليزي.");
});

test("/copticname: an invalid name keeps the flow open; /cancel leaves it; listed in menu, /start and /help", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/copticname");
  const bad = await parity.handleText(USER_PSID, "12345");
  assert.equal(bad.texts[0].text, "⚠️ اكتب اسم صحيح بالعربي أو بالإنجليزي، أو /cancel للإلغاء.");
  const good = await parity.handleText(USER_PSID, "كيرلس");
  assert.equal(good.texts[0].text, "كتابة اسمك بالقبطية: Ⲕⲩⲣⲓⲗⲗⲟⲥ");
  await parity.handleText(USER_PSID, "/copticname");
  const cancelled = await parity.handleText(USER_PSID, "/cancel");
  assert.equal(cancelled.texts[0].text, "✅ تم إلغاء كتابة الاسم بالقبطية.");
  // Menu entry: appended as item 8, existing numbers unchanged.
  const menu = mainMenuText();
  assert.match(menu, /7\. 📣 مشاركة الإعلان — إعلان إطلاق النسخة الثانية/u, "/share stays item 7");
  assert.match(menu, /8\. ✍️ اكتب اسمك بالقبطية/u, "/copticname is menu item 8");
  const welcome = parityWelcomeText();
  assert.ok(welcome.split("\n").some((l) => l === "\u200E/copticname — اكتب اسمك بالحروف القبطية"), "/start lists /copticname");
  const help = parityHelpText();
  assert.ok(help.split("\n").some((l) => l === "\u200E/copticname — اكتب اسمك بالحروف القبطية"), "/help lists /copticname");
});

// ---------------------------------------------------------------------------
// Get-code
// ---------------------------------------------------------------------------

test("get-code formula: code = parseInt(last 8 digits) + 1234567, Arabic-Indic digits fold", async () => {
  assert.equal(normalizeGetCodePhoneMsgr("٠١٢٠٧٨٢٩٣٨٨"), "01207829388");
  assert.equal(normalizeGetCodePhoneMsgr("+20 120-782-9388"), "201207829388");
  assert.equal(getCodePhoneValidMsgr("٠١٢٣"), true);
  assert.equal(getCodePhoneValidMsgr("١٢٣"), false);
  const parity = makeParity();
  const askPhone = await parity.handleText(USER_PSID, "/getcode");
  assert.match(askPhone.texts[0].text, /رقم موبايلك/u);
  assert.equal(await parity.handleText(USER_PSID, "   "), null, "blank input is ignored before any flow step");
  const shortPhone = await parity.handleText(USER_PSID, "123");
  assert.match(shortPhone.texts[0].text, /٤ أرقام على الأقل/u);
  const askName = await parity.handleText(USER_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  assert.match(askName.texts[0].text, /اسمك الثلاثي/u);
  const done = await parity.handleText(USER_PSID, "لمياء وائل شرف");
  // Phone 01207829388 (11 digits): last 8 are 07829388, 7829388 + 1234567 = 9063955. The
  // success text shows NO name/code lines (corrected 28 Nov 2026) —
  // the code travels inside the wa.me link; the student first sees it
  // in the activation reply after the screenshot.
  assert.ok(done.texts[0].text.startsWith("لتفعيل اشتراكك"), "reply starts with the activation steps");
  assert.doesNotMatch(done.texts[0].text, /الاسم:/u, "no name line in the success text");
  assert.doesNotMatch(done.texts[0].text, /الرقم الكودي الخاص بك هو:/u, "no code line in the success text");
  assert.match(done.texts[0].text, /wa\.me\/201207829388/u, "reply carries the admin WhatsApp link");
  assert.match(done.texts[0].text, /9063955/u, "the code is inside the WhatsApp link");
});

test("get-code macro failure falls back to the registration instructions, never inventing a code", async () => {
  const parity = makeParity({ getCode: async () => ({ code: null, error: "macro-unreachable" }) });
  await parity.handleText(USER_PSID, "/getcode");
  await parity.handleText(USER_PSID, "01207829388");
  const failed = await parity.handleText(USER_PSID, "اسم الطالب");
  assert.match(failed.texts[0].text, /تعذّر إحضار الرقم الكودي/u);
  assert.match(failed.texts[0].text, /201207829388/u, "fallback tells the student to contact the admin");
  assert.doesNotMatch(failed.texts[0].text, /9063955/u);
});

// 28 Nov 2026 redesign (Telegram's exact behavior): the success plan
// carries the reply text + the example screenshot image (text first,
// then the image — Messenger has no photo captions), flagged for the
// Worker's direct send so the long wa.me link never hits the Botcake
// chunk splitter.
test("get-code success plan: text + example image, flagged for direct send", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/getcode");
  await parity.handleText(USER_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  const done = await parity.handleText(USER_PSID, "لمياء وائل شرف");
  assert.equal(done.getCodePhotoReply, true, "success rides the direct-send block, not the envelope");
  assert.equal(done.attachments?.length, 1, "one attachment: the example screenshot");
  assert.equal(done.attachments[0].type, "image");
  assert.equal(done.attachments[0].url, GET_CODE_EXAMPLE_PHOTO_URL);
  assert.match(done.texts[0].text, /لتفعيل اشتراكك/u, "reply carries the activation instructions");
  assert.match(done.texts[0].text, /Screenshot/u, "reply tells the student to screenshot");
  assert.match(done.texts[0].text, /الصورة المرفقة/u, "reply refers to the attached example photo");
});

// Screenshot wait: the image confirms the activation once, clears only
// the wait, and the stored record survives for returning users.
test("get-code screenshot: activation once, wait clears, record persists for returning users", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/getcode");
  await parity.handleText(USER_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  await parity.handleText(USER_PSID, "لمياء وائل شرف");
  const shot = await parity.handleImage(USER_PSID);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا لمياء وائل شرف والرقم الكودي الخاص بك هو: 9063955/u);
  assert.equal(await parity.handleImage(USER_PSID), null, "a second image does not repeat the activation");
  // The record survived the screenshot reply: tapping get-code again
  // greets the user with the stored code, no re-asking.
  const again = await parity.handleText(USER_PSID, "/getcode");
  assert.match(again.texts[0].text, /مرحباً لمياء وائل شرف، الرقم الكودي الخاص بك هو 9063955/u);
  assert.doesNotMatch(again.texts[0].text, /اسمك الثلاثي/u);
});

test("get-code screenshot with no completed session: silence", async () => {
  const parity = makeParity();
  assert.equal(await parity.handleImage(USER_PSID), null, "an image with no wait gets no activation reply");
});

// /cancel while the screenshot wait is open clears only the wait — the
// stored name+code still greet the user on the next get-code tap.
// /cancel while the screenshot wait is open clears only the wait — the
// stored name+code survive, but the code is NOT revealed on the next
// get-code tap (28 Nov 2026, user order): the student never activated,
// so coming back resumes the screenshot wait — the notice is re-sent
// and the code is revealed only after the screenshot is accepted.
test("get-code /cancel clears the screenshot wait but keeps the record (no code revealed until the screenshot)", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/getcode");
  await parity.handleText(USER_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  await parity.handleText(USER_PSID, "لمياء وائل شرف");
  await parity.handleText(USER_PSID, "/cancel");
  assert.equal(await parity.handleImage(USER_PSID), null, "the wait is gone after /cancel");
  const again = await parity.handleText(USER_PSID, "/getcode");
  assert.doesNotMatch(again.texts[0].text, /مرحباً/u, "no greeting with the code before activation");
  assert.doesNotMatch(again.texts[0].text, /الرقم الكودي الخاص بك هو:/u, "the code is never revealed before the screenshot");
  assert.match(again.texts[0].text, /لتفعيل اشتراكك/u, "the notice is re-sent so the student uploads the screenshot");
  assert.equal(again.getCodePhotoReply, true, "the notice rides the direct send with the example photo");
  assert.equal(again.attachments?.[0]?.url, GET_CODE_EXAMPLE_PHOTO_URL);
  // The wait re-opened: a screenshot now completes the activation.
  const shot = await parity.handleImage(USER_PSID);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا لمياء وائل شرف والرقم الكودي الخاص بك هو: 9063955/u);
  // And now the greeting works — the student is activated.
  const greeted = await parity.handleText(USER_PSID, "/getcode");
  assert.match(greeted.texts[0].text, /مرحباً لمياء وائل شرف، الرقم الكودي الخاص بك هو 9063955/u);
});

// /resetcode (28 Nov 2026, Telegram parity): hidden admin-only — the
// admin already has a stored code, so /getcode only greets him and he
// can never re-test the full flow. It clears his own stored record
// (and any open wait), so the next /getcode asks for the phone again.
// Same phone → same code (the code is derived from the phone); the
// reset re-opens the FLOW, it never mints a new code.
test("get-code /resetcode (admin) clears the stored record and the next /getcode asks for the phone again", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/getcode");
  await parity.handleText(ADMIN_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  await parity.handleText(ADMIN_PSID, "ابرام مرزق");
  await parity.handleImage(ADMIN_PSID); // activates (fail-open, no OCR key)
  const again = await parity.handleText(ADMIN_PSID, "/getcode");
  assert.match(again.texts[0].text, /مرحباً ابرام مرزق/u, "record exists before the reset");
  const reset = await parity.handleText(ADMIN_PSID, "/resetcode");
  assert.equal(reset.texts[0].text, "تم مسح الرقم الكودي المسجّل — ابعت /getcode من الأول.");
  assert.equal(reset.getCodeReply, true, "confirmation rides the direct send, like other get-code replies");
  const fresh = await parity.handleText(ADMIN_PSID, "/getcode");
  assert.match(fresh.texts[0].text, /اكتب رقم موبايلك/u, "the next /getcode asks for the phone again");
  assert.doesNotMatch(fresh.texts[0].text, /مرحباً/u);
});

test("get-code /resetcode (non-admin) is silent and the record survives", async () => {
  const parity = makeParity();
  await parity.handleText(USER_PSID, "/getcode");
  await parity.handleText(USER_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  await parity.handleText(USER_PSID, "لمياء وائل شرف");
  await parity.handleImage(USER_PSID); // activates (fail-open, no OCR key)
  const reset = await parity.handleText(USER_PSID, "/resetcode");
  assert.deepEqual(reset.texts, [], "non-admins get silence, no leak of the admin surface");
  const again = await parity.handleText(USER_PSID, "/getcode");
  assert.match(again.texts[0].text, /مرحباً لمياء وائل شرف، الرقم الكودي الخاص بك هو 9063955/u, "the record survives a non-admin /resetcode");
});

test("get-code /resetcode clears an open screenshot wait too", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/getcode");
  await parity.handleText(ADMIN_PSID, "٠١٢٠٧٨٢٩٣٨٨");
  await parity.handleText(ADMIN_PSID, "ابرام مرزق");
  await parity.handleText(ADMIN_PSID, "/resetcode");
  assert.equal(await parity.handleImage(ADMIN_PSID), null, "the wait is gone after /resetcode");
});

// ---------------------------------------------------------------------------
// Get-code screenshot OCR verification (28 Nov 2026, Telegram parity)
// ---------------------------------------------------------------------------

const SHOT_IMAGE = { type: "image", payload: { url: "https://cdn.test/shot.jpg" } };

// Stub fetch dispatching by URL: the Facebook CDN URL returns fake
// image bytes; api.ocr.space returns the canned OCR text (or an error).
function ocrStubFetch(ocrText, { ocrError = false, ocrEmpty = false, downloadError = false, imageBytes = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url).startsWith("https://api.ocr.space/")) {
      if (ocrError) return { ok: false, json: async () => null };
      return {
        ok: true,
        json: async () => ({
          OCRExitCode: 1, IsErroredOnProcessing: false,
          ParsedResults: [{ ParsedText: ocrEmpty ? "" : ocrText }],
        }),
      };
    }
    if (downloadError) return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
    const bytes = imageBytes ?? new TextEncoder().encode("fake-jpg-bytes");
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

async function openScreenshotWait(parity, psid = USER_PSID) {
  await parity.handleText(psid, "/getcode");
  await parity.handleText(psid, "٠١٢٠٧٨٢٩٣٨٨"); // code 9063955
  await parity.handleText(psid, "لمياء وائل شرف");
}

test("get-code OCR: saved name + code present → activation, wait clears", async () => {
  const fetchImpl = ocrStubFetch("Coptic Dictionary\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف");
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا لمياء وائل شرف والرقم الكودي الخاص بك هو: 9063955/u);
  assert.ok(fetchImpl.calls.some((u) => u.startsWith("https://api.ocr.space/")), "OCR was called");
  assert.equal(await parity.handleImage(USER_PSID, SHOT_IMAGE), null, "a second image does not repeat the activation");
});

test("get-code OCR: any saved name counts — a non-Coptic name accepts too", async () => {
  const fetchImpl = ocrStubFetch("أحمد محمد\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف");
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا/u, "no specific name is ever checked");
});

test("get-code OCR: number showing unsaved → exact rejection, wait stays open, good re-send activates", async () => {
  const unsavedForms = [
    "+201207829388",
    "+20 120 782 9388",
    "01207829388",
    "٠١٢٠٧٨٢٩٣٨٨",
  ];
  for (const form of unsavedForms) {
    const fetchImpl = ocrStubFetch(`${form}\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف`);
    const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
    await openScreenshotWait(parity);
    const rejected = await parity.handleImage(USER_PSID, SHOT_IMAGE);
    assert.equal(
      rejected.texts[0].text,
      "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.",
      `unsaved form ${form} gets the exact rejection text`,
    );
    // The wait stays open: the same unsaved screenshot is rejected again.
    const retry = await parity.handleImage(USER_PSID, SHOT_IMAGE);
    assert.equal(
      retry.texts[0].text,
      "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.",
      "the wait is still open on a repeated unsaved screenshot",
    );
  }
});

test("get-code OCR: rejected unsaved screenshot, then a good re-send activates", async () => {
  let ocrText = "+201207829388\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف";
  const fetchImpl = async (url) => {
    if (String(url).startsWith("https://api.ocr.space/")) {
      return {
        ok: true,
        json: async () => ({ OCRExitCode: 1, IsErroredOnProcessing: false, ParsedResults: [{ ParsedText: ocrText }] }),
      };
    }
    return { ok: true, arrayBuffer: async () => new TextEncoder().encode("fake-jpg").buffer };
  };
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const rejected = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.equal(rejected.texts[0].text, "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.");
  ocrText = "Coptic Dictionary\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف";
  const activated = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(activated.texts[0].text, /تم تفعيل اشتراكك عزيزنا/u, "a good re-send activates after the rejection");
});

test("get-code OCR: code missing → single rejection text, wait stays open", async () => {
  const fetchImpl = ocrStubFetch("Coptic Dictionary\nتم التسجيل");
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const rejected = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.equal(rejected.texts[0].text, "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.");
  const again = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.equal(again.texts[0].text, "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.", "the wait stays open after a no-code rejection");
});

test("get-code OCR: a different name with the right code now activates (the name is never checked)", async () => {
  // User rule 28 Nov 2026: the name is not checked at all — only the
  // number being saved and the code matter. The code is unique per
  // student, so another student's screenshot shows a different code.
  const fetchImpl = ocrStubFetch("Coptic\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: أحمد محمد علي");
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا/);
});

test("get-code OCR: no key configured → skipped, activation as before, zero OCR calls", async () => {
  const fetchImpl = ocrStubFetch("Coptic Dictionary\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف");
  const parity = makeParity({ fetchImpl }); // no ocrApiKey
  await openScreenshotWait(parity);
  const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا/u);
  assert.equal(fetchImpl.calls.length, 0, "no download and no OCR call without a key");
});

test("get-code OCR: OCR error / empty text / download failure → fail open to activation", async () => {
  const cases = [
    ocrStubFetch("ignored", { ocrError: true }),
    ocrStubFetch("ignored", { ocrEmpty: true }),
    ocrStubFetch("ignored", { downloadError: true }),
  ];
  for (const fetchImpl of cases) {
    const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
    await openScreenshotWait(parity);
    const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
    assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا/u, "any OCR problem fails open to the activation reply");
  }
});

test("get-code OCR: oversize image → skipped, activation, no OCR call", async () => {
  const fetchImpl = ocrStubFetch("ignored", { imageBytes: new Uint8Array(1048577) });
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  await openScreenshotWait(parity);
  const shot = await parity.handleImage(USER_PSID, SHOT_IMAGE);
  assert.match(shot.texts[0].text, /تم تفعيل اشتراكك عزيزنا/u);
  assert.ok(!fetchImpl.calls.some((u) => u.startsWith("https://api.ocr.space/")), "oversize images never reach OCR.space");
});

test("get-code OCR: image with no wait stays silent even with a key configured", async () => {
  const fetchImpl = ocrStubFetch("Coptic Dictionary\nتم التسجيل، الرقم الكودي الخاص بي: 9063955، اسمي: لمياء وائل شرف");
  const parity = makeParity({ ocrApiKey: "test-ocr-key", fetchImpl });
  assert.equal(await parity.handleImage(USER_PSID, SHOT_IMAGE), null);
  assert.equal(fetchImpl.calls.length, 0, "no download without an open wait");
});

// ---------------------------------------------------------------------------
// Exam gate
// ---------------------------------------------------------------------------

test("codeMatches: full-string match, alternation, fail-closed fallback", () => {
  assert.equal(codeMatches("(111|222|333)", "222"), true);
  assert.equal(codeMatches("(111|222|333)", "22"), false);
  assert.equal(codeMatches("(111|222|333)", "2222"), false);
  assert.equal(codeMatches("1234567", "1234567"), true);
  // Uncompilable pattern: the set fallback only applies to a wrapped
  // alternation; anything else blocks.
  assert.equal(codeMatches("(111|222", "111"), false);
  assert.equal(bakedPatternFor("f1", [{ formId: "f1", questions: [{ validation: { kind: "regex", pattern: "(1|2)" } }] }]), "(1|2)");
  assert.equal(bakedPatternFor("f9", []), null);
  assert.equal(examUrlFor("f1", "https://edit.test", [{ formId: "f1", submitUrl: "https://docs.google.com/forms/d/e/abc/formResponse" }]), "https://docs.google.com/forms/d/e/abc/viewform");
  assert.equal(examUrlFor("f9", "https://edit.test", []), "https://edit.test");
});

// NOTE (2026-11-29, Telegram parity): the lesson-open exam gate was
// removed — the exam link goes out directly and the Form itself asks for
// the code. The two end-to-end gate tests that drove a code through the
// lesson open were deleted with it; handleExamCode/checkExamCode stay in
// place (dormant — nothing sets examAwaiting anymore) and the pure
// helpers above are still covered.

// ---------------------------------------------------------------------------
// Admin gate + subset
// ---------------------------------------------------------------------------

test("admin gate: non-admin gets silence, unconfigured PSID means nobody is admin", async () => {
  const parity = makeParity();
  for (const cmd of ["/admin", "/users", "/bans", "/ban 123456789", "/broadcast hi", "/reload", "/liveusers", "/menuadmin"]) {
    const plan = await parity.handleText(USER_PSID, cmd);
    assert.deepEqual(plan, { texts: [], voiceUrl: null }, `${cmd} must be silent for non-admin`);
  }
  assert.deepEqual(await parity.handlePick(USER_PSID, "admin|stats"), { texts: [], voiceUrl: null }, "non-admin admin pick is silent");
  const unconfigured = createMessengerParity({ adminPsids: [] });
  const denied = await unconfigured.handleText(ADMIN_PSID, "/admin");
  assert.deepEqual(denied, { texts: [], voiceUrl: null }, "no PSID configured: fail closed, even for the would-be admin");
  assert.equal(unconfigured.isAdmin(ADMIN_PSID), false);
  assert.equal(parity.isAdmin(ADMIN_PSID), true);
  assert.equal(parity.isAdmin(USER_PSID), false);
});

test("/admin shows the 13 categories; a category shows its commands; quick replies on last text", async () => {
  const parity = makeParity();
  const dash = await parity.handleText(ADMIN_PSID, "/admin");
  assert.equal(dash.texts.length, 1);
  assert.match(dash.texts[0].text, /الإدارة/u);
  assert.ok(dash.texts[0].text.includes("⭐ الأوامر الأساسية (16 أمر)"));
  assert.ok(dash.texts[0].text.includes("🎛 القوائم والبوت (23 أمر)"));
  const last = lastTextWithReplies(dash);
  assert.equal(last.quickReplies.length, 13, "all 13 categories fit in quick replies");
  assert.equal(last.quickReplies[0].payload, "admin|cat:main");
  assert.equal(dash.menuList.kind, "admin-cats");
  const users = await parity.handlePick(ADMIN_PSID, "admin|cat:users");
  assert.match(users.texts[0].text, /المستخدمون/u);
  assert.ok(users.texts[0].text.includes("/ban"));
  assert.ok(users.texts[0].text.includes("/userdelete"));
  assert.equal(users.menuList.kind, "admin-cmds");
  const dash2 = await parity.handleText(ADMIN_PSID, "/dashboard");
  assert.match(dash2.texts[0].text, /الإدارة/u);
});

test("admin users/bans lists format from the injected sources", async () => {
  const parity = makeParity();
  const users = await parity.handleText(ADMIN_PSID, "/users");
  assert.match(users.texts[0].text, /المستخدمون: 2/u);
  assert.match(users.texts[0].text, /لمياء/u);
  assert.match(users.texts[0].text, /🚫/u, "banned user is flagged");
  const bans = await parity.handleText(ADMIN_PSID, "/bans");
  assert.match(bans.texts[0].text, /المحظورون: 1/u);
  assert.match(bans.texts[0].text, /111222333/u);
  assert.match(bans.texts[0].text, /سبام/u);
  assert.equal(formatUsersList([], 0), "👥 المستخدمون: 0\nلا يوجد مستخدمون بعد.");
  assert.equal(formatBansList({}), "🚫 لا يوجد محظورون حاليًا.");
});

test("ban parsing: target, temp hours, reason; self-ban and admin-ban denied", async () => {
  assert.deepEqual(parseBanArgs("123456789 24h سبام"), { psid: "123456789", hours: 24, reason: "سبام" });
  assert.deepEqual(parseBanArgs("123456789"), { psid: "123456789", hours: null, reason: "" });
  assert.equal(parseBanArgs("abc").psid, null);
  assert.equal(normalizeTargetPsid("msgr:123456789"), "123456789");
  assert.equal(normalizeTargetPsid("12"), null);
  assert.equal(normalizeTargetPsid("29418008754528414"), "29418008754528414");
  assert.deepEqual(parseBanArgs("29418008754528414 2h"), { psid: "29418008754528414", hours: 2, reason: "" });
  const parity = makeParity();
  const banned = await parity.handleText(ADMIN_PSID, "/ban 555666777 24h سبام");
  assert.match(banned.texts[0].text, /تم حظر 555666777 لمدة 24 ساعة — سبام/u);
  const self = await parity.handleText(ADMIN_PSID, `/ban ${ADMIN_PSID}`);
  assert.match(self.texts[0].text, /لا يمكنك حظر نفسك/u);
  const unban = await parity.handleText(ADMIN_PSID, "/unban 111222333");
  assert.match(unban.texts[0].text, /تم إلغاء حظر 111222333/u);
  const unbanMiss = await parity.handleText(ADMIN_PSID, "/unban 999888777");
  assert.match(unbanMiss.texts[0].text, /ليس محظورًا/u);
  const usage = await parity.handleText(ADMIN_PSID, "/ban xyz");
  assert.match(usage.texts[0].text, /الاستخدام/u);
});

test("admin user commands: userinfo, warns, points, leaderboard, usernote", async () => {
  const parity = makeParity();
  const info = await parity.handleText(ADMIN_PSID, "/userinfo 987654321098765");
  assert.match(info.texts[0].text, /معلومات المستخدم 987654321098765/u);
  assert.match(info.texts[0].text, /لمياء/u);
  assert.match(info.texts[0].text, /تحذيرات: 1/u);
  const warns = await parity.handleText(ADMIN_PSID, "/warns 987654321098765");
  assert.match(warns.texts[0].text, /تحذيرات 987654321098765 \(1\)/u);
  const points = await parity.handleText(ADMIN_PSID, "/points 987654321098765");
  assert.match(points.texts[0].text, /نقاط 987654321098765: 5/u);
  const board = await parity.handleText(ADMIN_PSID, "/leaderboard");
  assert.match(board.texts[0].text, /لوحة المتصدرين/u);
  assert.match(board.texts[0].text, /987654321098765 — 5 نقطة/u);
  const found = await parity.handleText(ADMIN_PSID, "/userlookup لمياء");
  assert.match(found.texts[0].text, /لمياء/u);
  const stats = await parity.handleText(ADMIN_PSID, "/usage");
  assert.match(stats.texts[0].text, /استهلاك الطلبات/u);
  assert.match(stats.texts[0].text, /اليوم: 900/u);
  const topwords = await parity.handleText(ADMIN_PSID, "/topwords");
  assert.match(topwords.texts[0].text, /ⲁⲑⲙⲟϣⲓ/u);
});

test("dangerous admin commands ask first; نعم executes, إلغاء cancels", async () => {
  const parity = makeParity();
  const ask = await parity.handleText(ADMIN_PSID, "/purgeinactive");
  assert.match(ask.texts[0].text, /تأكيد/u);
  assert.match(ask.texts[0].text, /حذف المستخدمين الخاملين/u);
  lastTextWithReplies(ask);
  const done = await parity.handleText(ADMIN_PSID, "نعم");
  assert.match(done.texts[0].text, /تم حذف \d+ مستخدم خامل/u);
  const ask2 = await parity.handleText(ADMIN_PSID, "/purgeinactive");
  assert.match(ask2.texts[0].text, /تأكيد/u);
  const cancelled = await parity.handleText(ADMIN_PSID, "إلغاء");
  assert.match(cancelled.texts[0].text, /تم الإلغاء/u);
  const after = await parity.handleText(ADMIN_PSID, "نعم");
  assert.equal(after, null, "after cancel, نعم is not a confirm — it falls through");
});

test("broadcast: confirm flow returns a task; quick-reply confirm works too", async () => {
  const parity = makeParity();
  const ask = await parity.handleText(ADMIN_PSID, "/broadcast أهلًا بالجميع");
  assert.match(ask.texts[0].text, /تأكيد البث/u);
  assert.match(ask.texts[0].text, /سيتم إرسال الرسالة إلى 2 مستخدم/u);
  lastTextWithReplies(ask);
  const go = await parity.handleText(ADMIN_PSID, "نعم");
  assert.match(go.texts[0].text, /جارٍ إرسال البث/u);
  assert.deepEqual(go.task, { type: "broadcast", text: "أهلًا بالجميع", from: ADMIN_PSID });
  const ask2 = await parity.handleText(ADMIN_PSID, "/broadcast رسالة ثانية");
  const cancel = await parity.handlePick(ADMIN_PSID, "admin|cancel-broadcast");
  assert.match(cancel.texts[0].text, /تم إلغاء البث/u);
  const noText = await parity.handleText(ADMIN_PSID, "/broadcast");
  assert.match(noText.texts[0].text, /الاستخدام/u);
});

test("admin settings persist in the store: motd, feature, blacklist", async () => {
  const parity = makeParity();
  const set = await parity.handleText(ADMIN_PSID, "/motd أهلًا بكم في القاموس");
  assert.match(set.texts[0].text, /تم تعيين رسالة اليوم/u);
  const show = await parity.handleText(ADMIN_PSID, "/motd");
  assert.match(show.texts[0].text, /أهلًا بكم في القاموس/u);
  const flag = await parity.handleText(ADMIN_PSID, "/feature quiz off");
  assert.match(flag.texts[0].text, /quiz: off/u);
  const bl = await parity.handleText(ADMIN_PSID, "/blacklist add كلمة-سيئة");
  assert.match(bl.texts[0].text, /أُضيف/u);
  const blShow = await parity.handleText(ADMIN_PSID, "/blacklist");
  assert.match(blShow.texts[0].text, /كلمة-سيئة/u);
});

test("Telegram-only admin commands answer with the reason, never silence, never a crash", async () => {
  const parity = makeParity();
  for (const cmd of ["/menuadmin", "/livesearch", "/webhook", "/exportcsv", "/2fa", "/keyboard", "/lang"]) {
    const plan = await parity.handleText(ADMIN_PSID, cmd);
    assert.ok(plan?.texts?.[0]?.text?.includes("غير متاح على ماسنجر"), `${cmd} must explain why it is not applicable`);
  }
  const na = await parity.handlePick(ADMIN_PSID, "admin|cmd:menuadmin");
  assert.match(na.texts[0].text, /غير متاح على ماسنجر/u);
});

test("dispatch commands run through the owning agent, or fall through when unwired", async () => {
  const parity = makeParity({
    runUserCommand: async (cmd) => (cmd === "quiz" ? { texts: [{ text: "سؤال الاختبار" }], voiceUrl: null } : null),
  });
  const quiz = await parity.handleText(USER_PSID, "/quiz");
  assert.equal(quiz.texts[0].text, "سؤال الاختبار");
  const unwired = makeParity();
  assert.equal(await unwired.handleText(USER_PSID, "/quiz"), null, "without the dep, a user command falls through to its owner");
  assert.equal(await unwired.handleText(USER_PSID, "/wordinfo ⲁⲑⲙⲟϣⲓ"), null);
});

// The real wiring (src/dispatch-commands.js): every dispatch command
// answers through both entry points — typed text (any user) and the
// admin-menu quick reply (admin) — and none of them reaches the
// "لم يتم توصيله بعد" placeholder. Parked quiz/game commands answer
// with their honest paused message instead.
test("dispatch commands are wired: no command reaches the unwired placeholder", async () => {
  const runUserCommand = createDispatchCommands({
    getUserRecord: async () => ({ record: { name: "لمياء" }, history: [{ q: "ⲁⲑⲙⲟϣⲓ" }] }),
    saveUserRecord: async () => true,
    clearHistory: async () => true,
    wordCard: async (record) => ({ texts: [{ text: `CARD ${record.id}` }], voiceUrl: null }),
    hasRecordedVoice: async () => false,
    adminStore: { get: async () => null, put: async () => true, del: async () => true },
    isAdmin: (psid) => psid === ADMIN_PSID,
    firstAdminPsid: ADMIN_PSID,
    listErrors: async () => [],
  });
  const parity = makeParity({ runUserCommand });
  const args = {
    wordsearch: "ⲁⲑⲙⲟϣⲓ", wordinfo: "ⲁⲑⲙⲟϣⲓ", translate: "ⲁⲑⲙⲟϣⲓ",
    similar: "ⲁⲑⲙⲟϣⲓ", startswith: "ⲁ", pronounce: "ⲁⲑⲙⲟϣⲓ",
    removefav: "ⲁⲑⲙⲟϣⲓ", suggestword: "ⲁⲑⲙⲟϣⲓ — معنى", contribute: "ⲁⲑⲙⲟϣⲓ — معنى",
  };
  for (const cmd of ADMIN_DISPATCH_COMMANDS) {
    const arg = args[cmd] ? ` ${args[cmd]}` : "";
    const viaText = await parity.handleText(USER_PSID, `/${cmd}${arg}`);
    assert.ok(viaText, `/${cmd} via text must return a plan`);
    assert.ok(!viaText.texts[0].text.includes("لم يتم توصيله بعد"), `/${cmd} via text must not hit the placeholder`);
    const viaPick = await parity.handlePick(ADMIN_PSID, `admin|cmd:${cmd}`);
    assert.ok(viaPick, `/${cmd} via admin pick must return a plan`);
    assert.ok(!viaPick.texts[0].text.includes("لم يتم توصيله بعد"), `/${cmd} via admin pick must not hit the placeholder`);
    if (PARKED_DISPATCH_MESSAGES[cmd]) {
      assert.equal(viaText.texts[0].text, PARKED_DISPATCH_MESSAGES[cmd], `/${cmd} must answer with its parked message`);
    }
  }
});

test("/reload reports live counts and the auto-sync note", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(ADMIN_PSID, "/reload");
  assert.match(plan.texts[0].text, /27 درسًا في 2 مستويين/u);
  assert.match(plan.texts[0].text, /30 دقيقة/u);
});

test("tickets and drive admin: list, view, reply task, drive status", async () => {
  const parity = makeParity({
    listTickets: async () => [{ id: "7", subject: "مشكلة في الدرس", status: "مفتوحة" }],
    getTicket: async () => ({ id: "7", userId: USER_PSID, subject: "مشكلة في الدرس", status: "مفتوحة", messages: [] }),
    getDriveConfig: async () => ({ configured: true }),
  });
  const tickets = await parity.handleText(ADMIN_PSID, "/tickets");
  assert.match(tickets.texts[0].text, /مشكلة في الدرس/u);
  const reply = await parity.handleText(ADMIN_PSID, "/reply 7 تم الحل، جرّب مرة أخرى");
  assert.deepEqual(reply.task, { type: "send-dm", to: USER_PSID, text: "تم الحل، جرّب مرة أخرى", from: ADMIN_PSID });
  const drive = await parity.handleText(ADMIN_PSID, "/drive");
  assert.match(drive.texts[0].text, /مهيأ ومتصل/u);
});

// ---------------------------------------------------------------------------
// Welcome / routing
// ---------------------------------------------------------------------------

test("/start lists the parity commands; /help, /menu, /app, /about work; unknown text falls through", async () => {
  const parity = makeParity();
  const start = await parity.handleText(USER_PSID, "/start");
  assert.match(start.texts[0].text, /\/learn/u);
  assert.match(start.texts[0].text, /\/cert/u);
  assert.match(start.texts[0].text, /\/getcode/u);
  lastTextWithReplies(start);
  const help = await parity.handleText(USER_PSID, "/help");
  assert.match(help.texts[0].text, /المساعدة/u);
  const menu = await parity.handleText(USER_PSID, "/menu");
  assert.match(menu.texts[0].text, /القائمة/u);
  assert.equal(menu.menuList.kind, "menu");
  const app = await parity.handleText(USER_PSID, "/app");
  assert.ok(app.texts[0].text.includes(LEARN_APP_URL));
  assert.equal(await parity.handleText(USER_PSID, "ⲁⲑⲙⲟϣⲓ"), null, "a plain word is not parity — dictionary search decides");
  assert.equal(await parity.handleText(USER_PSID, "/unknowncmd"), null);
  assert.equal(await parity.handleText(USER_PSID, "   "), null);
  assert.equal(await parity.handlePick(USER_PSID, "learn|bogus"), null);
  assert.equal(await parity.handlePick(USER_PSID, ""), null);
});

test("menu label taps (8 Dec 2026): a quick-reply tap runs its item, never a search", async () => {
  const parity = makeParity();
  // The live bug: tapping "🎓 التعلم" answered "لا توجد نتائج" instead
  // of the learning levels — Botcake forwards the tap as its bare title
  // text, and no branch recognized the label.
  await parity.handleText(USER_PSID, "/menu");
  const learn = await parity.handleText(USER_PSID, "🎓 التعلم");
  assert.match(learn.texts[0].text, /اختر المستوى/u);
  assert.equal(learn.menuList.kind, "learn-home");
  await parity.handleText(USER_PSID, "/menu");
  const cert = await parity.handleText(USER_PSID, "🎓 الشهادة");
  assert.match(cert.texts[0].text, /اختر مستوى الشهادة/u);
  await parity.handleText(USER_PSID, "/menu");
  const code = await parity.handleText(USER_PSID, "🔑 الرقم الكودي");
  assert.match(code.texts[0].text, /اكتب رقم موبايلك/u);
  await parity.handleText(USER_PSID, "/menu");
  const links = await parity.handleText(USER_PSID, "🔗 روابط القاموس");
  assert.match(links.texts[0].text, /روابط القاموس/u);
  await parity.handleText(USER_PSID, "/menu");
  const search = await parity.handleText(USER_PSID, "🔍 بحث");
  assert.match(search.texts[0].text, /أرسل الكلمة التي تريد البحث عنها/u);
  await parity.handleText(USER_PSID, "/menu");
  const help = await parity.handleText(USER_PSID, "❓ مساعدة");
  assert.match(help.texts[0].text, /المساعدة/u);
  await parity.handleText(USER_PSID, "/menu");
  const share = await parity.handleText(USER_PSID, "📣 مشاركة الإعلان");
  assert.equal(share.shareReply, true);
  await parity.handleText(USER_PSID, "/menu");
  const name = await parity.handleText(USER_PSID, "✍️ اكتب اسمك بالقبطية");
  assert.match(name.texts[0].text, /اكتب اسمك بالعربي أو بالإنجليزي/u);
  // The emoji is what makes it a tap: the same words typed bare (no
  // emoji) keep falling through to the dictionary search.
  await parity.handleText(USER_PSID, "/menu");
  assert.equal(await parity.handleText(USER_PSID, "بحث"), null);
  assert.equal(await parity.handleText(USER_PSID, "الشهادة"), null);
});

test("lesson nav taps (8 Dec 2026): emoji'd nav titles and the bare exam title work", async () => {
  const parity = makeParity();
  await parity.handlePick(USER_PSID, "learn|lesson:m_learn_l1_03");
  // The exam quick-reply title drops its emoji (Meta's 20-char cap):
  // the tap arrives as bare "الامتحان الإلكتروني".
  const exam = await parity.handleText(USER_PSID, "الامتحان الإلكتروني");
  assert.ok(exam.texts.some((t) => /📝 الامتحان الإلكتروني: https:\/\/docs\.google\.com\/forms\/d\//u.test(t.text)), "bare exam title opens the exam link");
  // Nav titles carry their button emoji — they still navigate.
  const next = await parity.handleText(USER_PSID, "التالي ⏭");
  assert.equal(next.lessonOpen, true, "التالي ⏭ opens the next lesson");
  const prev = await parity.handleText(USER_PSID, "⏮ السابق");
  assert.equal(prev.lessonOpen, true, "⏮ السابق opens the previous lesson");
  const back = await parity.handleText(USER_PSID, "🔙 رجوع");
  assert.equal(back.menuList.kind, "level", "🔙 رجوع returns to the level menu");
  const home = await parity.handleText(USER_PSID, "🏠 الرئيسية");
  assert.equal(home.menuList.kind, "menu", "🏠 الرئيسية returns to the main menu");
});

test("banned users get silence from parity handlers", async () => {
  const parity = makeParity({ isBanned: async (psid) => psid === USER_PSID });
  assert.deepEqual(await parity.handleText(USER_PSID, "/learn"), { texts: [], voiceUrl: null });
  assert.deepEqual(await parity.handlePick(USER_PSID, "learn|levels"), { texts: [], voiceUrl: null });
  const ok = await parity.handleText(ADMIN_PSID, "/learn");
  assert.match(ok.texts[0].text, /التعلم/u);
});

// ---------------------------------------------------------------------------
// Voice recording (/record)
// ---------------------------------------------------------------------------

// Three words the fake dictionary knows; the fake nextUnrecorded mirrors
// Telegram's voiceNext (first id with no recording, in dictionary order).
// NOTE: the ids are 1/2/3 on purpose — the real baked-in manifest already
// records 55 and 25344, and recordedIds() merges it, so reusing those ids
// would make the fake dictionary look fully recorded.
const RECORD_WORDS = [
  { id: 1, coptic: "ⲁⲑⲙⲟϣⲓ", pronunciation: "athmoshi", english: "sneeze", meaning: "عطسة" },
  { id: 2, coptic: "ⲁⲅⲅⲉⲗⲉⲓⲛ", pronunciation: "angelein", english: "angel", meaning: "ملاك" },
  { id: 3, coptic: "ⲁ ⲁⲗⲫⲁ", pronunciation: "a alpha", english: "alpha", meaning: "ألفا" },
];

function makeRecordParity(overrides = {}) {
  const saved = []; // { key, bytes, contentType }
  const parity = makeParity({
    putRecording: async (key, bytes, contentType) => {
      saved.push({ key, bytes, contentType });
      return { ok: true };
    },
    fetchImpl: async () => ({
      ok: true,
      headers: { get: (name) => (String(name).toLowerCase() === "content-type" ? "audio/mp4" : null) },
      arrayBuffer: async () => new Uint8Array(210).buffer,
    }),
    searchWords: async (query) => RECORD_WORDS.filter(
      (w) => w.coptic.includes(query) || w.english.includes(query) || w.meaning.includes(query),
    ),
    nextUnrecorded: async (recordedIds) => {
      const next = RECORD_WORDS.find((w) => !recordedIds.has(String(w.id)));
      if (!next) return null;
      return { ...next, recorded: recordedIds.size, total: RECORD_WORDS.length };
    },
    ...overrides,
  });
  return { parity, saved };
}

const RECORD_AUDIO = { type: "audio", payload: { url: "https://cdn.test/voice.mp4" } };

test("record: sequential session records the first unrecorded word, then advances", async () => {
  const { parity, saved } = makeRecordParity();
  const start = await parity.handleText(ADMIN_PSID, "/record");
  assert.match(start.texts[0].text, /ⲁⲑⲙⲟϣⲓ/u);
  assert.match(start.texts[0].text, /3 مرات/u, "the prompt asks for the word 3 times in one recording");
  const done = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(done.texts[0].text, /تم حفظ تسجيل/u);
  assert.match(done.texts[0].text, /ⲁⲑⲙⲟϣⲓ/u);
  assert.match(done.texts[0].text, /ⲁⲅⲅⲉⲗⲉⲓⲛ/u, "after saving, the next unrecorded word is prompted");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].key, "recorded/1.mp4", "Messenger voice notes arrive as MP4/AAC and are stored raw");
  assert.equal(saved[0].contentType, "audio/mp4");
  assert.ok(saved[0].bytes.byteLength >= 100);
});

test("record: recording every word ends the session with the completion text", async () => {
  const { parity } = makeRecordParity();
  await parity.handleText(ADMIN_PSID, "/record");
  for (const word of RECORD_WORDS) {
    const done = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
    assert.match(done.texts[0].text, new RegExp(word.coptic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"));
  }
  const last = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(last.texts[0].text, /لبدء التسجيل/u, "no session left once every word is recorded");
});

test("record_choose: search, bare-number pick, and quick-reply pick start a chosen recording", async () => {
  const { parity, saved } = makeRecordParity();
  const ask = await parity.handleText(ADMIN_PSID, "/record_choose");
  assert.match(ask.texts[0].text, /أرسل الكلمة/u);
  const list = await parity.handleText(ADMIN_PSID, "ⲁ");
  assert.match(list.texts[0].text, /اختر الكلمة/u);
  assert.match(list.texts[0].text, /أرسل رقمًا للاختيار/u);
  assert.equal(list.menuList.kind, "record-choose");
  assert.equal(list.menuList.items.length, 3);
  const picked = await parity.handleText(ADMIN_PSID, "2");
  assert.match(picked.texts[0].text, /ⲁⲅⲅⲉⲗⲉⲓⲛ/u, "bare number 2 picks the second listed word");
  const done = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(done.texts[0].text, /تم حفظ تسجيل/u);
  assert.equal(saved[0].key, "recorded/2.mp4");
  assert.match(done.texts[0].text, /أرسل كلمة أخرى/u, "chosen mode stays in choose mode after one recording");

  const { parity: parity2 } = makeRecordParity();
  await parity2.handleText(ADMIN_PSID, "/record_choose");
  await parity2.handleText(ADMIN_PSID, "ⲁ");
  const viaPayload = await parity2.handlePick(ADMIN_PSID, "record|pick:3");
  assert.match(viaPayload.texts[0].text, /ⲁ ⲁⲗⲫⲁ/u, "record|pick:<id> quick reply starts the recording");
});

test("record: re-recording a word that already has one says it replaces the old recording", async () => {
  const { parity, saved } = makeRecordParity();
  await parity.handleText(ADMIN_PSID, "/record_choose");
  await parity.handleText(ADMIN_PSID, "ⲁⲑⲙⲟϣⲓ");
  const first = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.doesNotMatch(first.texts[0].text, /استبدل/u);
  await parity.handleText(ADMIN_PSID, "/record_choose");
  await parity.handleText(ADMIN_PSID, "ⲁⲑⲙⲟϣⲓ");
  const second = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(second.texts[0].text, /استبدل التسجيل السابق/u);
  assert.equal(saved.length, 2);
  assert.equal(saved[1].key, "recorded/1.mp4", "re-record overwrites the same R2 key");
});

test("record: non-admins get silence; a voice with no session is told to send /record", async () => {
  const { parity } = makeRecordParity();
  assert.deepEqual(await parity.handleText(USER_PSID, "/record"), { texts: [], voiceUrl: null });
  assert.deepEqual(await parity.handleAudio(USER_PSID, RECORD_AUDIO), { texts: [], voiceUrl: null });
  const stray = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(stray.texts[0].text, /\/record/u);
});

test("record: a failed download keeps the session open; /record_stop and /cancel end it", async () => {
  const { parity, saved } = makeRecordParity({
    fetchImpl: async () => ({ ok: false, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) }),
  });
  await parity.handleText(ADMIN_PSID, "/record");
  const failed = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(failed.texts[0].text, /تعذّر تنزيل الصوت/u);
  assert.equal(saved.length, 0);
  const noFile = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: {} });
  assert.match(noFile.texts[0].text, /لم يصل أي ملف صوتي/u);
  const stopped = await parity.handleText(ADMIN_PSID, "/record_stop");
  assert.match(stopped.texts[0].text, /تم إيقاف جلسة التسجيل/u);
  const afterStop = await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(afterStop.texts[0].text, /\/record/u);

  const { parity: parity2 } = makeRecordParity();
  await parity2.handleText(ADMIN_PSID, "/record");
  const cancelled = await parity2.handleText(ADMIN_PSID, "/cancel");
  assert.match(cancelled.texts[0].text, /تم الإلغاء/u);
  const afterCancel = await parity2.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  assert.match(afterCancel.texts[0].text, /\/record/u, "/cancel clears the record session");
});

test("record: unwired deps answer with the not-wired text, never silence", async () => {
  const parity = makeParity();
  const plan = await parity.handleText(ADMIN_PSID, "/record");
  assert.match(plan.texts[0].text, /غير موصّل/u);
});

test("record: voicecoverage counts the manifest plus the live overlay", async () => {
  const { parity } = makeRecordParity();
  const before = await parity.handleText(ADMIN_PSID, "/voicecoverage");
  assert.match(before.texts[0].text, /2 كلمة/u, "the baked-in manifest has 55 and 25344");
  await parity.handleText(ADMIN_PSID, "/record");
  await parity.handleAudio(ADMIN_PSID, RECORD_AUDIO);
  const after = await parity.handleText(ADMIN_PSID, "/voicecoverage");
  assert.match(after.texts[0].text, /3 كلمة/u, "a fresh /record counts before its manifest line lands");
});

// ---------------------------------------------------------------------------
// Voice delete (/voice_delete)
// ---------------------------------------------------------------------------

// A parity instance whose DO overlay lives in a Map the test can read,
// and whose R2 deletes are captured instead of executed.
function makeDeleteParity(seedOverlay = {}, deleteRecordingImpl = null) {
  const overlayStore = new Map();
  if (Object.keys(seedOverlay).length) overlayStore.set("recorded:overlay", { ...seedOverlay });
  const deletedKeys = [];
  const inner = deleteRecordingImpl ?? (async () => ({ ok: true }));
  const parity = makeParity({
    adminStore: {
      get: async (key) => overlayStore.get(String(key)) ?? null,
      put: async (key, value) => { overlayStore.set(String(key), value); return true; },
      del: async (key) => overlayStore.delete(String(key)),
    },
    deleteRecording: async (key) => { deletedKeys.push(key); return inner(key); },
  });
  return { parity, overlayStore, deletedKeys };
}

test("voice_delete: non-admins get silence; missing/invalid id gets the usage hint", async () => {
  const { parity } = makeDeleteParity();
  assert.deepEqual(await parity.handleText(USER_PSID, "/voice_delete 55"), { texts: [], voiceUrl: null });
  for (const bad of ["/voice_delete", "/voice_delete abc", "/voice_delete 0", "/voice_delete -5", "/voice_delete 1.5"]) {
    const plan = await parity.handleText(ADMIN_PSID, bad);
    assert.match(plan.texts[0].text, /الاستخدام: \/voice_delete <رقم الكلمة>/u, bad);
  }
});

test("voice_delete: the 25318 case — an overlay-only recording is removed, R2 keys deleted", async () => {
  const { parity, overlayStore, deletedKeys } = makeDeleteParity({ 25318: "25318.mp4", 155: "155.mp4" });
  const plan = await parity.handleText(ADMIN_PSID, "/voice_delete 25318");
  assert.match(plan.texts[0].text, /تم حذف التسجيل الصوتي للكلمة 25318/u);
  assert.match(plan.texts[0].text, /ستعود للنطق المُولَّد/u);
  assert.doesNotMatch(plan.texts[0].text, /تعذّر/u, "no R2 warning when the delete succeeds");
  assert.deepEqual(deletedKeys, ["recorded/25318.mp4", "recorded/25318.mp3"], "raw file + .mp3 sibling");
  assert.deepEqual(overlayStore.get("recorded:overlay"), { 155: "155.mp4" }, "the key is removed, not tombstoned — the manifest never had it");
});

test("voice_delete: Arabic-Indic digits fold like everywhere else", async () => {
  const { parity, overlayStore } = makeDeleteParity({ 25318: "25318.mp4" });
  const plan = await parity.handleText(ADMIN_PSID, "/voice_delete ٢٥٣١٨");
  assert.match(plan.texts[0].text, /تم حذف التسجيل الصوتي للكلمة 25318/u);
  assert.deepEqual(overlayStore.get("recorded:overlay"), {});
});

test("voice_delete: a manifest id is tombstoned so playback falls back to prebuilt", async () => {
  const { RECORDED_DELETED } = await import("../src/record-voice.js");
  const { parity, overlayStore, deletedKeys } = makeDeleteParity();
  const plan = await parity.handleText(ADMIN_PSID, "/voice_delete 55");
  assert.match(plan.texts[0].text, /تم حذف التسجيل الصوتي للكلمة 55/u);
  assert.deepEqual(deletedKeys, ["recorded/55.ogg", "recorded/55.mp3"]);
  assert.deepEqual(overlayStore.get("recorded:overlay"), { 55: RECORDED_DELETED });
  // The tombstone stops the count too: /voicecoverage drops to 1.
  const coverage = await parity.handleText(ADMIN_PSID, "/voicecoverage");
  assert.match(coverage.texts[0].text, /1 كلمة/u);
});

test("voice_delete: an id with no recording reports not-found and deletes nothing", async () => {
  const { parity, overlayStore, deletedKeys } = makeDeleteParity({ 155: "155.mp4" });
  const plan = await parity.handleText(ADMIN_PSID, "/voice_delete 999");
  assert.match(plan.texts[0].text, /لا يوجد تسجيل صوتي محفوظ للكلمة 999/u);
  assert.deepEqual(deletedKeys, []);
  assert.deepEqual(overlayStore.get("recorded:overlay"), { 155: "155.mp4" }, "overlay untouched");
});

test("voice_delete: a failed R2 delete still clears the voice and warns", async () => {
  const { parity, overlayStore, deletedKeys } = makeDeleteParity(
    { 25318: "25318.mp4" },
    async () => ({ ok: false, error: "r2-down" }),
  );
  const plan = await parity.handleText(ADMIN_PSID, "/voice_delete 25318");
  assert.match(plan.texts[0].text, /تم حذف التسجيل الصوتي للكلمة 25318/u, "the overlay clear is what fixes playback");
  assert.match(plan.texts[0].text, /تعذّر حذف الملف من R2 \(r2-down\)/u);
  assert.deepEqual(overlayStore.get("recorded:overlay"), {}, "overlay cleared despite the R2 failure");
});

test("voice_delete: an unwired R2 delete still clears the voice and says so", async () => {
  const overlayStore = new Map([["recorded:overlay", { 25318: "25318.mp4" }]]);
  const bare = makeParity({
    adminStore: {
      get: async (key) => overlayStore.get(String(key)) ?? null,
      put: async (key, value) => { overlayStore.set(String(key), value); return true; },
      del: async (key) => overlayStore.delete(String(key)),
    },
  });
  const plan = await bare.handleText(ADMIN_PSID, "/voice_delete 25318");
  assert.match(plan.texts[0].text, /تم حذف التسجيل الصوتي للكلمة 25318/u);
  assert.match(plan.texts[0].text, /حذف نسخة R2 غير موصّل/u);
  assert.deepEqual(overlayStore.get("recorded:overlay"), {});
});

