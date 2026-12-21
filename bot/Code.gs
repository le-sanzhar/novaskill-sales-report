/**
 * Telegram-бот @iloyou…bot: email из сообщения записывается на лист «Задача 2»
 * этой же Google-таблицы. Таблица работает как база данных.
 *
 * Как устроено: Telegram шлет каждое сообщение вебхуком в doPost (веб-приложение Apps Script).
 * Токен бота хранится в свойствах скрипта (BOT_TOKEN), а не в коде и не в таблице.
 */

const SHEET_NAME = 'Задача 2';
const HEADERS = ['Дата и время', 'Email', 'Источник'];
const MAX_EMAILS = 20;
const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;

/*
 * Порядок обработки:
 * 1) под общей блокировкой проверяем, не обрабатывали ли этот update_id;
 * 2) там же дописываем строки: номер следующей строки берется под блокировкой,
 *    поэтому два одновременных сообщения не попадут в одну и ту же строку;
 * 3) update_id отмечаем обработанным только после успешной записи,
 *    поэтому повтор после сбоя записи не теряется;
 * 4) ответ в Telegram отправляем уже после снятия блокировки.
 */
function doPost(e) {
  let reply = null;
  try {
    const update = JSON.parse(e.postData.contents);
    const msg = update.message; // правки сообщений повторно не пишем
    if (!msg || !msg.chat) return ok_();
    reply = process_(update.update_id, msg);
  } catch (err) {
    console.error('doPost: ' + err);
  }
  if (reply) {
    try { send_(reply.chatId, reply.text); } catch (err) { console.error('send: ' + err); }
  }
  return ok_();
}

function doGet() {
  return HtmlService.createHtmlOutput('ok');
}

/* Возвращает ответ пользователю или null, если этот update уже записан. */
function process_(updateId, msg) {
  const chatId = msg.chat.id;
  const text = String(msg.text || msg.caption || '').trim();

  if (/^\/start\b/.test(text) || /^\/help\b/.test(text)) {
    return { chatId: chatId, text: 'Привет! Отправь мне любой email, и он появится в Google-таблице на листе «Задача 2».\n\nТаблица: ' + sheetUrl_() };
  }

  const emails = unique_((text.match(EMAIL_RE) || []).map(s => s.replace(/[.\-]+$/, '')).filter(s => s.length <= 254)).slice(0, MAX_EMAILS);
  if (!emails.length) {
    return { chatId: chatId, text: 'Не вижу email в сообщении. Пример: name@example.com' };
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.error('lock busy, update ' + updateId);
    return { chatId: chatId, text: 'Таблица сейчас занята. Отправьте email еще раз через минуту.' };
  }
  try {
    const cache = CacheService.getScriptCache();
    const key = updateId == null ? null : 'u' + updateId;
    if (key && cache.get(key)) return null;

    const sheet = ensureSheet_();
    const now = new Date();
    const rows = emails.map(m => [now, m, 'Telegram']);
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
    SpreadsheetApp.flush();
    if (key) cache.put(key, '1', 21600);
    return { chatId: chatId, text: 'Записал в таблицу: ' + emails.join(', ') + '\n\nПосмотреть: ' + sheetUrl_() };
  } catch (err) {
    console.error('write: ' + err);
    return { chatId: chatId, text: 'Не получилось записать в таблицу. Попробуйте еще раз через минуту.' };
  } finally {
    lock.releaseLock();
  }
}

function ensureSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('dd.MM.yyyy HH:mm:ss');
    sheet.setColumnWidth(1, 170);
    sheet.setColumnWidth(2, 280);
  }
  return sheet;
}

function send_(chatId, text) {
  const token = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN');
  if (!token) throw new Error('BOT_TOKEN не задан в свойствах скрипта');
  UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: text, disable_web_page_preview: true }),
    muteHttpExceptions: true
  });
}

function sheetUrl_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME);
  return ss.getUrl() + (sheet ? '#gid=' + sheet.getSheetId() : '');
}

function unique_(arr) {
  return arr.filter((v, i) => arr.indexOf(v) === i);
}

/* HtmlService отдает Telegram ответ 200 без редиректа. */
function ok_() {
  return HtmlService.createHtmlOutput('ok');
}

