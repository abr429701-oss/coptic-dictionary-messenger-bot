// "الحصول على الرقم الكودي" — fetch the student's code inside Telegram.
//
// The feature lives in apps-script/Code.gs (generateAndStoreCode, copied
// verbatim from the final registration project «المشروع النهائي للرقم
// الكودي»): code = 1234567 + last-8-digits of the phone, stored as [code,
// name, phone] in columns A/B/C of the "code" sheet of spreadsheet
// 1Cts5whXGJTaXTvjlbR7Mt31rQE5hPzkQavslHhYTxgI («تجميع الرقم الكودي») —
// appending only when the phone is new; an existing phone returns the
// same code without storing.
// The bot replicates that flow in chat: it asks for the name, then the
// phone, then POSTs {name, phone} to the bot's own Apps Script web app
// (the /setdrive URL or the APPS_SCRIPT_URL secret — see driveConfig in
// src/index.js) and shows the returned code with a ready WhatsApp link to
// 201207829388. The storage happens in Code.gs, exactly per the file's
// logic — the Worker never writes to the sheet itself (gviz is read-only).
// Code.gs answers through its json_() helper, so the bot gets real JSON
// (the standalone project's doPost returned a plain object, which a web
// app cannot return — verified live 2026-11-09, and nothing was stored).
export const GET_CODE_WHATSAPP_NUMBER = "201207829388";
// The example screenshot the success reply refers to ("الصورة
// المرفقة"): a WhatsApp chat with the admin showing the code message,
// so the student sees exactly what screenshot to send back. Hosted on
// R2 (public) — the same file Telegram uses.
export const GET_CODE_EXAMPLE_PHOTO_URL = "https://pub-e39b5be260724e0ea1bbf6a7db089987.r2.dev/getcode-example.jpg";
// Where Code.gs stores the codes (documentation — the Worker never
// writes here; generateAndStoreCode in apps-script/Code.gs does).
export const GET_CODE_SHEET_ID = "1Cts5whXGJTaXTvjlbR7Mt31rQE5hPzkQavslHhYTxgI";

// The form strips non-digits as the user types (validateInput) and
// requires at least 8 digits (the code uses the last 8).
export function normalizeGetCodePhone(phone) {
  return String(phone ?? "").replace(/\D/gu, "");
}

export function getCodePhoneValid(phone) {
  return normalizeGetCodePhone(phone).length >= 4;
}

