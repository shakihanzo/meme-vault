// 一鍵安裝／更新：在 Cloudflare 建立 R2、D1、Pages 專案，設定密碼並部署。
//
//   node scripts/setup.mjs             第一次安裝；之後再執行就是「更新到最新版」
//   node scripts/setup.mjs --password  只更改登入密碼
//
// 每一步都可以重複執行：已經建立過的東西會直接沿用，不會重建、不會刪資料。
// 只用 Node 內建模組，不需要額外套件（wrangler 會自動用 npm install 裝好）。

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);

const WRANGLER = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const TOML_PATH = join(ROOT, 'wrangler.toml');
const ONLY_PASSWORD = process.argv.includes('--password');
const MIN_NODE = 22;

// ---------- 小工具 ----------

const color = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const c = { bold: color(1), green: color(32), yellow: color(33), red: color(31), cyan: color(36) };
let stepNo = 0;
const step = (title) => console.log(`\n${c.bold(c.cyan(`[${++stepNo}] ${title}`))}`);
const ok = (msg) => console.log(`    ${c.green('✓')} ${msg}`);
const warn = (msg) => console.log(`    ${c.yellow('!')} ${msg}`);

class SetupError extends Error {}
const fail = (msg) => { throw new SetupError(msg); };

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

const childEnv = { ...process.env, WRANGLER_SEND_METRICS: 'false', FORCE_COLOR: '0' };

// 測試用：SETUP_DRY_RUN=1 時，會建立／修改東西的指令只印出來、不真的執行（查詢類照常執行）
const DRY_RUN = process.env.SETUP_DRY_RUN === '1';
const MUTATING = /^(login|r2 bucket create|d1 create|d1 execute|d1 migrations apply|pages project create|pages secret bulk|pages deploy)\b/;

// 執行 wrangler。inherit=true 時直接顯示在畫面上（例如登入、部署進度）
function wrangler(args, { inherit = false } = {}) {
  if (DRY_RUN && MUTATING.test(args.join(' '))) {
    console.log(`    ${c.yellow('[dry-run]')} wrangler ${args.join(' ')}`);
    return Promise.resolve({ code: 0, out: '' });
  }
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [WRANGLER, ...args], {
      cwd: ROOT,
      env: childEnv,
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    if (!inherit) {
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
    }
    child.on('close', (code) => resolve({ code, out: stripAnsi(out) }));
    child.on('error', (e) => resolve({ code: 1, out: String(e) }));
  });
}

function runShell(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: true });
    child.on('close', (code) => resolve(code));
    child.on('error', () => resolve(1));
  });
}

// 從 wrangler 輸出中抓出錯誤那一段，給使用者看
function errorText(out) {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/^⛅️|^─+$|update available|Logs were written|open an issue|^🪵/.test(l));
  return lines.slice(-6).join('\n      ');
}

function parseJson(out) {
  const start = out.search(/[[{]/);
  if (start < 0) return null;
  try {
    return JSON.parse(out.slice(start));
  } catch {
    return null;
  }
}

function openUrl(url) {
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* 打不開就算了，網址已經印在畫面上 */
  }
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a.trim()); }));
}

// 輸入密碼時畫面只顯示 *
function askHidden(question) {
  const stdin = process.stdin;
  if (!stdin.isTTY) return ask(question);
  return new Promise((resolve) => {
    process.stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (ch >= ' ') {
          value += ch;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

// ---------- wrangler.toml ----------

function readToml() {
  const text = readFileSync(TOML_PATH, 'utf8');
  const get = (re, what) => text.match(re)?.[1] ?? fail(`wrangler.toml 裡找不到 ${what}`);
  return {
    text,
    project: get(/^name\s*=\s*"([^"]+)"/m, 'name'),
    bucket: get(/^bucket_name\s*=\s*"([^"]+)"/m, 'bucket_name'),
    database: get(/^database_name\s*=\s*"([^"]+)"/m, 'database_name'),
    databaseId: get(/^database_id\s*=\s*"([^"]*)"/m, 'database_id'),
  };
}

function writeDatabaseId(id) {
  const text = readFileSync(TOML_PATH, 'utf8');
  writeFileSync(TOML_PATH, text.replace(/^(database_id\s*=\s*)"[^"]*"/m, `$1"${id}"`));
}

// ---------- 各步驟 ----------

async function ensureDependencies() {
  step('準備工具');
  const major = Number(process.versions.node.split('.')[0]);
  if (major < MIN_NODE) {
    fail(`Node.js 版本太舊（目前 ${process.versions.node}，需要 ${MIN_NODE} 以上）。\n` +
      '      請到 https://nodejs.org 安裝 LTS 版本後再執行一次。');
  }
  if (existsSync(WRANGLER)) {
    ok('工具已安裝');
    return;
  }
  console.log('    第一次執行，正在下載需要的工具（約 1～2 分鐘）…');
  const code = await runShell('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error']);
  if (code !== 0 || !existsSync(WRANGLER)) fail('下載工具失敗，請確認網路連線後再執行一次。');
  ok('工具安裝完成');
}

