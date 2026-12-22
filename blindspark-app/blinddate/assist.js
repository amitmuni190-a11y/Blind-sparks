// Free, rule-based helpers. No AI service, no data leaves the server.
const RULES = [
  ['contact details', /(\d[\s\-.()]*){8,}/],
  ['contact details', /\S+@\S+|https?:\/\/|www\.|\.(com|in|me)\b/i],
  ['money request', /\b(upi|gpay|paytm|send money|paise bhej\w*|bitcoin|crypto)\b/i],
  ['abusive or sexual language', /\b(nudes?|sexy pics?|fuck\w*|bitch|slut|chutiya|bhenchod|madarchod|randi)\b/i],
];
const check = body => (RULES.find(([, re]) => re.test(body)) || [null])[0];

const GENERAL = ['What made you smile this week?', 'Chai or coffee, and how do you take it?',
  'What would your perfect Sunday look like?', 'Which song have you had on repeat lately?',
  'Where would you go if you could leave tomorrow?', 'What is something you could talk about for hours?'];
const list = s => String(s || '').toLowerCase().split(/[,/]+/).map(x => x.trim()).filter(Boolean);
function icebreaker(a, b, used) {
  const theirs = list(b.interests);
  const shared = list(a.interests).filter(x => theirs.includes(x))
    .map(x => `You both like ${x}. How did you get into it?`);
  const pool = [...shared, ...GENERAL].filter(q => !used.has(q));
  const q = pool[0] && (shared.includes(pool[0]) ? pool[0] : pool[Math.floor(Math.random() * pool.length)]);
  if (q) used.add(q);
  return q || null;
}
module.exports = { check, icebreaker };
