// Shafawy grade POST (الشفوي → Sheet) — unit tests for
// src/shafawy-sheet.js. No live network: the Apps Script web app is a
// fake fetch.
import test from "node:test";
import assert from "node:assert/strict";
import {
  cairoDateTime,
  shafawyLessonTitle,
  buildShafawyGrade,
  postShafawyGrade,
} from "../src/shafawy-sheet.js";

const ENV = {
  SHAFAWY_SHEET_URL: "https://script.google.com/macros/s/test/exec",
  SHAFAWY_SHEET_SECRET: "shafawy-secret",
};

test("cairoDateTime is Africa/Cairo YYYY-MM-DD HH:mm", () => {
  const at = new Date("2026-11-29T04:45:00.000Z"); // 06:45 EET
  assert.equal(cairoDateTime(at), "2026-11-29 06:45");
  assert.match(cairoDateTime(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u);
});

test("shafawyLessonTitle strips a ' — ' level prefix, leaves a plain title alone", () => {
  assert.equal(shafawyLessonTitle("المستوى الأول — الدرس الاول"), "الدرس الاول");
  assert.equal(shafawyLessonTitle("الدرس الاول"), "الدرس الاول");
  assert.equal(shafawyLessonTitle("المستوى الثاني — فيديو المراجعة الاولى"), "فيديو المراجعة الاولى");
  assert.equal(shafawyLessonTitle(""), "");
  assert.equal(shafawyLessonTitle(null), "");
});

test("buildShafawyGrade carries the exact POST contract (platform defaults to مسنجر)", () => {
  const grade = buildShafawyGrade({ name: "لمياء", code: "5307205", lessonTitle: "المستوى الأول — الدرس الاول", score: 6, total: 8 });
  assert.deepEqual(grade, {
    name: "لمياء",
    code: "5307205",
    lesson: "الدرس الاول",
    score: 6,
    total: 8,
    date: grade.date,
    platform: "مسنجر",
  });
  assert.match(grade.date, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u);
  assert.equal(buildShafawyGrade({ name: "x", code: "", lessonTitle: "الدرس الاول", score: 0, total: 0, platform: "تيليجرام" }).platform, "تيليجرام");
});

test("postShafawyGrade POSTs JSON with the secret and returns the row", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return { ok: true, json: async () => ({ ok: true, row: 3, created: false, total: 7 }) };
  };
  const grade = { name: "لمياء", code: "5307205", lesson: "الدرس الاول", score: 3, total: 4, date: "2026-11-29 06:45", platform: "مسنجر" };
  const result = await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, fetchImpl);
  assert.deepEqual(result, { ok: true, row: 3, updated: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENV.SHAFAWY_SHEET_URL);
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers["content-type"], "application/json");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.secret, "shafawy-secret");
  assert.equal(body.lesson, "الدرس الاول");
  assert.equal(body.score, 3);
  assert.equal(body.platform, "مسنجر");
});

test("postShafawyGrade: a doGet-shaped reply with no numeric row is a FAILURE", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ ok: true, service: "shafawy-grades" }) });
  const grade = { name: "لمياء", code: "5307205", lesson: "الدرس الاول", score: 3, total: 4, date: "2026-11-29 06:45", platform: "مسنجر" };
  assert.deepEqual(await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, fetchImpl), { ok: false, error: "shafawy-unreadable" });
});

test("postShafawyGrade never throws: missing config, HTTP error, bad JSON, network throw", async () => {
  const grade = { name: "لمياء", code: "5307205", lesson: "الدرس الاول", score: 3, total: 4, date: "2026-11-29 06:45", platform: "مسنجر" };
  assert.deepEqual(await postShafawyGrade("", "", grade, async () => ({ ok: true, json: async () => ({ ok: true, row: 1 }) })), { ok: false, error: "shafawy-unconfigured" });
  assert.deepEqual(await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, async () => ({ ok: false, status: 500, json: async () => ({}) })), { ok: false, error: "shafawy-unreadable" });
  assert.deepEqual(await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, async () => ({ ok: true, json: async () => { throw new Error("bad json"); } })), { ok: false, error: "shafawy-unreadable" });
  assert.deepEqual(await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, async () => { throw new Error("network down"); }), { ok: false, error: "shafawy-unreachable" });
  assert.deepEqual(await postShafawyGrade(ENV.SHAFAWY_SHEET_URL, ENV.SHAFAWY_SHEET_SECRET, grade, async () => ({ ok: true, json: async () => ({ ok: false, error: "no-column" }) })), { ok: false, error: "shafawy-unreadable" });
});
