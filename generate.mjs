// Build a local 2026 report with the GitHub CLI account. No API token in the HTML.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const year = 2026;
const from = '2026-01-01T00:00:00Z';
const fetchedAt = new Date().toISOString();
if (fetchedAt < from) throw new Error('2026 年尚未开始。');
const to = fetchedAt.slice(0, 4) === '2026' ? fetchedAt : '2026-12-31T23:59:59Z';
const query = `
  query($from: DateTime!, $to: DateTime!) {
    viewer {
      login
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          weeks { contributionDays { date contributionCount } }
        }
      }
    }
  }`;

const raw = execFileSync('gh', [
  'api', 'graphql', '-f', 'query=' + query, '-f', 'from=' + from, '-f', 'to=' + to
], { encoding: 'utf8' });
const { data, errors } = JSON.parse(raw);
if (errors?.length || !data?.viewer) throw new Error('无法读取 GitHub 贡献日历。');

const { login, contributionsCollection } = data.viewer;
const days = contributionsCollection.contributionCalendar.weeks
  .flatMap(week => week.contributionDays)
  .filter(day => day.date.startsWith('2026-') && day.date <= to.slice(0, 10));
if (!days.length) throw new Error('未返回 2026 年的日历数据。');

const cal = days.map(({ date, contributionCount }, i) => {
  const expected = new Date(Date.UTC(year, 0, i + 1)).toISOString().slice(0, 10);
  if (date !== expected || !Number.isSafeInteger(contributionCount) || contributionCount < 0) {
    throw new Error('贡献日历缺失或无效，请检查 ' + expected);
  }
  return contributionCount;
});

const total = cal.reduce((sum, n) => sum + n, 0);
const report = { login, year, asOf: days.at(-1).date, fetchedAt, cal, total };
const template = readFileSync(new URL('index.html', import.meta.url), 'utf8');
const block = /<script id="data" type="application\/json">[\s\S]*?<\/script>/;
if (!block.test(template)) throw new Error('找不到模板中的 data 数据段。');
const json = JSON.stringify(report).replaceAll('<', '\\u003c');
const result = template.replace(block, () => '<script id="data" type="application/json">' + json + '</script>');
writeFileSync(new URL('report.html', import.meta.url), result);
console.log('已生成 report.html，统计至 ' + report.asOf + '。文件包含用户名和每日贡献数。');