async function ensureLogin() {
  step('登入 Cloudflare');
  let who = await wrangler(['whoami', '--json']);
  let info = who.code === 0 ? parseJson(who.out) : null;
  if (!info?.loggedIn) {
    console.log('    接下來會打開瀏覽器：請登入你的 Cloudflare 帳號，然後按「Allow」（允許）。');
    console.log('    允許後回到這個視窗，會自動繼續。');
    await ask('    準備好了請按 Enter…');
    const r = await wrangler(['login'], { inherit: true });
    if (r.code !== 0) fail('登入沒有完成。請再執行一次，並在瀏覽器裡按「Allow」。');
    who = await wrangler(['whoami', '--json']);
    info = who.code === 0 ? parseJson(who.out) : null;
    if (!info?.loggedIn) fail('還是沒有登入成功，請再執行一次。');
  }
  const accounts = info.accounts || [];
  if (accounts.length === 0) fail('這個 Cloudflare 帳號底下沒有任何 account，請先到 dash.cloudflare.com 完成註冊。');
  let account = accounts[0];
  if (accounts.length > 1) {
    console.log('    你的登入可以存取多個帳號，要裝在哪一個？');
    accounts.forEach((a, i) => console.log(`      ${i + 1}. ${a.name}`));
    for (;;) {
      const n = Number(await ask('    輸入編號：'));
      if (Number.isInteger(n) && n >= 1 && n <= accounts.length) { account = accounts[n - 1]; break; }
    }
  }
  childEnv.CLOUDFLARE_ACCOUNT_ID = account.id;
  ok(`已登入：${account.name}`);
  return account;
}

async function ensureBucket(cfg, account) {
  step('建立圖片儲存空間（R2）');
  for (;;) {
    const r = await wrangler(['r2', 'bucket', 'create', cfg.bucket]);
    if (r.code === 0 && !/\[ERROR\]|\[code: \d+\]/.test(r.out)) return ok(`已建立 R2 bucket「${cfg.bucket}」`);
    if (/already exists/i.test(r.out)) return ok(`R2 bucket「${cfg.bucket}」已存在，沿用`);

    const url = `https://dash.cloudflare.com/${account.id}/r2/overview`;
    if (/enable R2|R2 (is )?not enabled|10042|purchase|subscription/i.test(r.out)) {
      warn('你的帳號還沒有開通 R2（放圖片的地方）。這一步只能你自己在網頁上按：');
      console.log(`      1. 瀏覽器會打開 R2 頁面（如果沒打開，請手動前往 ${url}）`);
      console.log('      2. 依照畫面指示開通 R2（免費方案；Cloudflare 可能要求綁定付款方式，用量在免費額度內不會扣款）');
      console.log('      3. 開通完成後回到這裡');
    } else {
      warn('建立 R2 bucket 失敗：');
      console.log(`      ${errorText(r.out)}`);
      console.log(`      可以到 ${url} 確認 R2 是否已開通。`);
    }
    openUrl(url);
    const a = await ask('    處理好後按 Enter 重試（輸入 q 離開）：');
    if (a.toLowerCase() === 'q') fail('已取消。之後再執行一次就會從這裡繼續。');
  }
}

async function ensureDatabase(cfg) {
  step('建立資料庫（D1）');
  const findId = async () => {
    const r = await wrangler(['d1', 'list', '--json']);
    const list = parseJson(r.out);
    if (!Array.isArray(list)) fail(`讀取資料庫列表失敗：\n      ${errorText(r.out)}`);
    return list.find((d) => d.name === cfg.database)?.uuid || null;
  };

  let id = await findId();
  if (id) {
    ok(`資料庫「${cfg.database}」已存在，沿用`);
  } else {
    const r = await wrangler(['d1', 'create', cfg.database, '--update-config=false']);
    id = (await findId()) || (DRY_RUN ? '00000000-0000-0000-0000-00000000d2y0' : null);
    if (!id) fail(`建立資料庫失敗：\n      ${errorText(r.out)}`);
    ok(`已建立資料庫「${cfg.database}」`);
  }
  if (cfg.databaseId !== id) {
    writeDatabaseId(id);
    ok('已把資料庫 ID 寫進 wrangler.toml');
  }

  // 建立／更新資料表（migrations/ 資料夾；wrangler 會記錄已套用過哪些，只執行新的，不會動到既有資料）
  for (let attempt = 1; ; attempt++) {
    const r = await wrangler(['d1', 'migrations', 'apply', cfg.database, '--remote', '--force']);
    if (r.code === 0) break;
    if (attempt >= 3) fail(`建立資料表失敗：\n      ${errorText(r.out)}`);
    await new Promise((res) => setTimeout(res, 3000)); // 剛建立的資料庫偶爾要等幾秒
  }
  ok('資料表已就緒');
}

