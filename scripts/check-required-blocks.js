#!/usr/bin/env node
// Проверка обязательных блоков страниц ЖК и мест.
// Данные index.html разбираются как литералы, без выполнения кода страницы.
const fs = require('fs');
const path = require('path');

const VOICES = ['viktor', 'maria', 'diana'];
const BIONIK = 'bionik';
// Бионик не говорит от первого лица о личном опыте места (коммуникационная стратегия Биологики v0.2, «Правила публичного участия Бионика»)
const BIONIK_FIRST_PERSON = /(?<![а-яёa-z])я\s+(съездил[аи]?|был[аи]?|видел[аи]?\s+своими\s+глазами|увидел[аи]?\s+своими\s+глазами)(?![а-яё])/iu;
const AFTER_TRIP = 'Наш взгляд появится после поездки';

function fail(message) {
  return { code: 2, lines: ['ОШИБКА ПРОВЕРКИ · ' + message], findings: [] };
}

function readJson(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (e) { throw new Error('нет файла ' + path.basename(file)); }
  try { return JSON.parse(text); }
  catch (e) { throw new Error('битый JSON ' + path.basename(file)); }
}

function extractLiteral(src, name) {
  const token = 'const ' + name;
  const at = src.indexOf(token);
  if (at < 0) throw new Error('в index.html нет ' + name);
  let i = at + token.length;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '=') throw new Error('не разобран ' + name);
  i++;
  while (i < src.length && /\s/.test(src[i])) i++;
  const parsed = parseValue(src, i);
  return parsed.value;
}

function parseValue(src, i) {
  i = skip(src, i);
  const c = src[i];
  if (c === '{' ) return parseObject(src, i);
  if (c === '[' ) return parseArray(src, i);
  if (c === "'" || c === '"' || c === '`') return parseString(src, i);
  if (c === '-' || (c >= '0' && c <= '9')) return parseNumber(src, i);
  const word = readWord(src, i);
  if (word.text === 'true') return { value: true, i: word.i };
  if (word.text === 'false') return { value: false, i: word.i };
  if (word.text === 'null') return { value: null, i: word.i };
  // Ссылка на другую константу страницы (например, canon:CANON_ML): разбираем её литерал.
  if (/^[A-Za-z_$][\w$]*$/.test(word.text) && src.indexOf('const ' + word.text) >= 0) {
    return { value: extractLiteral(src, word.text), i: word.i };
  }
  throw new Error('не разобран фрагмент у позиции ' + i);
}

