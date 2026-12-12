#!/usr/bin/env node
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const script = path.join(__dirname, 'check-required-blocks.js');
const rules = fs.readFileSync(path.join(root, 'required-blocks.json'), 'utf8');
let failed = 0;

function run(args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: cwd || root,
    encoding: 'utf8'
  });
  return { code: result.status, out: (result.stdout || '') + (result.stderr || '') };
}

function expect(name, ok, detail) {
  if (ok) console.log('ok · ' + name);
  else {
    failed++;
    console.error('НЕ ПРОШЁЛ · ' + name + (detail ? '\n' + detail : ''));
  }
}

function place(id, objects) {
  return {
    name: 'Город', title: 'Город: книга', geo: 'юг', img: 'kis', cap: 'кадр города',
    visit: 'Личный визит · сентябрь 2026', updated: 'сентябрь 2026',
    facts: [['Факт', 'значение', '', 'd']],
    fits: ['тем, кто гуляет'], hard: ['рельеф'], best: 'весна', hardS: 'зима',
    view: ['Мы видели обычный будний день и рынок.'], risks: ['шум дороги'],
    nature: 'парк и склон', climate: 'мягкая зима', seasons: ['весна', 'лето', 'осень', 'зима'],
    life: 'город живёт круглый год', lifeList: [['магазины', 'd']],
    ll: [44.0, 43.0], route: [['Самолёт', 'аэропорт рядом', '20 мин']], inside: 'пешком по центру',
    objects: objects || [], mats: ['statya'],
    state: 'гулять', line: 'парк рядом', desc: 'описание места', tags: ['парк']
  };
}

function object(id, placeId, extra) {
  return Object.assign({
    name: 'ЖК «Проба»', type: 'Жилой комплекс', place: placeId, img: 'obj1',
    meaning: 'Дом у парка.', scen: 'Переезд', scenT: ['переезд'], warn: 'Нужна машина.',
    stage: 'Строится', date: 'декабрь 2026',
    three: [['viktor', 'Виктор', 'Смотрю договор.'], ['maria', 'Мария', 'Смотрю будний день.'], ['diana', 'Диана', 'Смотрю свет.'], ['bionik', 'Бионик', 'Собрал данные; оценки и решения — за людьми.']],
    env: 'Склон и тихий двор.',
    facts: [['Квартиры', '40–80 м²']],
    docs: [['Проектная декларация', 'd']],
    gal: ['obj1'],
    own: [['Содержание', '4 000 ₽']]
  }, extra || {});
}

function page(places, objects, teamExtra) {
  return '<!doctype html><style>.im-obj1{}.im-kis{}</style><a href="/forma">форма</a><a href="/forma?obj=x">объект</a><script>' +
    'const TEAM=[["viktor","Виктор"],["maria","Мария"],["diana","Диана"]' + (teamExtra === false ? '' : ',["bionik","Бионик"]') + '];' +
    'const PLACES=' + JSON.stringify(places) + ';' +
    'const OBJECTS=' + JSON.stringify(objects) + ';' +
    'const MATS={"statya":{"title":"Статья"}};' +
    '</script>';
}

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bio-blocks-'));
  fs.writeFileSync(path.join(dir, 'required-blocks.json'), rules);
  fs.writeFileSync(path.join(dir, 'required-blocks-exceptions.json'), JSON.stringify(files.exceptions || []));
  fs.writeFileSync(path.join(dir, 'known-gaps.json'), JSON.stringify(files.gaps || []));
  fs.writeFileSync(path.join(dir, 'index.html'), files.html);
  return dir;
}

const liveB = run(['--mode', 'B']);
// После решения Вити 12.12.2026 19:27 голос Бионика обязателен: на текущем index.html у трёх объектов-примеров и у «Моей Легенды» его нет — 4 новых пропуска Z3Б.
// В known-gaps.json их не дописываем без «да» Вити (стандарт, раздел 7).
expect('main, режим B: код 1, 5 долгов и 4 новых пропуска Z3Б', liveB.code === 1 && (liveB.out.match(/ДОЛГ \(known-gaps\)/g) || []).length === 5 && (liveB.out.match(/ПРОПУЩЕН БЛОК · [^\n]* · Z3Б/g) || []).length === 4 && (liveB.out.match(/ПРОПУЩЕН БЛОК/g) || []).length === 4, liveB.out);

const liveA = run(['--mode', 'A']);
expect('main, режим A: код 1 и 9 пропусков (5 долгов + 4 Z3Б)', liveA.code === 1 && (liveA.out.match(/ПРОПУЩЕН БЛОК/g) || []).length === 9, liveA.out);

function one(name, html, gaps, exceptions, pred) {
  const dir = fixture({ html, gaps, exceptions });
  const result = run([path.join(dir, 'index.html'), '--root', dir, '--mode', 'B']);
  expect(name, pred(result), result.out);
}

const basePlace = 'gorod';
const full = page({ [basePlace]: place(basePlace, ['proba']) }, { proba: object('proba', basePlace) });

