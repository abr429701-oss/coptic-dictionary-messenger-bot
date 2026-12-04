// src/emoji-reply.js
//
// Emoji-only replies (user order 4 Dec 2026, Messenger only):
// a message consisting ONLY of emoji(s) — one emoji, or the same emoji
// repeated, possibly with whitespace — gets the Coptic word for that
// emoji. An emoji + text is NOT emoji-only and falls through to the
// normal dictionary search, exactly as before.
//
// Option 1 (mapped emoji): the dictionary word card for the mapped
// Coptic word (the caller builds it via messengerWordCardPlan, with the
// meaning part that carries the mapped sense — see resolveEmojiRecord /
// emojiMeaningPartIndex in src/index.js). Option 2 (unmapped emoji):
// mirror the emoji + the guide line EMOJI_FALLBACK_TEXT, verbatim.
//
// THE MAP IS CANONICAL — copied verbatim from
// ~/workspace/emoji-coptic-map.json (45 emoji keys -> 30 distinct
// Coptic words, every entry verified against dictionary.json by the
// coordinator). Do NOT re-derive words here. record_id is deliberately
// NOT copied: dictionary.json has 1,365 duplicated record ids and
// homographs (same Coptic spelling, different senses), so the word is
// identified by its `coptic` spelling + `meaning_must_contain` keyword,
// never by record_id alone.
//
// Normalization (from the canonical file's notes): strip U+FE0F
// (variation selector) and skin-tone modifiers U+1F3FB–U+1F3FF before
// lookup, so ❤️ and ❤ and 👍🏽 all match. If several DIFFERENT emojis
// arrive («❤️🙏»), the FIRST one is used. ZWJ sequences (❤️‍🔥,
// 👨‍👩‍👧) are NOT single emojis -> option-2 fallback.
//
// Pure module: no imports, no I/O — unit-tested in
// test/emoji-reply.test.js.

// The guide line for unmapped emojis (user's exact words): the reply
// is "<emoji> <this line>".
export const EMOJI_FALLBACK_TEXT = "اكتبلي كلمة وأنا أجيبلك معناها ونطقها";

