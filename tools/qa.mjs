// QA дашборда: интерактивы реально меняют цифры, нет горизонтального скролла, скриншоты.
// Запуск: node qa.mjs [url]
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_FROM || import.meta.url); // npm i playwright, или PW_FROM=путь/к/package.json с ним
const { chromium } = require('playwright');

const url = process.argv[2] || new URL('../index.html', import.meta.url).href;
const out = process.env.SHOTS_DIR || new URL('./shots', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const fails = [];
const check = (cond, msg) => { if (!cond) fails.push(msg); else console.log('ok  ', msg); };

const browser = await chromium.launch({ channel: 'chrome' });
for (const vp of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 360, height: 780 }]) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.name === 'mobile' ? 2 : 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const t = s => page.locator(s).first().innerText();

  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  check(sw <= vp.width, `${vp.name}: нет горизонтального скролла (scrollWidth ${sw})`);
  await page.screenshot({ path: `${out}/${vp.name}-full.png`, fullPage: true });
  await page.screenshot({ path: `${out}/${vp.name}-first.png` });
  for (const id of ['flow','speed','load']) await page.locator('#'+id).screenshot({ path: `${out}/${vp.name}-${id}.png` });

  // 1. период
  check((await t('#k-warm')) === '176', `${vp.name}: август по умолчанию 176`);
  await page.click('[data-ctl=period] [data-v=jun]');
  check((await t('#k-warm')) === '92', `${vp.name}: июнь → 92 контакта`);
  check((await t('#k-need')) === '4', `${vp.name}: июнь → 4 в смене`);
  await page.click('[data-ctl=period] [data-v=jul]');
  check((await t('#k-hot')) === '14', `${vp.name}: июль → 14 горячих`);
  await page.click('[data-ctl=period] [data-v=aug]');

  // 2. воронка
  check((await t('[data-fv="2"]')) === '43', `${vp.name}: горячие → 43`);
  await page.click('[data-ctl=funnel] [data-v=warm]');
  check((await t('[data-fv="2"]')) === '7', `${vp.name}: теплые → 7`);
  check((await t('[data-fd="0"]')).includes('112,6'), `${vp.name}: теплые август: 176×64% = 112,6 в день`);

  // 3. слайдер
  check((await t('#status')).includes('Баланс'), `${vp.name}: 7 в смене, август → баланс`);
  await page.locator('#mgr').fill('5');
  check((await t('#status')).includes('Дефицит'), `${vp.name}: 5 в смене → дефицит`);
  await page.locator('#mgr').fill('10');
  check((await t('#status')).includes('Резерв'), `${vp.name}: 10 в смене → резерв`);
  await page.click('[data-ctl=day] [data-v=peak]');
  check((await t('#status')).includes('Дефицит'), `${vp.name}: пик 690 при 10 → дефицит`);
  await page.locator('#mgr').fill('27');
  check((await t('#status')).includes('Баланс'), `${vp.name}: пик 690 при 27 → баланс`);
  if (vp.name === 'desktop') await page.locator('#load').screenshot({ path: `${out}/desktop-load-peak.png` });
  await page.click('[data-ctl=day] [data-v=month]');
  await page.locator('#mgr').fill('7');

  // резерв
  await page.click('[data-ctl=reserve] [data-v="0.25"]');
  check((await t('.hero [data-bind=staff]')) === '13', `${vp.name}: резерв 25% → 13 в шапке`);
  await page.click('[data-ctl=reserve] [data-v="0.2"]');
  check((await t('.hero [data-bind=staff]')) === '12', `${vp.name}: резерв 20% → 12`);

  // 4. рекомендация
  await page.click('.hero [data-open-rec]');
  check(await page.locator('#rec').isVisible(), `${vp.name}: модалка открылась`);
  check((await t('#scenario')).includes('7 чел.'), `${vp.name}: в модалке сценарий из слайдера`);
  await page.screenshot({ path: `${out}/${vp.name}-modal.png` });
  await page.keyboard.press('Escape');
  check(!(await page.locator('#rec').isVisible()), `${vp.name}: модалка закрылась по Esc`);

  check(errors.length === 0, `${vp.name}: нет ошибок в консоли ${errors.join(' | ')}`);
  await page.close();
}
await browser.close();
console.log(fails.length ? `\nПРОВАЛ ${fails.length}:\n` + fails.join('\n') : '\nВсе проверки прошли');
process.exit(fails.length ? 1 : 0);
