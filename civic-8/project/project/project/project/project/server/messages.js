// Server-side spoken/display replies, per language. Adding a language = adding a block here.

const DATE_OPTS = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true };
const LOCALES = { en: 'en-IN', ta: 'ta-IN' };

export function friendlyDate(iso, lang = 'en') {
  return new Date(iso).toLocaleString(LOCALES[lang] || 'en-IN', DATE_OPTS);
}

// "CL-1003" -> "C L 1 0 0 3" (English) / "சி எல் 1 0 0 3" (Tamil), so TTS reads it digit by digit.
export function spokenId(id, lang = 'en') {
  const digits = id.replace(/^CL-?/i, '').split('').join(' ');
  return `${lang === 'ta' ? 'சி எல்' : 'C L'} ${digits}`;
}

const LEVELS = {
  en: { 1: 'Junction Engineer', 2: 'Assistant Engineer', 3: 'Executive Engineer', 4: 'Zonal Officer' },
  ta: { 1: 'சந்திப்பு பொறியாளர்', 2: 'உதவி பொறியாளர்', 3: 'செயல் பொறியாளர்', 4: 'மண்டல அதிகாரி' },
};
// Tamil grammar: "with the X" needs the dative form.
const LEVELS_TA_WITH = { 1: 'சந்திப்பு பொறியாளரிடம்', 2: 'உதவி பொறியாளரிடம்', 3: 'செயல் பொறியாளரிடம்', 4: 'மண்டல அதிகாரியிடம்' };

const CATEGORIES = {
  en: { POTHOLE: 'pothole', GARBAGE: 'garbage', STREETLIGHT: 'streetlight' },
  ta: { POTHOLE: 'குழி', GARBAGE: 'குப்பை', STREETLIGHT: 'தெரு விளக்கு' },
};

const TEXT = {
  en: {
    askId: 'Please tell me your complaint ID, for example C L 1001.',
    askIdDisplay: 'Please tell me your complaint ID, for example CL-1001.',
    notFound: (id) => `I could not find complaint ${id}. Please check the ID and try again.`,
    unknown: 'I can help you report a pothole, garbage or streetlight problem, or check a complaint status. Please try again.',
    resolved: (id, cat, loc) => `Complaint ${id}, a ${cat} on ${loc}, has been resolved. Thank you for your patience.`,
    open: (id, cat, loc, level, n, date) => `Complaint ${id}, a ${cat} on ${loc}, is currently with the ${level}, level ${n} of 4. The deadline is ${date}.`,
  },
  ta: {
    askId: 'உங்கள் புகார் எண்ணைச் சொல்லுங்கள், எடுத்துக்காட்டாக சி எல் 1 0 0 1.',
    askIdDisplay: 'உங்கள் புகார் எண்ணைச் சொல்லுங்கள், எ.கா. CL-1001.',
    notFound: (id) => `புகார் ${id} கிடைக்கவில்லை. எண்ணைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.`,
    unknown: 'குழி, குப்பை அல்லது தெரு விளக்கு புகாரைப் பதிவு செய்ய அல்லது புகாரின் நிலையைப் பார்க்க உதவுகிறேன். மீண்டும் முயற்சிக்கவும்.',
    resolved: (id, cat, loc) => `புகார் ${id}, ${loc} இடத்தில் ${cat}, தீர்க்கப்பட்டுவிட்டது. பொறுமைக்கு நன்றி.`,
    open: (id, cat, loc, level, n, date) => `புகார் ${id}, ${loc} இடத்தில் ${cat}, தற்போது ${level} உள்ளது. நிலை ${n} / 4. காலக்கெடு ${date}.`,
  },
};

const pick = (lang) => (TEXT[lang] ? lang : 'en');

export function askIdReply(lang) {
  const l = pick(lang);
  return { spokenReply: TEXT[l].askId, displayReply: TEXT[l].askIdDisplay };
}

export function notFoundReply(id, lang) {
  const l = pick(lang);
  return {
    spokenReply: TEXT[l].notFound(id.split('').join(' ')),
    displayReply: TEXT[l].notFound(id),
  };
}

export function unknownReply(lang) {
  const l = pick(lang);
  return { spokenReply: TEXT[l].unknown, displayReply: TEXT[l].unknown };
}

function statusText(c, lang, spoken) {
  const l = pick(lang);
  const id = spoken ? spokenId(c.id, l) : c.id;
  const cat = (CATEGORIES[l] || CATEGORIES.en)[c.category] || c.category.toLowerCase();
  if (c.status === 'RESOLVED') return TEXT[l].resolved(id, cat, c.location_text);
  const level = l === 'ta' ? LEVELS_TA_WITH[c.current_level] : LEVELS.en[c.current_level];
  return TEXT[l].open(id, cat, c.location_text, level || `level ${c.current_level}`, c.current_level, friendlyDate(c.level_deadline, l));
}

export function statusReply(c, lang) {
  return { spokenReply: statusText(c, lang, true), displayReply: statusText(c, lang, false) };
}

// Clarifying question when the category is missing or the confidence is low.
export function clarifyCategoryReply(lang) {
  const l = pick(lang);
  const en = 'Is it a pothole, garbage or a streetlight problem?';
  const ta = 'அது குழி, குப்பை அல்லது தெரு விளக்கு பிரச்சனையா?';
  return { spokenReply: l === 'ta' ? ta : en, displayReply: l === 'ta' ? ta : en };
}