/**
 * Запустить один раз вручную: создает лист «Задача 2», переименовывает первый лист
 * в «Задание №1» и заодно выдает скрипту нужные разрешения.
 */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const first = ss.getSheets()[0];
  if (first.getName() !== SHEET_NAME && !ss.getSheetByName('Задание №1')) first.setName('Задание №1');
  ensureSheet_();
  UrlFetchApp.fetch('https://api.telegram.org', { muteHttpExceptions: true });
  console.log('Готово: ' + ss.getUrl());
}


/**
 * Запустить один раз вручную: заполняет и оформляет лист «Задание №1»
 * (переименовывает первый лист, если он еще «Лист1»). Бот это не затрагивает.
 */
const TASK1_SHEET = 'Задание №1';
const TASK1_ROWS = [
    [
      "Ссылка на страницу",
      "https://le-sanzhar.github.io/novaskill-sales-report/"
    ],
    [
      "Исходный код",
      "https://github.com/le-sanzhar/novaskill-sales-report"
    ],
    [
      "Вывод",
      "Рекомендую переходить на свой отдел продаж поэтапно. По расчету людей у подрядчика хватает (9,2 в смене при потребности 7), но медиана первого ответа 8 ч 40 мин, а 64% обращений приходит вечером, с 18:30 до 22:30. Предлагаю провести месячный пилот на горячих вечерних заявках и сравнить свою группу с подрядчиком по двум метрикам: медиана первого ответа до 15 минут и полная оплата за 14 дней не ниже 43 из 100. Если их достигнет только своя группа, расширяем ее до 12 человек (7 в смене), а подрядчика оставляем на дни запусков."
    ],
    [
      "Фактическое время работы",
      "Около 35 минут на анализ, расчеты, разработку, тестирование и публикацию, без учета переделок дизайна. Отдельно ручная настройка Telegram-бота и Google Apps Script."
    ],
    [
      "AI-инструменты",
      "Claude Code (Claude Opus 5.5 и Claude Sonnet 5.5): разработка, расчеты, варианты дизайна и их оценка, независимое ревью. ChatGPT: дополнительное ревью и логотип. Playwright: автоматическое тестирование страницы."
    ],
    [
      "Telegram-бот (задача 2)",
      "https://t.me/iloyou_ns_bot"
    ]
  ];

function fillTask1() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(TASK1_SHEET);
  if (!sheet) {
    sheet = ss.getSheets().find(s => s.getName() !== SHEET_NAME) || ss.insertSheet(TASK1_SHEET, 0);
    sheet.setName(TASK1_SHEET);
  }
  ss.setActiveSheet(sheet);
  ss.moveActiveSheet(1);
  sheet.clear();
  sheet.getRange('A:B').breakApart();

  sheet.getRange('A1').setValue('Задание №1. Отдел продаж NovaSkill: свой или подрядчик');
  sheet.getRange('A1:B1').merge().setFontSize(14).setFontWeight('bold');
  sheet.setRowHeight(1, 36);

  const start = 3;
  const n = TASK1_ROWS.length;
  const range = sheet.getRange(start, 1, n, 2);
  range.setValues(TASK1_ROWS)
    .setVerticalAlignment('top')
    .setWrap(true)
    .setFontSize(11)
    .setBorder(true, false, true, false, false, true, '#d9d9d9', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(start, 1, n, 1).setFontWeight('bold').setFontColor('#444444');

  TASK1_ROWS.forEach((r, i) => {
    if (/^https?:\/\//.test(r[1])) {
      const rich = SpreadsheetApp.newRichTextValue().setText(r[1]).setLinkUrl(r[1]).build();
      sheet.getRange(start + i, 2).setRichTextValue(rich);
    }
  });

  sheet.setColumnWidth(1, 220);
  sheet.setColumnWidth(2, 760);
  sheet.setHiddenGridlines(true);
  if (sheet.getMaxColumns() > 2) sheet.deleteColumns(3, sheet.getMaxColumns() - 2);
  SpreadsheetApp.flush();
  sheet.autoResizeRows(start, n);
  console.log('Лист «' + TASK1_SHEET + '» заполнен: ' + ss.getUrl() + '#gid=' + sheet.getSheetId());
}
