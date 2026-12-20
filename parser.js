// Regelbasierter deutscher Sprachbefehl-Parser.

let nextId = 1;

export function makeId() {
  return `b${nextId++}`;
}

export function normalizeText(text) {
  return String(text)
    .toLocaleLowerCase('de-DE')
    .replace(/[.!?]/g, ' ')
    .replace(/\b(recht)\b/g, 'rechts')
    .replace(/\blinks ab\b/g, 'links')
    .replace(/\bcentimeter\b/g, 'zentimeter')
    .replace(/\s+/g, ' ')
    .trim();
}

const units = {
  cm: 1, centimeter: 1, zentimeter: 1,
  m: 100, meter: 100, meter: 100,
  mm: 0.1, millimeter: 0.1
};

const ones = { null:0, ein:1, eins:1, eine:1, zwei:2, drei:3, vier:4, fünf:5, funf:5, sechs:6, sieben:7, acht:8, neun:9, zehn:10, elf:11, zwölf:12, zwoelf:12, dreizehn:13, vierzehn:14, fünfzehn:15, funfzehn:15, sechzehn:16, siebzehn:17, achtzehn:18, neunzehn:19 };

function germanNumberWords(text) {
  const clean = text.replace(/-/g, ' ').trim();
  if (!clean) return null;
  const tokens = clean.split(/\s+/);
  if (!tokens.every(t => t in ones || ['zwanzig','dreißig','dreissig','vierzig','fünfzig','funfzig','sechzig','siebzig','achtzig','neunzig','hundert','tausend'].includes(t))) return null;
  let total = 0, current = 0;
  for (const token of tokens) {
    if (token === 'tausend') { if (current === 0) current = 1; total += current * 1000; current = 0; }
    else if (token === 'hundert') { current = (current || 1) * 100; }
    else if (token in ones) current += ones[token];
    else {
      const tens = {zwanzig:20,dreißig:30,dreissig:30,vierzig:40,fünfzig:50,funfzig:50,sechzig:60,siebzig:70,achtzig:80,neunzig:90};
      current += tens[token] || 0;
    }
  }
  return total + current;
}

// Handles compounds such as zweiunddreißig and hundertzweiunddreißig.
function numberWordValue(text) {
  text = text.replace(/-/g,' ').trim();
  if (germanNumberWords(text) !== null) return germanNumberWords(text);
  const compound = text.match(/^(eins|ein|zwei|drei|vier|fünf|funf|sechs|sieben|acht|neun)und(zwanzig|dreißig|dreissig|vierzig|fünfzig|funfzig|sechzig|siebzig|achtzig|neunzig)$/);
  if (compound) {
    const tens = {zwanzig:20,dreißig:30,dreissig:30,vierzig:40,fünfzig:50,funfzig:50,sechzig:60,siebzig:70,achtzig:80,neunzig:90};
    return (ones[compound[1]] || 0) + tens[compound[2]];
  }
  let total = 0;
  const thousand = text.match(/^(.*?tausend)?(.*)$/);
  if (text.includes('tausend')) {
    const [left, right] = text.split(/\btausend\b/, 2);
    total += (left.trim() ? (numberWordValue(left.trim()) ?? 1) : 1) * 1000;
    text = right || '';
  }
  const hundredIndex = text.indexOf('hundert');
  if (hundredIndex >= 0) {
    const left = text.slice(0,hundredIndex).trim();
    total += (left ? (numberWordValue(left) ?? 1) : 1) * 100;
    text = text.slice(hundredIndex + 7);
  }
  text = text.replace(/und/g,' ');
  const tensMap = {'zwanzig':20,'dreißig':30,'dreissig':30,'vierzig':40,'fünfzig':50,'funfzig':50,'sechzig':60,'siebzig':70,'achtzig':80,'neunzig':90};
  if (tensMap[text]) return total + tensMap[text];
  for (const [word, value] of Object.entries(tensMap)) {
    if (text.endsWith(word)) return total + value + (ones[text.slice(0,-word.length).trim()] || 0);
  }
  if (ones[text] !== undefined) return total + ones[text];
  return germanNumberWords(text);
}

function parseGermanNumber(tokenText) {
  const direct = tokenText.match(/^\d+(?:[,.]\d+)?/);
  if (direct) return Number(direct[0].replace(',','.'));
  const words = tokenText.trim().split(/\s+/);
  let i = 0, value = null;
  for (; i < words.length; i++) {
    if (/(hundert|tausend|[üu]nd|zwanzig|dreißig|dreissig|vierzig|fünfzig|funfzig|sechzig|siebzig|achtzig|neunzig|ein|eins|zwei|drei|vier|fünf|funf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwoelf|dreizehn|vierzehn|fünfzehn|funfzehn|sechzehn|siebzehn|achtzehn|neunzehn)/.test(words[i])) continue;
    break;
  }
  if (i === 0) return null;
  const candidate = words.slice(0,i).join(' ');
  if (candidate.includes('hundert') || candidate.includes('tausend') || candidate.includes('und')) return numberWordValue(candidate);
  if (/\s/.test(candidate)) {
    const parts = candidate.split(/\s+/);
    let sum = 0;
    for (const p of parts) sum += numberWordValue(p) ?? 0;
    return sum;
  }
  return numberWordValue(candidate);
}

