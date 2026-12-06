import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const options = new Map();
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('node scripts/check-codex-update.mjs [--pane EXE] [--manifest FILE] [--sample-thread UUID] [--archive-fixture UUID]');
  process.exit(0);
}
for (let i = 0; i < args.length; i += 2) {
  const [key, value] = args.slice(i, i + 2);
  assert.ok(['--pane', '--manifest', '--sample-thread', '--archive-fixture'].includes(key)
    && value && !value.startsWith('--') && !options.has(key), '参数错误。用 --help 查看用法。');
  if (key.endsWith('thread') || key.endsWith('fixture')) assert.match(value, uuid);
  options.set(key, value);
}
assert.equal(process.platform, 'win32', '此检查针对 Windows Codex Desktop 和 Pane');

const runtime = join(root, '.runtime');
const reports = join(runtime, 'codex-update-checks');
const run = join(reports, new Date().toISOString().replaceAll(':', '-') + '-' + process.pid);
mkdirSync(run, {recursive: true});
const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
const manifest = resolve(options.get('--manifest') || process.env.PANE_TEST_MANIFEST || join(runtime, 'test-pane', 'instance.json'));
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const env = {...process.env, CODEX_HOME: home, PANE_TEST_MANIFEST: manifest};
if (existsSync(join(runtime, 'cargo-home'))) env.CARGO_HOME = join(runtime, 'cargo-home');
if (existsSync(join(runtime, 'app-target'))) env.CARGO_TARGET_DIR = join(runtime, 'app-target');
delete env.TAURI_CONFIG;

class Untested extends Error {}
const requireTest = (value, reason) => {
  if (!value) throw new Untested(reason);
};
const results = [];
function command(log, exe, argv, extra = {}, timeout = 240_000) {
  const child = spawnSync(exe, argv, {
    cwd: root, env: {...env, ...extra}, windowsHide: true, encoding: 'utf8',
    timeout, maxBuffer: 12 * 1024 * 1024,
  });
  const file = log + '.log';
  writeFileSync(join(run, file), (child.stdout || '') + (child.stderr || '') + (child.error ? '\n' + child.error.message : ''));
  if (child.error?.code === 'ENOENT') throw new Untested(exe + ' 不可用');
  if (child.status !== 0) throw Error(exe + ' 未成功完成，见 ' + file);
  return child.stdout || '';
}
function check(id, name, method, fn) {
  const started = Date.now();
  const row = {id, name, method, status: '实测通过'};
  try {
    row.detail = fn() || '';
  } catch (error) {
    row.status = error instanceof Untested ? '未测' : '失败';
    row.detail = error.message;
  }
  row.ms = Date.now() - started;
  row.logs = readdirSync(run).filter(file => file.startsWith(id + '-') && file.endsWith('.log'));
  results.push(row);
  console.log(row.status + '  ' + name + (row.detail ? '  ' + row.detail : ''));
  return row.status === '实测通过';
}