async function projectInfo(cfg) {
  const r = await wrangler(['pages', 'project', 'list', '--json']);
  const list = parseJson(r.out);
  if (!Array.isArray(list)) return null;
  return list.find((p) => p['Project Name'] === cfg.project) || null;
}

async function ensureProject(cfg) {
  step('建立網站（Pages）');
  if (await projectInfo(cfg)) return ok(`網站專案「${cfg.project}」已存在，沿用`);
  const r = await wrangler(['pages', 'project', 'create', cfg.project, '--production-branch', 'main']);
  if (r.code !== 0 && !/already exists/i.test(r.out)) fail(`建立網站失敗：\n      ${errorText(r.out)}`);
  ok(`已建立網站專案「${cfg.project}」`);
}

async function promptPassword() {
  console.log('    請設定登入密碼（打開圖庫時要輸入）。建議 12 個字元以上，不要和其他網站共用。');
  if (DRY_RUN && !process.stdin.isTTY) return 'dry-run-password';
  for (;;) {
    const a = await askHidden('    密碼：');
    if (a.length < 8) { warn('至少要 8 個字元，請重新輸入。'); continue; }
    const b = await askHidden('    再輸入一次：');
    if (a !== b) { warn('兩次輸入不一樣，請重新輸入。'); continue; }
    return a;
  }
}

async function putSecrets(cfg, secrets) {
  // 用暫存檔一次上傳，上傳完立刻刪除；密碼不會出現在指令列或畫面上
  const file = join(tmpdir(), `meme-vault-secrets-${randomBytes(8).toString('hex')}.json`);
  writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
  try {
    const r = await wrangler(['pages', 'secret', 'bulk', file, '--project-name', cfg.project]);
    if (r.code !== 0) fail(`設定密碼失敗：\n      ${errorText(r.out)}`);
  } finally {
    try { unlinkSync(file); } catch { /* 已刪除 */ }
  }
}

async function ensureSecrets(cfg, { forcePassword }) {
  step(forcePassword ? '更改登入密碼' : '設定登入密碼');
  const r = await wrangler(['pages', 'secret', 'list', '--project-name', cfg.project]);
  const has = (name) => new RegExp(`\\b${name}\\b`).test(r.out);
  const secrets = {};
  if (!has('SESSION_SECRET')) secrets.SESSION_SECRET = randomBytes(32).toString('base64url');
  if (forcePassword || !has('APP_PASSWORD')) secrets.APP_PASSWORD = await promptPassword();
  if (Object.keys(secrets).length === 0) return ok('密碼已經設定過，沿用（要改密碼請執行 change-password）');
  await putSecrets(cfg, secrets);
  ok(secrets.APP_PASSWORD ? '密碼已設定' : '已補上簽章金鑰');
}

async function deploy(cfg) {
  step('上傳網站');
  const r = await wrangler(['pages', 'deploy', '--branch', 'main', '--commit-dirty=true'], { inherit: true });
  if (r.code !== 0) fail('上傳失敗，請看上面的錯誤訊息，再執行一次。');
  const info = await projectInfo(cfg);
  const domain = String(info?.['Project Domains'] || '').split(/[,\s]+/).find((d) => d.endsWith('.pages.dev'));
  return domain ? `https://${domain}` : null;
}

// ---------- 主流程 ----------

async function main() {
  console.log(c.bold('\n=== 圖庫 安裝程式 ==='));
  if (ONLY_PASSWORD) console.log('模式：只更改登入密碼');

  await ensureDependencies();
  const account = await ensureLogin();
  const cfg = readToml();

  if (ONLY_PASSWORD) {
    if (!(await projectInfo(cfg))) fail('還沒安裝過，請先執行 setup。');
    await ensureSecrets(cfg, { forcePassword: true });
  } else {
    await ensureBucket(cfg, account);
    await ensureDatabase(cfg);
    await ensureProject(cfg);
    await ensureSecrets(cfg, { forcePassword: false });
  }

  // 密碼等設定要重新部署才會生效，所以兩種模式都部署一次
  const url = await deploy(cfg);

  console.log(`\n${c.bold(c.green('=== 完成！==='))}`);
  if (url) {
    console.log(`\n  你的圖庫網址：${c.bold(c.cyan(url))}\n`);
    console.log('  手機上這樣用：');
    console.log('    1. 把上面的網址傳給自己（例如 LINE 傳給自己），用手機 Chrome 打開');
    console.log('    2. 輸入剛才設定的密碼登入');
    console.log('    3. Chrome 右上角 ⋮ →「加到主畫面」或「安裝應用程式」');
    console.log('\n  第一次部署後，網址可能要等 1～2 分鐘才打得開。');
    openUrl(url);
  } else {
    warn('部署完成，但讀不到網址。請到 https://dash.cloudflare.com →「Workers 和 Pages」查看。');
  }
}

main().catch((e) => {
  if (e instanceof SetupError) {
    console.log(`\n${c.red('✗ ' + e.message)}`);
  } else {
    console.log(`\n${c.red('✗ 發生未預期的錯誤：')}`, e);
  }
  process.exitCode = 1;
});