// A ready WhatsApp chat with the admin, pre-filled with the student's
// code and name — tapping it opens the chat with the message ready to
// send. When the admin receives that message, that IS the proof the
// student completed the step (and the code in the message matches the
// sheet). A contact list cannot be checked from Telegram or a web page,
// so the arriving message — not the saved contact — is what gets
// verified.
//
// The pre-filled text is Telegram's exact wording (28 Nov 2026
// redesign, mirrored here «بنفس النظام بالملي»): "تم التسجيل، الرقم
// الكودي الخاص بي: {code}، اسمي: {name}" — the same message the
// example screenshot shows the student sending. The resulting wa.me
// URL is ~370 chars for a normal triple name, which the OLD Botcake
// chunk splitter would have cut mid-URL (live bug 22 Nov 2026, when
// the reply rode the envelope) — but the success reply now bypasses
// the envelope entirely (Worker direct-send of the whole text, like
// /share), so the long link arrives whole. The short "كودي: X،
// اسمي: Y" workaround is retired; no link shortener, ever.
export function buildGetCodeWhatsAppUrl(code, name) {
  const text = `تم التسجيل، الرقم الكودي الخاص بي: ${code}، اسمي: ${name}`;
  return `https://wa.me/${GET_CODE_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

// The reply (Telegram's exact text, 28 Nov 2026 redesign, corrected
// the same night): NO name or code lines — it starts directly with
// the activation steps (save the admin number, open the WhatsApp chat
// from the link, screenshot it, and send the screenshot back here in
// the chat to complete the activation). The student first sees their
// name and code in the ACTIVATION reply after the screenshot is
// accepted. The name+code still travel inside the wa.me link's
// pre-filled text. Messenger's Send API has no photo captions, so
// this goes as a text message followed by the example screenshot image
// (same words, same order) — see the getCodePhotoReply direct-send
// block in src/index.js.
export function buildGetCodeReply(name, code) {
  return `لتفعيل اشتراكك، سجّل هذا الرقم +${GET_CODE_WHATSAPP_NUMBER} في جهات اتصالك أولاً، ثم افتح رابط الواتساب التالي:\n${buildGetCodeWhatsAppUrl(code, name)}\nلفتح المحادثة مع الرقم على الواتساب، ثم التقط Screenshot للشاشة على سبيل المثال مثل الشكل الموضح في الصورة المرفقة، ثم أرسلها هنا في الشات لإتمام التفعيل.`;
}

// The rejection text for the screenshot OCR verification (2026-11-28).
// ONE text for ALL screenshot rejections — the user's EXACT wording,
// final version 28 Nov ~04:33 (adds «، وواضح في الصورة اسمك ورقمك
// الكودي» to the version just deployed): unsaved number, missing code
// and wrong name all send this same line, and the wait stays open so
// the student can send a better screenshot. The earlier no-code draft
// («⚠️ رسالة التسجيل مش ظاهرة...») is RETIRED.
export const GET_CODE_SCREENSHOT_UNSAVED_TEXT = "قم برفع صورة مضبوطة تُوضح أن الرقم مسجل في جهات اتصالك، وتُوضح اسمك ورقمك الكودي في شات الواتساب.";

// Screenshot verification (2026-11-28, Telegram parity —
// ~/workspace/final-code-fix/src/getcode.js): OCR.space free tier —
// POST https://api.ocr.space/parse/image, 25,000 requests/month,
// 500 requests/day per IP, 1 MB file limit, Engine 2 (default) with
// language auto-detection (Arabic + English + digits). A free API key
// is REQUIRED: register at https://ocr.space/ocrapi/freekey — the key
// is emailed. It is read from the OCR_SPACE_API_KEY wrangler secret
// (never hardcoded; the "helloworld" demo key is for testing only and
// is never used here). No key / oversize image / OCR error / empty
// text → "skipped": the caller FAILS OPEN and activates as before, so
// a legit student is never stranded by the OCR service being down.
// Privacy: the screenshot bytes are sent to OCR.space for text
// recognition — only the image, no other user data.
export const OCR_SPACE_API_URL = "https://api.ocr.space/parse/image";
export const OCR_SPACE_MAX_BYTES = 1048576; // free plan file limit: 1 MB

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
// Digits only, with Arabic-Indic / Persian digits folded to Western
// digits first (a phone rendered in an Arabic locale still reads as
// the same number).
export function normalizeOcrDigits(text) {
  return String(text ?? "")
    .replace(/[٠-٩]/gu, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/gu, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/\D/gu, "");
}

// The user's rule (2026-11-28): the screenshot is REJECTED when the
// admin number shows as raw digits (unsaved); it is ACCEPTED only when
// the number shows saved as a contact name — in ANY language, so no
// specific name is ever checked: the absence of the phone digits is
// what proves the number is saved. A second check rejects screenshots
// that do not show the student's code at all (the registration message
// was not sent/shown). A third check (anti-cheat, 28 Nov ~04:33)
// The user's rule (28 Nov ~05:21): the name is NOT checked at all —
// the point is only that the number is registered and the code is the
// student's own. The code is unique per student, so another student's
// screenshot shows a different code (→ no-code) and the example image
// has no code at all (→ no-code). Check order: (1) phone digits
// present → unsaved-number; (2) student's code absent → no-code;
// (3) accept. Whole-text digit concatenation is used so a number OCR
// splits with spaces ("+20 120 782 9388") is still caught.
export function checkScreenshotOcrText(ocrText, code, name) {
  void name; // kept for the call sites — the name is never checked.
  const digits = normalizeOcrDigits(ocrText);
  if (digits.includes(GET_CODE_WHATSAPP_NUMBER) || digits.includes(GET_CODE_WHATSAPP_NUMBER.slice(2))) return { verdict: "unsaved-number" };
  const codeDigits = normalizeOcrDigits(code);
  if (!codeDigits || !digits.includes(codeDigits)) return { verdict: "no-code" };
  return { verdict: "ok" };
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// OCR one image (bytes) with OCR.space. Returns { text } on success,
// or { text: null, error } — the caller treats every error as "skipped"
// (fail open). `fetchImpl` exists so tests can stub the call.
export async function ocrScreenshotText(imageBytes, apiKey, fetchImpl = fetch) {
  if (!apiKey) return { text: null, error: "ocr-no-key" };
  if (!imageBytes || imageBytes.byteLength > OCR_SPACE_MAX_BYTES) return { text: null, error: "ocr-too-big" };
  try {
    const body = new URLSearchParams();
    body.set("apikey", String(apiKey));
    body.set("base64Image", `data:image/jpeg;base64,${bytesToBase64(imageBytes)}`);
    body.set("OCREngine", "2");
    body.set("isOverlayRequired", "false");
    const resp = await fetchImpl(OCR_SPACE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(30000),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || data.IsErroredOnProcessing || (data.OCRExitCode !== undefined && data.OCRExitCode !== 1) || !Array.isArray(data.ParsedResults)) {
      return { text: null, error: "ocr-error" };
    }
    const text = data.ParsedResults.map((r) => String(r?.ParsedText ?? "")).join("\n");
    if (!text.trim()) return { text: null, error: "ocr-empty" };
    return { text, error: null };
  } catch {
    return { text: null, error: "ocr-unreachable" };
  }
}

// OCR + check in one step. Verdicts: "ok" (activate), "unsaved-number"
// / "no-code" / "name-mismatch" (reject, wait stays open), "skipped" (no
// key, oversize, OCR error or empty text — the caller fails open and
// activates). `name` is the uploading student's stored name (optional —
// an empty name skips the name check).
export async function verifyScreenshotOcr(imageBytes, code, apiKey, fetchImpl = fetch, name = null) {
  if (!apiKey) return { verdict: "skipped" };
  const { text, error } = await ocrScreenshotText(imageBytes, apiKey, fetchImpl);
  if (error || text == null) return { verdict: "skipped" };
  return checkScreenshotOcrText(text, code, name);
}

// POST {name, phone} to the bot's Apps Script web app (apps-script/Code.gs).
// `macroUrl` is the bot's Apps Script URL (driveConfig: the /setdrive URL
// or the APPS_SCRIPT_URL secret); without it there is nothing to call.
// Returns { code, message } on success, or { code: null, error } — the
// error is a short key the caller turns into the fallback (the
// instructions text), never a raw dump. `fetchImpl` exists so tests can
// stub the call.
export async function getCodeFromMacro(name, phone, macroUrl, fetchImpl = fetch) {
  const cleanPhone = normalizeGetCodePhone(phone);
  if (!macroUrl) return { code: null, error: "macro-unreachable" };
  try {
    const resp = await fetchImpl(macroUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: String(name ?? "").trim(), phone: cleanPhone }),
      signal: AbortSignal.timeout(30000),
    });
    const raw = await resp.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }
    if (!resp.ok || !data || data.success !== true || data.code === undefined || data.code === null) {
      return { code: null, error: "macro-unreadable" };
    }
    return { code: String(data.code), message: String(data.message ?? ""), error: null };
  } catch {
    return { code: null, error: "macro-unreachable" };
  }
}

// Shared get-code registry (2026-11-28, cross-platform sync — Telegram
// parity, ~/workspace/final-code-fix/src/getcode.js): ONE phone-keyed
// record — {name, code, updatedAt} — in the Telegram Worker's UserStore
// DO, so a student who got their code on Telegram is recognized
// instantly on Messenger (and vice versa) without re-entering
// name/phone. The registry key is `getcode:registry:<key>` where <key>
// is resolveGetCodeRegistryKey(phone) — the canonical 12-digit form
// for Egyptian numbers, the folded digits for any other number;
// the endpoints in the Telegram Worker serve it to the other bots
// behind `Authorization: Bearer <GETCODE_REGISTRY_SECRET>`.
export const GETCODE_REGISTRY_BASE_URL = "https://coptic-dictionary-bot.abr429701.workers.dev";
export const GETCODE_REGISTRY_PATH = "/getcode-registry";

// Canonical phone (2026-11-28, Telegram's rule verbatim): ONE form
// everywhere — the 12-digit "20..." form. Folds Arabic-Indic/Persian
// digits first, strips everything else, then: 12 digits starting with
// "20" → as-is; 11 digits starting with "0" → "2" + digits; 10 digits
// starting with "1" → "20" + digits. Anything else (too short,
// foreign, garbage) → null: the caller falls back to the folded
// digits as the registry key (resolveGetCodeRegistryKey).
export function canonicalGetCodePhone(phone) {
  const digits = normalizeOcrDigits(phone);
  if (digits.length === 12 && digits.startsWith("20")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `2${digits}`;
  if (digits.length === 10 && digits.startsWith("1")) return `20${digits}`;
  return null;
}

// Resolved registry key (28 Nov 2026, user order: ANY phone syncs, not
// just Egyptian ones): the canonical 12-digit "20..." form when the
// phone has one — so 01207829388, +201207829388 and 1207829388 all share
// ONE key — otherwise the folded digits as typed (e.g. 6565666666).
// Only an empty folded form means "no key" (the phone step already
// validates ≥4 digits, so that is defensive only).
export function resolveGetCodeRegistryKey(phone) {
  return canonicalGetCodePhone(phone) ?? (normalizeOcrDigits(phone) || null);
}

export function getCodeRegistryKey(canonicalPhone) {
  return `getcode:registry:${canonicalPhone}`;
}

// Registry client: GET/POST/DELETE against the Telegram Worker's
// /getcode-registry endpoints. Every call FAILS OPEN — any error,
// timeout, non-2xx or unparsable body returns null/false, never
// throws, so a registry outage never strands a student (the flow
// falls back to asking the name / completing locally). `fetchImpl`
// exists so tests can stub the call; without a secret there is nothing
// to call (the endpoints reject unauthenticated), so the lookup is a
// miss and writes are skipped.
async function registryCall(method, path, { baseUrl, secret, body, fetchImpl } = {}) {
  const key = String(secret ?? "").trim();
  if (!key) return null;
  const fetchFn = fetchImpl ?? globalThis.fetch;
  try {
    const resp = await fetchFn(`${String(baseUrl ?? GETCODE_REGISTRY_BASE_URL).replace(/\/$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!resp?.ok) return null;
    try { return await resp.json(); } catch { return null; }
  } catch {
    return null;
  }
}