function skip(src, i) {
  while (i < src.length) {
    if (/\s/.test(src[i])) { i++; continue; }
    if (src[i] === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (src[i] === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

function readWord(src, i) {
  let j = i;
  while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
  return { text: src.slice(i, j), i: j };
}

function parseString(src, i) {
  const q = src[i];
  if (q === '`') throw new Error('шаблонные строки в данных не разбираем');
  i++;
  let s = '';
  while (i < src.length && src[i] !== q) {
    if (src[i] === '\\') {
      const n = src[i + 1];
      if (n === 'n') s += '\n';
      else if (n === 't') s += '\t';
      else s += n || '';
      i += 2;
      continue;
    }
    s += src[i];
    i++;
  }
  if (src[i] !== q) throw new Error('не закрыта строка');
  return { value: s, i: i + 1 };
}

function parseNumber(src, i) {
  let j = i;
  if (src[j] === '-') j++;
  while (j < src.length && /[0-9.]/.test(src[j])) j++;
  const n = Number(src.slice(i, j));
  if (!Number.isFinite(n)) throw new Error('не разобрано число');
  return { value: n, i: j };
}

function parseArray(src, i) {
  i++;
  const arr = [];
  while (true) {
    i = skip(src, i);
    if (src[i] === ']') return { value: arr, i: i + 1 };
    const item = parseValue(src, i);
    arr.push(item.value);
    i = skip(src, item.i);
    if (src[i] === ',') { i++; continue; }
    if (src[i] === ']') return { value: arr, i: i + 1 };
    throw new Error('не разобран массив');
  }
}

function parseObject(src, i) {
  i++;
  const obj = {};
  while (true) {
    i = skip(src, i);
    if (src[i] === '}') return { value: obj, i: i + 1 };
    let key;
    if (src[i] === "'" || src[i] === '"') {
      const parsed = parseString(src, i);
      key = parsed.value;
      i = parsed.i;
    } else {
      const word = readWord(src, i);
      if (!word.text) throw new Error('нет ключа объекта');
      key = word.text;
      i = word.i;
    }
    i = skip(src, i);
    if (src[i] !== ':') throw new Error('нет двоеточия у ' + key);
    const item = parseValue(src, i + 1);
    obj[key] = item.value;
    i = skip(src, item.i);
    if (src[i] === ',') { i++; continue; }
    if (src[i] === '}') return { value: obj, i: i + 1 };
    throw new Error('не разобран объект у ' + key);
  }
}

function text(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function rowsOk(list, need) {
  if (!Array.isArray(list) || list.length < 1) return false;
  return list.every(row => Array.isArray(row) && need.every(i => text(row[i])));
}

function objectKeys(src, name) {
  const token = 'const ' + name + '={';
  const start = src.indexOf(token);
  if (start < 0) throw new Error('в index.html нет ' + name);
  let i = start + token.length;
  let depth = 1;
  const keys = [];
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      const from = i + 1;
      i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') i++;
        i++;
      }
      const key = src.slice(from, i);
      i++;
      if (depth === 1) {
        let j = i;
        while (j < src.length && /\s/.test(src[j])) j++;
        if (src[j] === ':') keys.push(key);
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    i++;
  }
  if (!keys.length) throw new Error('в ' + name + ' нет записей');
  return keys;
}

function loadSite(indexPath) {
  const src = fs.readFileSync(indexPath, 'utf8');
  const root = path.dirname(path.resolve(indexPath));
  let css = '';
  try { css = fs.readFileSync(path.join(root, 'site.css'), 'utf8'); } catch (e) { css = ''; }
  let images = {};
  if (src.includes('const IMG=')) images = extractLiteral(src, 'IMG');
  return {
    src,
    root,
    css,
    images,
    places: extractLiteral(src, 'PLACES'),
    objects: extractLiteral(src, 'OBJECTS'),
    mats: Object.fromEntries(objectKeys(src, 'MATS').map(id => [id, true])),
    team: extractLiteral(src, 'TEAM')
  };
}

function imageInfo(site, key) {
  if (!text(key)) return { ok: false, stub: false, why: 'пусто' };
  const mapped = site.images[key];
  if (typeof mapped === 'string' && mapped.startsWith('/')) {
    const file = path.join(site.root, mapped.replace(/^\/+/, ''));
    if (!fs.existsSync(file)) return { ok: false, stub: false, why: 'нет файла ' + mapped };
    return { ok: true, stub: false, why: '' };
  }
  if (typeof mapped === 'string' && mapped.startsWith('data:')) return { ok: true, stub: false, why: '' };
  const needle = '.im-' + key;
  if (site.css.includes(needle) || site.src.includes(needle + '{') || site.src.includes(needle + ',')) {
    return { ok: true, stub: false, why: '' };
  }
  return { ok: false, stub: false, why: 'нет кадра ' + key };
}

function checkObject(id, o, site, ph, blocks) {
  const route = '/obekty/' + id;
  const out = [];
  const add = (blockId, field, reason) => {
    const block = blocks[blockId];
    out.push({
      route,
      block: blockId,
      title: block.title,
      field,
      reason,
      severity: block.severity
    });
  };
  const place = site.places[o.place];
  if (!text(o.name) || ph(o.name)) add('Z1', 'o.name', 'пусто или заглушка');
  if (!text(o.type) || ph(o.type)) add('Z1', 'o.type', 'пусто или заглушка');
  if (!text(o.place) || !place) add('Z1', 'o.place', 'место не найдено');
  if (!text(o.meaning) || ph(o.meaning)) add('Z1', 'o.meaning', 'пусто или заглушка');
  if (!text(o.stage) || ph(o.stage)) add('Z1', 'o.stage', 'пусто или заглушка');
  if (!text(o.date) || ph(o.date)) add('Z1', 'o.date', 'пусто или заглушка');
  const hero = imageInfo(site, o.img);
  if (text(o.vis) && ph(o.vis)) add('Z1', 'o.vis', 'визуал — заглушка');
  else if (!hero.ok) add('Z1', 'o.img', hero.why);
  const points = Array.isArray(o.points) ? o.points : null;
  if (points) {
    if (points.length !== 3 || points.some(x => !text(x) || ph(x))) add('Z2', 'o.points', 'нужны три непустые строки');
  } else if (!text(o.meaning) || !text(o.scen) || !text(o.warn) || ph(o.scen) || ph(o.warn)) {
    add('Z2', 'o.meaning', 'нет трёх строк коротко');
  }
  const three = Array.isArray(o.three) ? o.three : [];
  const isBionik = row => Array.isArray(row) && row[0] === BIONIK;
  const bionikRows = three.filter(isBionik);
  const humans = three.filter(row => !isBionik(row));
  const humanIds = humans.map(row => row && row[0]);
  const rowOk = row => Array.isArray(row) && text(row[1]) && text(row[2]) && !ph(row[1]) && !ph(row[2]);
  const humansOk = humans.length === 3 && VOICES.every(voice => humanIds.filter(x => x === voice).length === 1) && humans.every(rowOk);
  if (!humansOk) add('Z3', 'o.three', three.length ? 'нет кого-то из Виктора, Марии и Дианы, повтор или лишний голос человека' : 'нет «Нашего взгляда»');
  if (bionikRows.length > 1) add('Z3', 'o.three', 'голосов Бионика больше одного');
  if (bionikRows.length === 1) {
    const b = bionikRows[0];
    if (!rowOk(b)) add('Z3', 'o.three[bionik]', 'у Бионика пусто имя или текст');
    else if (BIONIK_FIRST_PERSON.test(b[2])) add('Z3', 'o.three[bionik]', 'Бионик не говорит «я съездил» / «я увидел своими глазами»: личного опыта места у него нет');
    if (three[three.length - 1] !== b) add('Z3', 'o.three[bionik]', 'голос Бионика должен идти после трёх голосов команды');
    if (!(site.team || []).some(row => row && row[0] === BIONIK)) add('Z3', 'TEAM', 'в TEAM нет Бионика: страница не отрисует его голос с пометкой AI');
  } else {
    add('Z3Б', 'o.three', 'нет голоса Бионика: он обязателен на каждой странице ЖК (решение Вити 12.12.2026 19:27)');
  }
  if (!text(o.env) || ph(o.env)) add('Z4', 'o.env', 'пусто или заглушка');
  if (!place || !text(place.img) || !text(place.name) || !text(place.state) || !text(place.line)) {
    add('Z5', 'o.place', 'у места нет карточки для ленты');
  }
  if (!rowsOk(o.facts, [0, 1])) add('Z6', 'o.facts', 'нет характеристик');
  if (!Array.isArray(o.docs) || !o.docs.length || o.docs.some(row => !Array.isArray(row) || !text(row[0]) || ph(row[0]))) {
    add('Z7', 'o.docs', 'нет документов');
  }
  const routeRows = place && place.route;
  const coords = place && place.ll;
  if (!rowsOk(routeRows, [0, 1, 2]) || !Array.isArray(coords) || coords.length < 2 || coords.some(n => typeof n !== 'number')) {
    add('Z8', 'p.route', 'нет маршрута или координат');
  }
  const who = Array.isArray(o.who) ? o.who : null;
  if (who) {
    if (who.length < 2 || !text(who[0]) || !text(who[1]) || ph(who[0]) || ph(who[1])) add('Z9', 'o.who', 'нет обеих строк «кому подходит»');
  } else if (!Array.isArray(o.scenT) || !o.scenT.length || o.scenT.some(x => !text(x)) || !text(o.scen) || ph(o.scen)) {
    add('Z9', 'o.scen', 'нет сценария');
  }
  if (o.shots === false) add('Z10', 'o.shots', 'блок спрятан флагом shots:false');
  else if (!Array.isArray(o.gal) || !o.gal.length) add('Z10', 'o.gal', 'нет кадров');
  else {
    const bad = o.gal.map(key => imageInfo(site, key)).find(info => !info.ok);
    if (bad) add('Z10', 'o.gal', bad.why);
    else if (text(o.vis) && ph(o.vis) && o.gal.every(key => key === o.img)) add('Z10', 'o.gal', 'кадр — заглушка');
  }
  if (!site.src.includes('/forma?obj=')) add('Z11', 'forma', 'в шаблоне нет кнопки на форму объекта');
  if (!text(o.date) || ph(o.date)) add('Z12', 'o.date', 'нет даты сведений');
  const ownOk = rowsOk(o.own, [0, 1]);
  if (!ownOk) add('ZВ', 'o.own', 'нет данных о расходах');
  return out;
}

function checkPlace(id, p, site, ph, blocks) {
  const route = '/mesta/' + id;
  const out = [];
  const add = (blockId, field, reason) => {
    const block = blocks[blockId];
    out.push({ route, block: blockId, title: block.title, field, reason, severity: block.severity });
  };
  ['title', 'geo', 'img', 'cap', 'visit', 'updated'].forEach(field => {
    if (!text(p[field]) || ph(p[field])) add('P0', 'p.' + field, 'пусто или заглушка');
  });
  if (!rowsOk(p.facts, [0, 1])) add('P1', 'p.facts', 'нет фактов');
  if (!Array.isArray(p.fits) || !p.fits.some(x => text(x))) add('P1', 'p.fits', 'нет «кому подходит»');
  if (!Array.isArray(p.hard) || !p.hard.some(x => text(x))) add('P1', 'p.hard', 'нет «что трудно»');
  if (!text(p.best) || !text(p.hardS)) add('P1', 'p.best', 'нет сезонов коротко');
  const view = Array.isArray(p.view) ? p.view : [];
  if (!view.some(x => text(x)) || view.every(x => text(x) === AFTER_TRIP) || view.some(x => text(x) === AFTER_TRIP && view.length === 1)) {
    add('P2', 'p.view', view.some(x => text(x) === AFTER_TRIP) ? 'вместо взгляда — «появится после поездки»' : 'нет взгляда команды');
  }
  if (!text(p.visit) || ph(p.visit)) add('P2', 'p.visit', 'нет способа знакомства');
  if (!Array.isArray(p.risks) || !p.risks.some(x => text(x))) add('P2', 'p.risks', 'нет рисков');
  if (!text(p.nature) || ph(p.nature)) add('P3', 'p.nature', 'пусто или заглушка');
  if (!text(p.climate) || ph(p.climate)) add('P4', 'p.climate', 'пусто или заглушка');
  if (!Array.isArray(p.seasons) || p.seasons.length !== 4 || p.seasons.some(x => !text(x) || ph(x))) add('P4', 'p.seasons', 'нужны ровно четыре сезона');
  if (!text(p.life) || ph(p.life)) add('P5', 'p.life', 'пусто или заглушка');
  if (!rowsOk(p.lifeList, [0])) add('P5', 'p.lifeList', 'нет списка жизни');
  if (!Array.isArray(p.ll) || p.ll.length < 2 || p.ll.some(n => typeof n !== 'number')) add('P6', 'p.ll', 'нет координат');
  if (!rowsOk(p.route, [0, 1, 2])) add('P6', 'p.route', 'нет маршрута');
  if (!text(p.inside) || ph(p.inside)) add('P6', 'p.inside', 'нет строки «как передвигаться»');
  const ids = Array.isArray(p.objects) ? p.objects : [];
  if (!ids.length) add('P7', 'p.objects', 'нет объектов');
  else {
    ids.forEach(oid => {
      const obj = site.objects[oid];
      if (!obj) add('P7', 'p.objects', 'ссылка на объект ' + oid + ' в никуда');
      else if (obj.place !== id) add('P7', 'p.objects', 'объект ' + oid + ' не этого места');
    });
  }
  const mats = Array.isArray(p.mats) ? p.mats : [];
  if (!mats.length) add('P8', 'p.mats', 'нет материалов');
  else mats.forEach(mid => { if (!site.mats[mid]) add('P8', 'p.mats', 'статья ' + mid + ' не найдена'); });
  if (!site.src.includes('href="/forma"') && !site.src.includes("href='/forma'")) add('P9', 'forma', 'в шаблоне нет кнопки на форму');
  if (!text(p.updated) || ph(p.updated)) add('P10', 'p.updated', 'нет даты проверки');
  if (!text(p.visit) || ph(p.visit)) add('P10', 'p.visit', 'нет способа знакомства');
  if (!Array.isArray(p.risks) || !p.risks.some(x => text(x))) add('P10', 'p.risks', 'нет рисков');
  ['name', 'state', 'line', 'desc'].forEach(field => {
    if (!text(p[field]) || ph(p[field])) add('PK', 'p.' + field, 'пусто или заглушка');
  });
  if (!Array.isArray(p.tags) || !p.tags.some(x => text(x))) add('PK', 'p.tags', 'нет тегов');
  const hero = imageInfo(site, p.img);
  if (!hero.ok) add('P0', 'p.img', hero.why);
  return out;
}

function validateRules(rules) {
  const needObj = ['Z1','Z2','Z3','Z3Б','Z4','Z5','Z6','Z7','Z8','Z9','Z10','Z11','Z12','ZВ'];
  const needPlace = ['P0','P1','P2','P3','P4','P5','P6','P7','P8','P9','P10','PK'];
  const gotObj = (rules.objects || []).map(b => b.id);
  const gotPlace = (rules.places || []).map(b => b.id);
  if (needObj.join() !== gotObj.join() || needPlace.join() !== gotPlace.join()) {
    throw new Error('список блоков в required-blocks.json не совпадает со стандартом');
  }
  [...rules.objects, ...rules.places].forEach(b => {
    if (!b.title || !b.rule || (b.severity !== 'block' && b.severity !== 'warn')) {
      throw new Error('блок ' + b.id + ' без названия, правила или severity');
    }
  });
  if (rules.mode !== 'A' && rules.mode !== 'B') throw new Error('неизвестный режим');
  if (!rules.placeholders) throw new Error('нет списка заглушек');
}

function validateException(row, i) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('исключение ' + i + ' не объект');
  ['route', 'block', 'decision_url', 'date'].forEach(field => {
    if (!text(row[field])) throw new Error('исключение без ' + field);
  });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error('исключение с датой не в формате ГГГГ-ММ-ДД');
}

function lineOf(kind, item) {
  const head = kind === 'debt' ? 'ДОЛГ (known-gaps)'
    : kind === 'stale' ? 'ДОЛГ ЗАКРЫТ · убери из known-gaps.json'
    : kind === 'warn' ? 'ВОПРОС ВИТЕ (не блокирует)'
    : 'ПРОПУЩЕН БЛОК';
  return head + ' · ' + item.route + ' · ' + item.block + ' «' + item.title + '» · ' + item.field + ' · ' + item.reason;
}

function run(argv, env) {
  const args = argv.slice(2);
  let indexPath = null;
  let modeFlag = null;
  let asJson = false;
  let summary = false;
  let rootFlag = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') asJson = true;
    else if (a === '--summary') summary = true;
    else if (a === '--mode') modeFlag = args[++i];
    else if (a === '--root') rootFlag = args[++i];
    else if (a.startsWith('--')) return fail('неизвестный аргумент ' + a);
    else if (!indexPath) indexPath = a;
    else return fail('лишний аргумент ' + a);
  }
  indexPath = path.resolve(indexPath || 'index.html');
  if (!fs.existsSync(indexPath)) return fail('нет index.html: ' + indexPath);
  const root = path.resolve(rootFlag || path.dirname(indexPath));
  let rules, exceptions, gaps;
  try {
    rules = readJson(path.join(root, 'required-blocks.json'));
    exceptions = readJson(path.join(root, 'required-blocks-exceptions.json'));
    gaps = readJson(path.join(root, 'known-gaps.json'));
    validateRules(rules);
    if (!Array.isArray(exceptions)) throw new Error('исключения должны быть массивом');
    if (!Array.isArray(gaps)) throw new Error('known-gaps.json должен быть массивом');
    exceptions.forEach(validateException);
    gaps.forEach((row, i) => {
      if (!text(row.route) || !text(row.block)) throw new Error('долг ' + i + ' без страницы или блока');
    });
  } catch (e) {
    return fail(e.message);
  }
  const mode = modeFlag || rules.mode;
  if (mode !== 'A' && mode !== 'B') return fail('неизвестный режим ' + mode);
  let site;
  try { site = loadSite(indexPath); }
  catch (e) { return fail(e.message); }
  const voices = new Set((site.team || []).map(row => row && row[0]));
  if (!VOICES.every(id => voices.has(id))) return fail('в TEAM нет Виктора, Марии или Дианы');
  const ph = v => typeof v === 'string' && placeholderRe.test(v);
  const placeholderRe = new RegExp(rules.placeholders, 'i');
  const blockMap = {};
  rules.objects.concat(rules.places).forEach(b => { blockMap[b.id] = b; });
  let findings = [];
  Object.keys(site.objects).forEach(id => {
    findings = findings.concat(checkObject(id, site.objects[id], site, ph, blockMap));
  });
  Object.keys(site.places).forEach(id => {
    findings = findings.concat(checkPlace(id, site.places[id], site, ph, blockMap));
  });
  const excused = new Set(exceptions.map(row => row.route + ' ' + row.block));
  findings = findings.filter(item => !excused.has(item.route + ' ' + item.block));
  const debtKey = new Set(gaps.map(row => row.route + ' ' + row.block));
  const seen = new Set();
  const lines = [];
  const report = { mode, gaps: [], debts: [], warnings: [], stale: [] };
  findings.forEach(item => {
    const key = item.route + ' ' + item.block;
    if (item.severity === 'warn') {
      lines.push(lineOf('warn', item));
      report.warnings.push(item);
      return;
    }
    seen.add(key);
    if (mode === 'B' && debtKey.has(key)) {
      const debt = gaps.find(row => row.route + ' ' + row.block === key);
      item.reason = debt.reason || item.reason;
      item.owner = debt.owner || '';
      lines.push(lineOf('debt', item));
      report.debts.push(item);
    } else {
      lines.push(lineOf('gap', item));
      report.gaps.push(item);
    }
  });
  if (mode === 'B') {
    gaps.forEach(row => {
      const key = row.route + ' ' + row.block;
      if (!seen.has(key)) {
        const item = {
          route: row.route,
          block: row.block,
          title: (blockMap[row.block] && blockMap[row.block].title) || row.block,
          field: 'known-gaps.json',
          reason: 'записи больше не соответствует пропуск'
        };
        lines.push(lineOf('stale', item));
        report.stale.push(item);
      }
    });
  }
  const code = report.gaps.length || report.stale.length ? 1 : 0;
  if (summary) {
    const summaryText = renderSummary(report, code);
    lines.push(summaryText);
    if (env && env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summaryText + '\n');
  }
  if (asJson) {
    return { code, lines: [JSON.stringify({ code, mode, ...report })] };
  }
  return { code, lines, findings: report };
}

function renderSummary(report, code) {
  const rows = report.gaps.concat(report.debts, report.stale).map(item => {
    const who = item.owner || (item.block === 'Z1' || item.block === 'Z10' ? 'Злата (визуалы)'
      : item.block === 'Z3' ? 'Сеня, Диана, Вера; решение — Витя'
      : item.block === 'Z3Б' ? 'Вера (голос Бионика в карточке), Сеня (страница)'
      : item.block === 'P7' ? 'Вера, Сеня'
      : item.block === 'ZВ' ? 'Витя'
      : 'Сеня (тексты), Вера (факты), Витя (решения)');
    return '| ' + item.route + ' | ' + item.block + ' | ' + who + ' |';
  });
  return [
    '### Обязательные блоки',
    'Код ' + code + '. Новых пропусков: ' + report.gaps.length + '. Долгов: ' + report.debts.length + '. Устаревших записей: ' + report.stale.length + '. Предупреждений: ' + report.warnings.length + '.',
    '| Страница | Блок | Кто закрывает |',
    '| --- | --- | --- |',
    rows.join('\n') || '| — | — | — |'
  ].join('\n');
}

function main() {
  const result = run(process.argv, process.env);
  result.lines.forEach(line => console.log(line));
  process.exit(result.code);
}

if (require.main === module) main();
else module.exports = { run, extractLiteral };