function extractLength(text) {
  const numberMatch = text.match(/(\d+(?:[,.]\d+)?)/);
  if (numberMatch) {
    const value = Number(numberMatch[1].replace(',','.'));
    const rest = text.slice(numberMatch.index + numberMatch[0].length).trim();
    const unit = rest.match(/^([a-zäöü]+)\b/i)?.[1]?.toLowerCase();
    let cm = value * (units[unit] ?? 1);
    if (unit === 'm' || unit === 'meter') {
      const tail = rest.slice(unit.length).trim().match(/^(\d+(?:[,.]\d+)?)/);
      if (tail) cm += Number(tail[1].replace(',','.'));
    }
    return cm;
  }
  const words = text.match(/^[a-zäöü]+(?:[\s-]+[a-zäöü]+)*?/i)?.[0] || '';
  let unit = null;
  for (const u of Object.keys(units)) if (new RegExp('(^|\\s)' + u + '(\\s|$)','i').test(text)) { unit = u; break; }
  const beforeUnit = unit ? text.slice(0, text.toLowerCase().indexOf(unit)).trim() : text;
  const wordValue = parseGermanNumber(beforeUnit);
  if (wordValue == null) return null;
  if (unit && (unit === 'm' || unit === 'meter')) {
    const tail = text.slice(text.toLowerCase().indexOf(unit) + unit.length).trim();
    const tailValue = parseGermanNumber(tail);
    if (tailValue != null) return wordValue * 100 + tailValue;
  }
  return wordValue * (units[unit] ?? 1);
}

export function splitCommands(input) {
  let s = String(input).trim().replace(/^rechteck\s+/i,'');
  if (!s) return [];
  s = s.replace(/\s+(rechts|links)\b/gi,(match,direction,offset)=>{
    const prefix=s.slice(0,offset);
    return /\bgrad\s*$/i.test(prefix) ? match : `|${direction}`;
  });
  s = s.replace(/\s+(schließen|abschließen)\b/gi,'|$1');
  s = s.replace(/\|/g,'|');
  const parts = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const rest = s.slice(i);
    if (s[i] === '|') { parts.push(s.slice(start,i).trim()); start=i+1; continue; }
    if (s[i] === '\n' || s[i] === ';') { parts.push(s.slice(start,i).trim()); start=i+1; continue; }
    if (s[i] === ',' && !(i>0 && /\d/.test(s[i-1]) && i+1<s.length && /\d/.test(s[i+1]))) { parts.push(s.slice(start,i).trim()); start=i+1; continue; }
    const sep = rest.match(/^(und dann|danach|dann)\b/i);
    if (sep) { parts.push(s.slice(start,i).trim()); i += sep[0].length-1; start=i+1; }
  }
  parts.push(s.slice(start).trim());
  return parts.filter(Boolean);
}

function command(text) {
  const original = text.trim();
  const t = normalizeText(original);
  const base = {id:makeId(), typ:'unklar', winkel:0, laenge_cm:null, text_original:original, status:'ok'};
  if (/^(zurück|ruckgängig|rückgängig|lösche letzte)$/.test(t)) return {...base, typ:'zurück'};
  if (/^(neu|alles löschen)$/.test(t)) return {...base, typ:'neu'};
  if (/^(schließen|abschließen)$/.test(t) || t === 'schliessen') return {...base, typ:'schließen'};

  let m = t.match(/^drehe (rechts|links)\s+(.+)$/);
  if (m) {
    const angle = extractLength(m[2]);
    if (angle == null) return {...base,status:'unklar',typ:'drehen'};
    return {...base, typ:'drehen', winkel:(m[1] === 'rechts' ? 1 : -1)*angle};
  }
  m = t.match(/^(?:winkel\s+)?(\d+(?:[,.]\d+)?)\s+grad\s+(rechts|links)\s+(.+)$/);
  if (m) {
    const length = extractLength(m[3]);
    const angle = Number(m[1].replace(',','.'));
    if (length == null) return {...base,status:'unklar',typ:'unbekannt'};
    return {...base, typ:m[2], winkel:m[2] === 'rechts' ? angle : -angle, laenge_cm:length};
  }
  m = t.match(/^(rechts|links)\s+(.+)$/);
  if (m) {
    const length = extractLength(m[2]);
    if (length == null) return {...base,status:'unklar',typ:m[1]};
    return {...base, typ:m[1], winkel:m[1] === 'rechts' ? 90 : -90, laenge_cm:length};
  }
  m = t.match(/^(linie|gerade|weiter|vor)\s+(.+)$/);
  if (m) {
    const length = extractLength(m[2]);
    if (length == null) return {...base,status:'unklar',typ:'geradeaus'};
    return {...base, typ:'geradeaus', winkel:0, laenge_cm:length};
  }
  m = t.match(/^(.+)\s+(zentimeter|cm|meter|m|millimeter|mm)$/);
  if (m) {
    const length = extractLength(t);
    if (length != null) return {...base,typ:'geradeaus',laenge_cm:length};
  }
  const length = extractLength(t);
  if (length != null) return {...base,typ:'geradeaus',laenge_cm:length};
  return {...base,status:'unklar',typ:'unbekannt'};
}

export function parseText(input) {
  const parts = splitCommands(input);
  return parts.map(command);
}

export function parseCommand(input) {
  return command(String(input));
}