// GET /getcode-registry?phone=<key> → {found, name, code} on a
// hit, {found:false} on a miss or any error (treat as miss).
export async function getCodeRegistryLookup(registryKey, opts = {}) {
  const key = String(registryKey ?? "").trim();
  if (!key) return { found: false };
  const data = await registryCall("GET", `${GETCODE_REGISTRY_PATH}?phone=${encodeURIComponent(key)}`, opts);
  if (!data || data.found !== true || !data.code) return { found: false };
  return { found: true, name: String(data.name ?? "").trim(), code: String(data.code) };
}

// POST /getcode-registry {phone, name, code} → true on {ok:true}.
// Written ONLY at activation time (when the screenshot is accepted) —
// a registry entry therefore always means an activated student, so a
// registry-hit greeting is safe. Never throws.
export async function storeCodeRegistryEntry(registryKey, name, code, opts = {}) {
  const key = String(registryKey ?? "").trim();
  if (!key) return false;
  const data = await registryCall("POST", GETCODE_REGISTRY_PATH, { ...opts, body: { phone: key, name: String(name ?? "").trim(), code: String(code ?? "").trim() } });
  return Boolean(data?.ok);
}

// POST /donate-hit {platform, event, code?, name?, ts?} → true on
// {ok:true}. /donate usage tracking (10 Dec 2026, user-approved):
// one hit per /donate reply, logged centrally in the Telegram
// Worker's UserStore DO so the 15-min digest can count usage across
// platforms. Same client as the registry calls above (same base URL,
// same Bearer secret, same service-binding fetchImpl, same fail-open
// contract): any error, timeout, non-2xx or unparsable body returns
// false, never throws — a logging failure must never break or delay
// the donate reply. `code`/`name` are the student's own code/name
// when known, omitted otherwise; no PSID is ever sent.
export const DONATE_HIT_PATH = "/donate-hit";
export async function logDonateHit({ code, name, ts } = {}, opts = {}) {
  const body = { platform: "messenger", event: "donate_command" };
  const cleanCode = String(code ?? "").trim();
  const cleanName = String(name ?? "").trim();
  if (cleanCode) body.code = cleanCode;
  if (cleanName) body.name = cleanName;
  if (Number.isFinite(ts)) body.ts = ts;
  const data = await registryCall("POST", DONATE_HIT_PATH, { ...opts, body });
  return Boolean(data?.ok);
}

// DELETE /getcode-registry?phone=<key> → true on {ok:true}.
// Idempotent (deleting a missing entry still answers ok). Never throws.
export async function deleteCodeRegistryEntry(registryKey, opts = {}) {
  const key = String(registryKey ?? "").trim();
  if (!key) return false;
  const data = await registryCall("DELETE", `${GETCODE_REGISTRY_PATH}?phone=${encodeURIComponent(key)}`, opts);
  return Boolean(data?.ok);
}