// The map, keyed by the emoji AFTER normalization. Generated from the
// canonical file — see the generation note at the bottom of this file.
export const EMOJI_COPTIC_MAP = {
  "❤": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "🧡": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "💛": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "💚": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "💙": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "💜": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "🖤": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "🤍": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "😍": {
    "coptic": "ⲁⲅⲁⲡⲏ",
    "coptic_full": "ⲁⲅⲁⲡⲏ (ⲧ)",
    "meaning": "محبة، وليمة محبة، حبّ، مودَّة",
    "meaning_must_contain": "محبة",
    "kind": "اسم مؤنث"
  },
  "🙏": {
    "coptic": "ⲡⲣⲟⲥⲉⲩⲭⲏ",
    "coptic_full": "ⲡⲣⲟⲥⲉⲩⲭⲏ (ⲧ)",
    "meaning": "صلاة، طلبة، تضرُّع، توسُّل، طَلَب، دُعاء، التماس، ترجِّي",
    "meaning_must_contain": "صلاة",
    "kind": "اسم مؤنث"
  },
  "🤲": {
    "coptic": "ⲡⲣⲟⲥⲉⲩⲭⲏ",
    "coptic_full": "ⲡⲣⲟⲥⲉⲩⲭⲏ (ⲧ)",
    "meaning": "صلاة، طلبة، تضرُّع، توسُّل، طَلَب، دُعاء، التماس، ترجِّي",
    "meaning_must_contain": "صلاة",
    "kind": "اسم مؤنث"
  },
  "😂": {
    "coptic": "ⲥⲱⲃⲓ",
    "coptic_full": "ⲥⲱⲃⲓ (ⲡ)",
    "meaning": "ضَحِك، تهريج، لَعِب، سُخرية، هُزْء، شماتة",
    "meaning_must_contain": "ضحك",
    "kind": "اسم مذكر"
  },
  "😊": {
    "coptic": "ⲉⲣⲟⲩⲟⲧ",
    "coptic_full": "ⲉⲣⲟⲩⲟⲧ (ⲡ)",
    "meaning": "بَهجة، سرور، فرح، لَذَة، بَهاء، انبساط، نشاط، انتعاش، هِمَّة، حَماس، حَماسة، ازدهار، خصب",
    "meaning_must_contain": "فرح",
    "kind": "اسم مذكر"
  },
  "😭": {
    "coptic": "ⲉⲣⲙⲱⲟⲩⲓ̀",
    "coptic_full": "ⲉⲣⲙⲱⲟⲩⲓ̀ (ⲛ)",
    "meaning": "دموع، عبَرات",
    "meaning_must_contain": "دموع",
    "kind": "اسم جمع"
  },
  "😢": {
    "coptic": "ⲉⲣⲙⲱⲟⲩⲓ̀",
    "coptic_full": "ⲉⲣⲙⲱⲟⲩⲓ̀ (ⲛ)",
    "meaning": "دموع، عبَرات",
    "meaning_must_contain": "دموع",
    "kind": "اسم جمع"
  },
  "👍": {
    "coptic": "ⲛⲁⲛⲉ",
    "coptic_full": "ⲛⲁⲛⲉ",
    "meaning": "جيِّد، حسن، جميل، طيِّب، صالِح",
    "meaning_must_contain": "جيد",
    "kind": "صفة، صيغة ضميرية يأتي بعدها ضمير مفعول"
  },
  "⛪": {
    "coptic": "ⲉⲕⲕ̀ⲗⲏⲥⲓⲁ",
    "coptic_full": "ⲉⲕⲕ̀ⲗⲏⲥⲓⲁ (ⲧ)",
    "meaning": "كنيسة، جماعة مصلِّين، المؤمنون، اجتماع",
    "meaning_must_contain": "كنيسة",
    "kind": "اسم مؤنث"
  },
  "✝": {
    "coptic": "ⲥⲧⲁⲩⲣⲟⲥ",
    "coptic_full": "ⲥⲧⲁⲩⲣⲟⲥ (ⲡ)",
    "meaning": "صَلِيب",
    "meaning_must_contain": "صليب",
    "kind": "اسم مذكر"
  },
  "📖": {
    "coptic": "ⲃⲓⲃⲗⲓⲟⲛ",
    "coptic_full": "ⲃⲓⲃⲗⲓⲟⲛ (ⲡ)",
    "meaning": "كتاب، سِفر، دَرْج، وثيقة",
    "meaning_must_contain": "كتاب",
    "kind": "اسم مذكر"
  },
  "🕊": {
    "coptic": "ϭⲣⲟⲙⲡⲓ",
    "coptic_full": "ϭⲣⲟⲙⲡⲓ (ⲧ)",
    "meaning": "حَمامة (طائر)",
    "meaning_must_contain": "حمامة",
    "kind": "اسم مؤنث"
  },
  "☀": {
    "coptic": "ⲣⲏ",
    "coptic_full": "ⲣⲏ (ⲡ)",
    "meaning": "شَمس، نجم مضيء",
    "meaning_must_contain": "شمس",
    "kind": "اسم مذكر"
  },
  "🌙": {
    "coptic": "ⲓⲟϩ",
    "coptic_full": "ⲓⲟϩ (ⲡ)",
    "meaning": "قَمَر، هلال، بدر تَمَّ، شهر قمري",
    "meaning_must_contain": "قمر",
    "kind": "اسم مذكر"
  },
  "⭐": {
    "coptic": "ⲁⲥⲧⲣⲟⲛ",
    "coptic_full": "ⲁⲥⲧⲣⲟⲛ (ⲡ)",
    "meaning": "نجم، كوكبة، نجوم متألِّقة",
    "meaning_must_contain": "نجم",
    "kind": "اسم مذكر"
  },
  "🌟": {
    "coptic": "ⲁⲥⲧⲣⲟⲛ",
    "coptic_full": "ⲁⲥⲧⲣⲟⲛ (ⲡ)",
    "meaning": "نجم، كوكبة، نجوم متألِّقة",
    "meaning_must_contain": "نجم",
    "kind": "اسم مذكر"
  },
  "💧": {
    "coptic": "ⲙⲱⲟⲩ",
    "coptic_full": "ⲙⲱⲟⲩ (ⲡ)",
    "meaning": "ماء، ارتفاع الماء، رَيّ، عصير، خلاصة الشيء المغلي، بول",
    "meaning_must_contain": "ماء",
    "kind": "اسم مذكر"
  },
  "🔥": {
    "coptic": "ⲭ̀ⲣⲱⲙ",
    "coptic_full": "ⲭ̀ⲣⲱⲙ (ⲡ)",
    "meaning": "نار، سَعِير، حَرارَة، نارِيّ",
    "meaning_must_contain": "نار",
    "kind": "اسم مذكر"
  },
  "🍞": {
    "coptic": "ⲁⲣⲧⲟⲥ",
    "coptic_full": "ⲁⲣⲧⲟⲥ (ⲡ)",
    "meaning": "خُبز، رَغيف، خُبزة",
    "meaning_must_contain": "خبز",
    "kind": "اسم مذكر"
  },
  "🐟": {
    "coptic": "ⲧⲉⲃⲧ",
    "coptic_full": "ⲧⲉⲃⲧ (ⲡ)",
    "meaning": "سَمَك",
    "meaning_must_contain": "سمك",
    "kind": "اسم مذكر"
  },
  "🌸": {
    "coptic": "ⲟⲩⲉⲣⲧ",
    "coptic_full": "ⲟⲩⲉⲣⲧ (ⲡ)",
    "meaning": "وَردة، زَهرة، وَرد",
    "meaning_must_contain": "زهرة",
    "kind": "اسم مذكر"
  },
  "🌺": {
    "coptic": "ⲟⲩⲉⲣⲧ",
    "coptic_full": "ⲟⲩⲉⲣⲧ (ⲡ)",
    "meaning": "وَردة، زَهرة، وَرد",
    "meaning_must_contain": "زهرة",
    "kind": "اسم مذكر"
  },
  "👑": {
    "coptic": "ⲟⲩⲣⲟ",
    "coptic_full": "ⲟⲩⲣⲟ (ⲡ)",
    "meaning": "مَلِك، سلطان",
    "meaning_must_contain": "ملك",
    "kind": "اسم مذكر"
  },
  "🏠": {
    "coptic": "ⲁⲟⲩⲏⲧ",
    "coptic_full": "ⲁⲟⲩⲏⲧ (ⲡ)",
    "meaning": "دَيْر للرهبان، مسكن، إقامة، بيت، منزل، قلاية، مكوث، صفّ، فرقة، حزب، جماعة",
    "meaning_must_contain": "بيت",
    "kind": "اسم مذكر"
  },
  "🌍": {
    "coptic": "ⲕⲟⲥⲙⲟⲥ",
    "coptic_full": "ⲕⲟⲥⲙⲟⲥ (ⲡ)",
    "meaning": "عالَم، دنيا، عالَم مادِّي، الجنس البشري، الكون، زينة، زخرف، تزيين، حِلْية",
    "meaning_must_contain": "عالم",
    "kind": "اسم مذكر"
  },
  "🌎": {
    "coptic": "ⲕⲟⲥⲙⲟⲥ",
    "coptic_full": "ⲕⲟⲥⲙⲟⲥ (ⲡ)",
    "meaning": "عالَم، دنيا، عالَم مادِّي، الجنس البشري، الكون، زينة، زخرف، تزيين، حِلْية",
    "meaning_must_contain": "عالم",
    "kind": "اسم مذكر"
  },
  "🌏": {
    "coptic": "ⲕⲟⲥⲙⲟⲥ",
    "coptic_full": "ⲕⲟⲥⲙⲟⲥ (ⲡ)",
    "meaning": "عالَم، دنيا، عالَم مادِّي، الجنس البشري، الكون، زينة، زخرف، تزيين، حِلْية",
    "meaning_must_contain": "عالم",
    "kind": "اسم مذكر"
  },
  "🍷": {
    "coptic": "ⲏⲣⲡ",
    "coptic_full": "ⲏⲣⲡ (ⲡ)",
    "meaning": "خَمْر، نبيذ، شراب، مشروب",
    "meaning_must_contain": "خمر",
    "kind": "اسم مذكر"
  },
  "💡": {
    "coptic": "ⲫⲱⲥ",
    "coptic_full": "ⲫⲱⲥ",
    "meaning": "نور، ضوء، ضياء، مصباح، مِشعَل، كشَّاف، فانوس، منارة",
    "meaning_must_contain": "نور",
    "kind": "اسم مذكر"
  },
  "🐑": {
    "coptic": "ⲁⲙⲛⲟⲥ",
    "coptic_full": "ⲁⲙⲛⲟⲥ (ⲡ)",
    "meaning": "حَمَل، خروف صغير",
    "meaning_must_contain": "حمل",
    "kind": "اسم مذكر"
  },
  "😴": {
    "coptic": "ⲕⲁⲧⲁⲛⲩⲝⲓⲥ",
    "coptic_full": "ⲕⲁⲧⲁⲛⲩⲝⲓⲥ (ⲧ)",
    "meaning": "تَخشُّع، وَرَع، ذهول، سُبات، نوم، هجوع، غيبوبة، خَبَل",
    "meaning_must_contain": "نوم",
    "kind": "اسم مؤنث"
  },
  "🎵": {
    "coptic": "ϩⲱⲇⲏ",
    "coptic_full": "ϩⲱⲇⲏ (ⲧ)",
    "meaning": "تسبحة، ترتيلة، ترنيمة، أغنية، لَحْن، قصيدة",
    "meaning_must_contain": "ترنيمة",
    "kind": "اسم مذكر"
  },
  "🎶": {
    "coptic": "ϩⲱⲇⲏ",
    "coptic_full": "ϩⲱⲇⲏ (ⲧ)",
    "meaning": "تسبحة، ترتيلة، ترنيمة، أغنية، لَحْن، قصيدة",
    "meaning_must_contain": "ترنيمة",
    "kind": "اسم مذكر"
  },
  "🕯": {
    "coptic": "ⲗⲁⲙⲡⲁⲥ",
    "coptic_full": "ⲗⲁⲙⲡⲁⲥ (ⲡ)",
    "meaning": "مصباح، لَمبة، فانوس",
    "meaning_must_contain": "مصباح",
    "kind": "اسم مذكر"
  },
  "😇": {
    "coptic": "ⲁⲅⲅⲉⲗⲟⲥ",
    "coptic_full": "ⲁⲅⲅⲉⲗⲟⲥ (ⲡ)",
    "meaning": "مَلاك، رَسول",
    "meaning_must_contain": "ملاك",
    "kind": "اسم مذكر"
  },
  "🌊": {
    "coptic": "ⲓⲟⲙ",
    "coptic_full": "ⲓⲟⲙ (ⲡ)",
    "meaning": "بَحْر، يَمّ",
    "meaning_must_contain": "بحر",
    "kind": "اسم مذكر"
  },
  "🍯": {
    "coptic": "ⲙⲉⲗⲓ",
    "coptic_full": "ⲙⲉⲗⲓ",
    "meaning": "عسل، شَهْد",
    "meaning_must_contain": "عسل",
    "kind": "اسم مذكر"
  }
};