function powershell(id, code, extra) {
  return command(id, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new();\n" + code], extra);
}
const inventory = id => JSON.parse(powershell(id + '-processes', String.raw`
$processes=Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe' OR Name='Codex.exe'"
$children=@($processes | Where-Object CommandLine -match '\s--type=' | ForEach-Object ProcessId)
$desktop=@(Get-Process -Name 'ChatGPT','Codex' -ErrorAction SilentlyContinue | ForEach-Object {
  $path=$_.Path
  if(!$path -or $_.Id -in $children -or $path -match '\\resources\\codex\.exe$'){return}
  $version=$_.MainModule.FileVersionInfo.ProductVersion
  if($path -match 'OpenAI\.Codex_([^_]+)_'){$version=$Matches[1]}
  elseif($_.MainModule.FileVersionInfo.ProductName -notmatch 'Codex'){return}
  [ordered]@{path=$path;pid=$_.Id;version=$version;start=$_.StartTime.ToUniversalTime().Ticks.ToString()}
} | Sort-Object {$_['pid']})
$pane=@(Get-Process -Name 'CodexChatPane' -ErrorAction SilentlyContinue | ForEach-Object {
  if(!$_.Path){return}
  [ordered]@{path=$_.Path;pid=$_.Id;responding=$_.Responding;start=$_.StartTime.ToUniversalTime().Ticks.ToString()}
})
[ordered]@{desktop=$desktop;pane=$pane}|ConvertTo-Json -Compress -Depth 5
`));
const samePath = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const matchesPane = data => data.pane.filter(p => !p.path.toLowerCase().includes('\\.runtime\\test-pane\\')
  && (!options.has('--pane') || samePath(p.path, options.get('--pane'))));
let current, installed;
const running = check('install', '当前运行的 Pane / CLI 安装包', 'Windows 进程、文件版本与 SHA-256', () => {
  current = inventory('install');
  const matches = matchesPane(current);
  requireTest(matches.length === 1, '需要一个可识别的运行实例。多实例时可用 --pane 指定路径。');
  installed = matches[0];
  assert.ok(installed.responding, 'Pane 进程无响应');
  const peer = join(dirname(installed.path), 'CodexChatPaneCli.exe');
  const paths = [installed.path, peer].map(path => [path, join(runtime, 'bin', basename(path))]);
  requireTest(paths.every(pair => pair.every(existsSync)), '安装文件或 .runtime/bin 的对照产物缺失');
  const versions = JSON.parse(powershell('install-versions', String.raw`
$paths=$env:PANE_CHECK_PATHS|ConvertFrom-Json
@($paths|ForEach-Object {[Diagnostics.FileVersionInfo]::GetVersionInfo($_).ProductVersion})|ConvertTo-Json -Compress`,
    {PANE_CHECK_PATHS: JSON.stringify(paths.map(([file]) => file))}));
  installed.files = paths.map(([file, build], index) => ({
    file, installed: hash(file), build: hash(build), version: versions[index],
  }));
  for (const file of installed.files) {
    assert.equal(file.installed, file.build, '安装包与 .runtime/bin 对照产物哈希不同');
    assert.equal(file.version, version, '安装版本与检出版本不一致');
  }
  return 'v' + version + '，PID ' + installed.pid + '，安装与本地对照产物同哈希';
});
const codex = check('desktop', '当前 Codex Desktop 版本', 'Windows 进程与实际程序路径', () => {
  current ||= inventory('desktop');
  requireTest(current.desktop.length > 0, '未识别到正在运行的 Codex Desktop');
  return [...new Set(current.desktop.map(p => p.version || '版本未识别'))].join(' / ');
});

const sqliteFile = /^(?:state_\d+|thread_history_\d+|logs_\d+|\.codex-global-state)\.sqlite$/i;
function withDb(file, fn) {
  const db = new DatabaseSync(join(home, file), {readOnly: true});
  try { return fn(db); } finally { db.close(); }
}
let baselineChanges = [];
const structure = check('schema', 'Codex 数据文件与 SQLite 结构', '只读结构快照', () => {
  requireTest(existsSync(home), 'Codex 数据目录不存在');
  const files = readdirSync(home);
  const entries = {};
  for (const file of files.filter(name => sqliteFile.test(name)).sort()) {
    withDb(file, db => {
      entries[file] = db.prepare('PRAGMA user_version').get().user_version;
      const columns = db.prepare('SELECT name, type, "notnull", pk, hidden FROM pragma_table_xinfo(?) ORDER BY name');
      for (const {name} of db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
        for (const column of columns.all(name)) {
          entries[file + '/' + name + '/' + column.name] = [column.type, column.notnull, column.pk, column.hidden];
        }
      }
    });
  }
  for (const file of ['.codex-global-state.json', 'session_index.jsonl']) {
    if (files.includes(file)) entries[file] = '存在';
  }
  writeFileSync(join(run, 'schema.json'), JSON.stringify({home, desktop: current?.desktop || [], entries}, null, 2));
  assert.ok(Object.hasOwn(entries, 'state_5.sqlite/threads/id'), '生产目录所需的 state_5.sqlite / threads 不存在');
  let previous;
  for (const name of readdirSync(reports).sort().reverse()) {
    if (join(reports, name) === run) continue;
    try {
      const candidate = JSON.parse(readFileSync(join(reports, name, 'schema.json'), 'utf8'));
      if (candidate.entries && samePath(candidate.home, home)) { previous = candidate; break; }
    } catch { /* Only compare with complete snapshots from this home. */ }
  }
  if (!previous) return '已建立基线，尚无更新前快照';
  for (const key of new Set([...Object.keys(previous.entries), ...Object.keys(entries)])) {
    if (JSON.stringify(previous.entries[key]) === JSON.stringify(entries[key])) continue;
    const change = !(key in previous.entries) ? '新增' : key in entries ? '变更' : '移除';
    baselineChanges.push(change + ' ' + key);
  }
  return baselineChanges.length ? '与上次相比有 ' + baselineChanges.length + ' 项结构变化' : '与上次快照结构一致';
});

function sample() {
  const explicit = options.get('--sample-thread');
  const rows = withDb('state_5.sqlite', db => db.prepare(
    "SELECT id, rollout_path FROM threads WHERE COALESCE(thread_source,'') NOT IN ('guardian_review','subagent') AND archived=0 AND rollout_path<>''"
    + (explicit ? ' AND id=?' : ' ORDER BY updated_at DESC LIMIT 80')
  ).all(...(explicit ? [explicit] : [])));
  if (explicit) return rows[0]?.id;
  for (const row of rows) {
    if (!uuid.test(row.id) || !row.rollout_path.endsWith('.jsonl')) continue;
    try {
      const {size, mtimeMs} = statSync(row.rollout_path);
      if (Date.now() - mtimeMs < 600_000) continue;
      const fd = openSync(row.rollout_path, 'r');
      try {
        const tail = Buffer.alloc(Math.min(size, 128 * 1024));
        const count = readSync(fd, tail, 0, tail.length, size - tail.length);
        if (/total_token_usage|token_usage_record/.test(tail.toString('utf8', 0, count))) return row.id;
      } finally { closeSync(fd); }
    } catch { /* A moved log can disappear while reading the directory. */ }
  }
}

const cargo = ['test', '--release', '--locked', '--offline', '--manifest-path', 'src-tauri/Cargo.toml', '--lib'];
const rust = check('rust', 'Rust 主回归', '当前检出 / 合成数据与本地测试窗口', () => {
  const out = command('rust-suite', 'cargo', [...cargo, '--quiet', '--', '--test-threads=1']);
  const counts = out.match(/test result: ok\. (\d+) passed; 0 failed; (\d+) ignored/);
  assert.ok(counts && Number(counts[1]) > 0, '未运行任何 Rust 回归');
  return counts[1] + ' 通过 / ' + counts[2] + ' 默认忽略';
});
let thread;
check('sample', '选择真实只读对话样本', '只读目录库与 rollout 文件', () => {
  requireTest(structure, '源数据结构不可用');
  thread = sample();
  requireTest(thread, '未找到符合条件的稳定样本，可用 --sample-thread 指定');
  return '已选择一条对话，报告中不记录其标题或正文';
});
function ignored(id, test, extra = {}, timeout) {
  const out = command(id + '-live', 'cargo', [...cargo, test, '--', '--ignored', '--exact', '--nocapture'],
    {CODEX_THREAD_ID: thread || '', CODEX_PANE_VERIFY_THREAD: thread || '',
      CODEX_PANE_CHECK_SAMPLE_THREAD: thread || '', ...extra}, timeout);
  assert.match(out, /test result: ok\. 1 passed; 0 failed; 0 ignored/, '指定检查未执行或执行数量异常');
}
function live(id, name, test, needsSample = false, needsDesktop = true) {
  return check(id, name, '当前检出的生产 Rust 入口 / 实机只读', () => {
    requireTest(rust, 'Rust 主回归未成功完成');
    if (needsSample) requireTest(thread, '缺少合适的只读样本');
    if (needsDesktop) requireTest(codex, 'Codex Desktop 未运行或未识别');
    ignored(id, test);
  });
}
live('catalog', '真实对话目录、归档标记和历史活动读取', 'source::tests::live_post_update_catalog_sample', true, false);
live('metrics', '真实对话统计及预览正文读取', 'metrics::tests::live_post_update_usage_and_preview', true, false);
live('logs', 'Codex 桌面日志定位', 'desktop_logs::tests::live_desktop_log_source');
live('server', 'app-server 与辅助进程区分', 'desktop_logs::windows::tests::live_desktop_app_server_role');
const mcp = live('mcp-catalog', 'MCP 工具目录和请求参数兼容', 'codex_app_mcp::tests::live_app_tool_catalog_matches_action_arguments');
const quota = live('mcp-quota', 'MCP 实际只读额度调用', 'codex_app_mcp::tests::reads_live_usage_limits_over_mcp', true);
live('alignment', '实机 Codex 聊天列表视口读取', 'chat_list_align::windows::tests::live_codex_chat_list_physical_viewport');

for (const [id, label, tests] of [
  ['lists', '动态区、目录、搜索、选择、预览和设置逻辑', ['frontend', 'dynamic', 'metadata-refresh', 'recent-header']],
  ['speed', '速度、Σ、底栏和提示', ['request-speed', 'status-tip']],
  ['usage', '用量计价、额度历史与弹窗逻辑', ['usage', 'usage-preload']],
  ['radar', '雷达、社区评分和刷新逻辑', ['codex-radar', 'codex-radar-refresh', 'codex-radar-ratings', 'radar-dismiss']],
  ['guard', '日用端口与隔离目标保护', ['pane-test-safety']],
]) {
  check(id, label, '当前检出 / Node 合成场景', () => {
    for (const test of tests) command(id + '-' + test, process.execPath, ['tests/' + test + '.mjs']);
  });
}
check('webview', '项目布局、树、菜单、搜索和窗口按钮', '守卫独立 WebView / 生产前端与隔离 IPC', () => {
  requireTest(existsSync(manifest), '缺少独立实例清单');
  const target = JSON.parse(readFileSync(manifest, 'utf8'));
  assert.ok(Number.isInteger(target.pid) && target.pid > 0, '独立清单中的 PID 无效');
  assert.ok(Number.isInteger(target.port) && target.port >= 1024 && target.port <= 65535 && target.port !== 18882,
    '独立清单中的端口无效或指向日用 Pane');
  const active = powershell('webview-process', String.raw`
$p=Get-Process -Id ([int]$env:PANE_CHECK_TEST_PID) -ErrorAction SilentlyContinue
if($p){$p.Path}
`, {PANE_CHECK_TEST_PID: String(target.pid)}).trim();
  requireTest(active, '清单中的独立 Pane 已停止。启动独立实例后重跑。');
  assert.ok(samePath(active, target.executable), '独立清单中的进程路径不匹配');
  command('webview-target', process.execPath, ['--input-type=module', '-e', "import './tests/pane-test-target.mjs';"]);
  const assertions = JSON.parse(command('webview-layout', process.execPath, ['tests/project-layout.mjs']).trim());
  assert.ok(assertions.length > 0, '独立布局未执行有效断言');
  return assertions.length + ' 条断言';
});

check('cli', '安装 CLI 对话挂载、幂等和跨项目拒绝', '真实安装 CLI / 新建的合成数据目录', () => {
  requireTest(installed, '没有可识别的安装目录');
  const cli = join(dirname(installed.path), 'CodexChatPaneCli.exe');
  requireTest(existsSync(cli), '安装 CLI 缺失');
  const fixture = join(runtime, 'test-pane', 'chat-tree-fixture-' + randomUUID().replaceAll('-', ''));
  command('cli-seed', process.execPath, ['tests/chat-tree-api.mjs', '--seed', fixture]);
  const attach = (label, parentId, chatIds, status) => {
    const child = spawnSync(cli, [], {cwd: root, env: {...env, CODEX_HOME: fixture}, windowsHide: true,
      input: JSON.stringify({version: 1, action: 'chat.attach', params: {parentId, chatIds}}), encoding: 'utf8', timeout: 15_000});
    writeFileSync(join(run, 'cli-' + label + '.log'), (child.stdout || '') + (child.stderr || ''));
    assert.equal(child.status, status, 'CLI 退出码异常，见 cli-' + label + '.log');
    return JSON.parse(child.stdout);
  };
  assert.deepEqual(attach('attach', 'discussion', ['issue'], 0),
    {version: 1, ok: true, result: {parentId: 'discussion', changed: ['issue'], unchanged: []}});
  assert.deepEqual(attach('readback', 'discussion', ['issue'], 0).result.unchanged, ['issue']);
  assert.equal(attach('reject', 'discussion', ['foreign'], 1).error.code, 'different_project');
});

check('archive', 'MCP 真实归档往返', '真实专用测试对话 / 状态回读与恢复', () => {
  const target = options.get('--archive-fixture');
  requireTest(target, '默认只读，未指定已归档的专用测试对话');
  requireTest(running && rust && mcp && quota, '版本核验和 MCP 只读检查必须先通过');
  const before = inventory('archive');
  assert.deepEqual(before.desktop, current.desktop, '检查期间 Codex 进程已变化');
  ignored('archive', 'codex_app_mcp::tests::restores_archived_thread_over_external_mcp', {CODEX_PANE_ARCHIVE_FIXTURE: target}, 0);
});

for (const [id, label, reason] of [
  ['writes', 'MCP 真实重命名、Pin、项目迁移、删除', '工具目录检查不能代替写入后的真实回读'],
  ['native', '真实导航、新建、托盘、拖伸和混合 DPI', '这一行需要实体桌面或相应硬件验收'],
  ['external', '模型外部评分、额度重置和定价真实变化', '未验证外部数据更新或真实额度重置'],
]) {
  check(id, label, '需要另行验证', () => { throw new Untested(reason); });
}
check('stability', '检查期间运行版本未切换', '二次核对进程、路径、启动时间和安装包哈希', () => {
  requireTest(running && codex, '起始运行版本尚未核实');
  const after = inventory('stability');
  assert.deepEqual(after.desktop, current.desktop, '检查期间 Codex 进程已变化');
  const pane = matchesPane(after);
  assert.equal(pane.length, 1);
  for (const key of ['pid', 'start', 'path']) assert.equal(pane[0][key], installed[key], '检查期间 Pane 进程已变化');
  assert.ok(pane[0].responding, '检查结束时 Pane 不响应');
  for (const file of installed.files) assert.equal(hash(file.file), file.installed, '检查期间 Pane / CLI 安装文件已变化');
});

const counts = Object.fromEntries(['实测通过', '失败', '未测'].map(status => [status, results.filter(row => row.status === status).length]));
const verdict = counts['失败'] ? '失败' : counts['未测'] ? '未测' : '实测通过';
const clean = value => String(value || '').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
const report = {verdict, version, counts, codex: current?.desktop || [], installedPane: installed, results, baselineChanges};
writeFileSync(join(run, 'report.json'), JSON.stringify(report, null, 2));
writeFileSync(join(run, 'report.md'), [
  '# Codex 更新后自查', '',
  '**' + verdict + '** · ' + Object.entries(counts).map(([name, count]) => name + ' ' + count).join(' / '), '',
  '检出版本 ' + version + '。安装哈希证明与本地对照产物一致。源码测试、隔离验证和实机只读探测按表中的方法记录。', '',
  '| 检查项 | 结果 | 方法 | 证据或原因 |',
  '| --- | --- | --- | --- |',
  ...results.map(row => '| ' + [row.name, row.status, row.method,
    [clean(row.detail), ...row.logs.map(file => '[' + file + '](' + file + ')')].filter(Boolean).join(' · ')].join(' | ') + ' |'),
  ...(baselineChanges.length ? ['', '## 相对上次的数据结构变化', '', ...baselineChanges.map(change => '- ' + change)] : []), '',
].join('\n'));
console.log('\n' + verdict + ' · ' + JSON.stringify(counts));
console.log(join(run, 'report.md'));
process.exitCode = counts['失败'] ? 1 : counts['未测'] ? 2 : 0;
