// 把本机的花园内容（一封信和几段回忆）传到联机服务器。内容文件只放在本机，不进仓库。
// 用法：GARDEN_ADMIN_TOKEN=口令 npm run garden:upload -- 内容文件.json [服务器地址]
// 内容文件的格式：{ "letter": "信的正文，空一行分段", "memories": [{ "title": "标题", "text": "正文", "image": "可选的图片地址" }] }
import { readFile } from 'node:fs/promises';

const [file, origin = 'https://crisply2404-presence.tcoinsm.workers.dev'] = process.argv.slice(2);
const token = process.env.GARDEN_ADMIN_TOKEN;
if (!file || !token) {
  console.error('Usage: GARDEN_ADMIN_TOKEN=... npm run garden:upload -- garden.json [presence origin]');
  process.exit(1);
}
const body = await readFile(file, 'utf8');
JSON.parse(body);
const response = await fetch(new URL('/garden/content', origin), {
  method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body,
});
console.log(response.status, await response.text());
if (!response.ok) process.exit(1);
