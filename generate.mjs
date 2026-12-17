// GitHub CLI handles authentication. The report only receives daily counts.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const year = 2026;
const openAfter = process.argv.includes('--open');
const output = new URL('report.html', import.meta.url);
const block = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/;
const query = `
  query($from: DateTime!, $to: DateTime!) {
    viewer {
      login
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount } }
        }
      }
    }
  }`;

function download() {
  const from = '2026-01-01T00:00:00Z';
  const fetchedAt = new Date().toISOString();
  if (fetchedAt < from) throw new Error('2026 年尚未开始。');
  const to = fetchedAt.slice(0, 4) === '2026' ? fetchedAt : '2026-12-31T23:59:59Z';
  let response;
  try {
    const raw = execFileSync('gh', [
      'api', 'graphql', '-f', 'query=' + query, '-f', 'from=' + from, '-f', 'to=' + to
    ], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
    response = JSON.parse(raw);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('未找到 GitHub CLI（gh）。');
    if (error.code === 'ETIMEDOUT') throw new Error('获取 GitHub 贡献日历超时。');
    throw new Error('无法获取贡献日历，请检查网络和 gh 登录状态。');
  }
  const viewer = response?.data?.viewer;
  const calendar = viewer?.contributionsCollection?.contributionCalendar;
  if (response?.errors?.length || !viewer?.login || !Array.isArray(calendar?.weeks)) {
    throw new Error('GitHub 未返回完整的贡献日历。');
  }
  const days = calendar.weeks.flatMap(week => week.contributionDays)
    .filter(day => day.date.startsWith('2026-') && day.date <= to.slice(0, 10));
  const asOf = to.slice(0, 10);
  if (days.at(-1)?.date !== asOf) throw new Error('贡献日历未覆盖至 ' + asOf + '。');
  const cal = days.map(({ date, contributionCount }, i) => {
    const expected = new Date(Date.UTC(year, 0, i + 1)).toISOString().slice(0, 10);
    if (date !== expected || !Number.isSafeInteger(contributionCount) || contributionCount < 0) {
      throw new Error('贡献日历缺失或无效，请检查 ' + expected);
    }
    return contributionCount;
  });
  const total = cal.reduce((sum, n) => sum + n, 0);
  if (total !== calendar.totalContributions) throw new Error('每日贡献之和与 GitHub 总数不一致。');
  return { login: viewer.login, year, asOf, fetchedAt, cal, total };
}

function save(report) {
  const template = readFileSync(new URL('index.html', import.meta.url), 'utf8');
  if (!block.test(template)) throw new Error('找不到模板中的 data 数据段。');
  const json = JSON.stringify(report).replaceAll('<', '\\u003c');
  const result = template.replace(block, () => '<script id="data" type="application/json">' + json + '</script>');
  // Write beside the destination so an interruption leaves the last good report intact.
  const temp = new URL('.report-' + randomUUID() + '.tmp', output);
  try {
    writeFileSync(temp, result, { flag: 'wx', mode: 0o600 });
    renameSync(temp, output);
  } finally {
    rmSync(temp, { force: true });
  }
}

function launch(cached) {
  const url = new URL(output);
  url.searchParams.set('open', Date.now());
  if (cached) url.searchParams.set('cached', '1');
  try {
    execFileSync('open', ['-u', url.href], { stdio: 'inherit' });
  } catch {
    throw new Error('无法自动打开，请直接打开同目录的 report.html。');
  }
}

function readSaved() {
  if (!existsSync(output)) return null;
  const oldData = readFileSync(output, 'utf8').match(block);
  const previous = oldData && JSON.parse(oldData[1]);
  if (!previous?.login || previous.demo || previous.year !== year || !Number.isFinite(Date.parse(previous.fetchedAt))) {
    throw new Error('已有 report.html 无法识别，请先改名保存。');
  }
  return previous;
}

function main() {
  console.log('正在读取 GitHub 2026 年贡献日历…');
  let report;
  try {
    report = download();
  } catch (error) {
    if (!openAfter || !readSaved()) throw error;
    console.warn(error.message + ' 正在打开上次成功保存的报告。');
    launch(true);
    return;
  }
  // Another launch may have finished while gh was running.
  const previous = readSaved();
  if (previous && previous.login.toLowerCase() !== report.login.toLowerCase()) {
    throw new Error('gh 当前账号与已有报告不一致。请检查账号，或先将原报告改名保存。');
  }
  if (!previous || Date.parse(previous.fetchedAt) <= Date.parse(report.fetchedAt)) {
    save(report);
    console.log('已更新 report.html，' + report.asOf + ' 累计 ' + report.total + ' 次贡献。');
  } else {
    console.log('保留本地更新时间较新的报告。');
  }
  if (openAfter) launch(false);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