one('Z3: нет Марии', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { three: [['viktor', 'Виктор', 'текст'], ['diana', 'Диана', 'текст']] }) }
), [], [], r => r.code === 1 && /Z3/.test(r.out));

const BIO = ['bionik', 'Бионик', 'Собрал и сверил данные о высотах и транспорте; оценки и решения — за людьми.'];
const THREE = [['viktor', 'Виктор', 'Смотрю договор.'], ['maria', 'Мария', 'Смотрю будний день.'], ['diana', 'Диана', 'Смотрю свет.']];
const withThree = three => page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { three }) },
  true
);

one('Z3: три голоса + Бионик после них: код 0, без Z3', withThree(THREE.concat([BIO])), [], [], r => r.code === 0 && !/Z3/.test(r.out));
one('Z3Б: три голоса без Бионика — пропуск, код 1', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { three: THREE }) }
), [], [], r => r.code === 1 && /ПРОПУЩЕН БЛОК · [^\n]* · Z3Б/.test(r.out));
one('Z3: Бионик вместо Марии — пропуск', withThree([THREE[0], BIO, THREE[2]]), [], [], r => r.code === 1 && /Z3/.test(r.out));
one('Z3: только Бионик и двое — пропуск', withThree([THREE[0], THREE[2], BIO]), [], [], r => r.code === 1 && /Z3/.test(r.out));
one('Z3: два голоса Бионика — пропуск', withThree(THREE.concat([BIO, BIO])), [], [], r => r.code === 1 && /больше одного/.test(r.out));
one('Z3: Бионик «я съездил» — пропуск', withThree(THREE.concat([['bionik', 'Бионик', 'Я съездил и всё проверил.']])), [], [], r => r.code === 1 && /съездил/.test(r.out));
one('Z3: Бионик не последний — пропуск', withThree([THREE[0], BIO, THREE[1], THREE[2]]), [], [], r => r.code === 1 && /после трёх/.test(r.out));
one('Z3: Бионик есть, а в TEAM его нет — пропуск', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { three: THREE.concat([BIO]) }) },
  false
), [], [], r => r.code === 1 && /TEAM/.test(r.out));
one('Z3: четыре человека без Бионика — пропуск', withThree(THREE.concat([['alex', 'Алекс', 'текст']])), [], [], r => r.code === 1 && /Z3/.test(r.out));
one('Z3: четыре человека + Бионик — пропуск Z3', withThree(THREE.concat([['alex', 'Алекс', 'текст'], BIO])), [], [], r => r.code === 1 && /· Z3 «/.test(r.out));

one('Z1: визуал-заглушка у нового объекта', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { vis: 'Визуал готовится', gal: ['kis'] }) }
), [], [], r => r.code === 1 && /Z1/.test(r.out) && !/Z10/.test(r.out));

one('Z10: shots:false у нового объекта', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { shots: false }) }
), [], [], r => r.code === 1 && /Z10/.test(r.out));

one('P7: новое место без объектов', page(
  { novyj: place('novyj', []) },
  {}
), [], [], r => r.code === 1 && /\/mesta\/novyj/.test(r.out) && /P7/.test(r.out));

one('закрытый долг остался в known-gaps', full, [
  { route: '/obekty/proba', block: 'Z1', reason: 'уже закрыто', owner: 'Злата' }
], [], r => r.code === 1 && /убери из known-gaps\.json/.test(r.out));

one('исключение Вити снимает один блок', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { shots: false }) }
), [], [{
  route: '/obekty/proba', block: 'Z10', decision_url: 'https://example.test/vitya', date: '2026-12-07', note: 'слово Вити'
}], r => r.code === 0 && !/Z10/.test(r.out));

const badDir = fixture({
  html: full,
  exceptions: [{ route: '/obekty/proba', block: 'Z10', date: '2026-12-07' }]
});
const badExc = run([path.join(badDir, 'index.html'), '--root', badDir]);
expect('исключение без decision_url: код 2', badExc.code === 2 && /decision_url/.test(badExc.out), badExc.out);

const broken = fixture({ html: full });
fs.writeFileSync(path.join(broken, 'required-blocks.json'), '{');
const badJson = run([path.join(broken, 'index.html'), '--root', broken]);
expect('битый JSON: код 2', badJson.code === 2, badJson.out);

const missing = run([path.join(os.tmpdir(), 'net-takogo-index.html'), '--root', root]);
expect('нет index.html: код 2', missing.code === 2, missing.out);

one('ZВ пуст: предупреждение, код 0', page(
  { [basePlace]: place(basePlace, ['proba']) },
  { proba: object('proba', basePlace, { own: [] }) }
), [], [], r => r.code === 0 && /ВОПРОС ВИТЕ/.test(r.out) && !/ПРОПУЩЕН БЛОК/.test(r.out));

if (failed) {
  console.error('Тестов не прошло: ' + failed);
  process.exit(1);
}
console.log('Все тесты обязательных блоков прошли');
