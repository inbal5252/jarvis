// The commands Jarvis answers by himself (no model), said in Hebrew: a whole sentence that is exactly one of these becomes the English command.
// Anything else in Hebrew goes to the model as it is. Kept to screens, listening and typing: nothing here sends, buys or deletes.
const SCREEN = { 'הבית': 'home', 'בית': 'home', 'התוכן': 'content', 'תוכן': 'content', 'החיים': 'life', 'הבריאות': 'life', 'בריאות': 'life', 'הכסף': 'money', 'כסף': 'money', 'המטרות': 'goals', 'מטרות': 'goals' };
const SAID = [
  [/^(?:תקשיב|הקשב)(?: לי)? (?:בזמן|כש|תוך כדי) ?(?:שאני מדבר|אני מדבר|דיבור)$/, 'listen while I talk'], [/^(?:תפסיק|הפסק|די) להקשיב$/, 'stop listening'],
  [/^(?:תתחיל|התחל) (?:לתמלל|תמלול|להקליד)$/, 'start transcribing'], [/^(?:תפסיק|הפסק) (?:לתמלל|תמלול|להקליד)$/, 'stop transcribing'],
  [/^(?:תפתח|פתח|תראה|הראה)(?: לי)? (?:את )?לוח הבקרה$/, 'open dashboard'], [/^(?:תסגור|סגור) (?:את )?לוח הבקרה$/, 'close dashboard'],
  [/^(?:איך|כמה) ישנתי(?: הלילה| אתמול בלילה)?$/, 'how did I sleep'], [/^כמה צעדים (?:עשיתי|הלכתי)(?: היום)?$/, 'how many steps did I do today'],
  [/^(?:איך|מה קורה עם|מה מצב) (?:הערוץ|ערוץ היוטיוב) שלי$/, 'how is my channel doing'], [/^כמה (?:כסף )?הוצאתי(?: החודש)?(?: בפייפאל)?$/, 'how much did I spend with PayPal this month'],
  [/^(?:תן לי |מה )?(?:תדריך|סיכום) (?:ה)?בוקר$/, 'morning briefing'],
];
export function fromHebrew(said) {
  const s = String(said ?? ''); if (!/[\u0590-\u05FF]/.test(s)) return said;
  const t = s.replace(/[\u0591-\u05C7]/g, '').replace(/[.!?,"׳״]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:היי |הי )?(?:ג'?רוויס|ג׳רוויס|גרוויס|ג'ארוויס) /, '').replace(/^בבקשה | בבקשה$/g, '');
  const m = /^(?:תפתח|פתח|תראה|הראה)(?: לי)? (?:את )?(?:מסך|עמוד|דף) (\S+)$/.exec(t); if (m && SCREEN[m[1]]) return `show my ${SCREEN[m[1]]} screen`;
  return SAID.find(([re]) => re.test(t))?.[1] ?? said;
}