// Map source: ~/workspace/emoji-coptic-map.json, version 1 (45 emoji keys -> 30 distinct Coptic words). Regenerate from that file if it changes; never hand-edit a word below.

// ---------------------------------------------------------------------------
// Emoji-only parsing
// ---------------------------------------------------------------------------

const SKIN_TONE_RE = /[\u{1F3FB}-\u{1F3FF}]/gu;
const VARIATION_SELECTOR_RE = /\uFE0F/gu;
const ZWJ = "\u200D";

// Extended_Pictographic covers every mapped key's first code point
// (hearts, faces, sun, cross, church, dove, star, fire, bread, fish,
// flower, crown, house, globe, wine, lamp, angel, sea, honey, music,
// moon, water, book, prayer, sleep, smile, tears, thumbs-up).
function isEmojiCodePoint(codePoint) {
  return /\p{Extended_Pictographic}/u.test(codePoint);
}

// Split a string into emoji clusters: one cluster per emoji, with a ZWJ
// sequence (❤️‍🔥, 👨‍👩‍👧) kept as a single cluster. Returns null when
// any code point is not part of an emoji (letters, digits, punctuation
// — an emoji + text is NOT emoji-only).
function emojiClusters(value) {
  const cps = Array.from(value);
  if (!cps.length) return null;
  const clusters = [];
  let i = 0;
  while (i < cps.length) {
    if (!isEmojiCodePoint(cps[i])) return null;
    let cluster = cps[i];
    i += 1;
    // A ZWJ joins the next emoji onto this cluster (and chains).
    while (cps[i] === ZWJ && i + 1 < cps.length) {
      if (!isEmojiCodePoint(cps[i + 1])) return null;
      cluster += ZWJ + cps[i + 1];
      i += 2;
    }
    clusters.push(cluster);
  }
  return clusters;
}

// Parse a message as an emoji-only turn. Returns null when the message
// is not emoji-only (plain text, emoji + text, empty). Otherwise:
//   { emoji, mirror, entry }
//   emoji  — the normalized emoji to look up (the first one when several
//            different emojis arrive; the single repeated one otherwise)
//   mirror — the emoji to mirror in the option-2 fallback (same as emoji)
//   entry  — the mapped word from EMOJI_COPTIC_MAP, or null (unmapped:
//            ZWJ sequences, and emojis with no dictionary word)
export function parseEmojiOnly(text) {
  const raw = String(text ?? "");
  // Whitespace may sit anywhere between repeated emojis («😂 😂»).
  const stripped = raw
    .replace(/\s+/gu, "")
    .replace(VARIATION_SELECTOR_RE, "")
    .replace(SKIN_TONE_RE, "");
  if (!stripped) return null;
  const clusters = emojiClusters(stripped);
  if (!clusters || !clusters.length) return null;
  const emoji = clusters[0];
  return { emoji, mirror: emoji, entry: EMOJI_COPTIC_MAP[emoji] ?? null };
}
