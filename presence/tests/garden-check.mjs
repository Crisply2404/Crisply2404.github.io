// 秘密花园：没走进花园的连接拿不到东西；按钥匙门、井房、往下掉、花园地面的顺序报过位置的连接拿得到信、回忆和留言本。
// 需要本机先运行 `npm start`，并在 presence/.dev.vars 里写 GARDEN_ADMIN_TOKEN（这个文件不进仓库）。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import WebSocket from 'ws';

const service = process.env.PRESENCE_URL ?? 'ws://localhost:8788/lobby';
const http = service.replace(/^ws/, 'http').replace(/\/lobby$/, '');
const origin = process.env.SITE_ORIGIN ?? 'http://localhost:5174';
const token = process.env.GARDEN_ADMIN_TOKEN ?? (await readFile(new URL('../.dev.vars', import.meta.url), 'utf8').catch(() => ''))
  .match(/GARDEN_ADMIN_TOKEN=(.+)/)?.[1]?.trim();
assert.ok(token, 'GARDEN_ADMIN_TOKEN must be set in the environment or presence/.dev.vars');

async function connect() {
  const socket = new WebSocket(service, { origin });
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(String(data))));
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'join', id: randomUUID() }));
  return { socket, messages };
}
async function until(predicate) {
  const timeout = performance.now() + 5000;
  while (!predicate()) {
    if (performance.now() >= timeout) throw new Error('Garden condition timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const send = (peer, x, y, z) => peer.socket.send(JSON.stringify({ type: 'state', avatar: { x, y, z, vx: 0, vy: 0, vz: 0 } }));

const content = { letter: 'Test letter.', memories: [{ title: 'Test', text: 'A memory.' }] };
assert.equal((await fetch(`${http}/garden/content`, { method: 'PUT', body: JSON.stringify(content) })).status, 401);
const upload = await fetch(`${http}/garden/content`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(content) });
assert.equal(upload.status, 200);

const stranger = await connect();
await until(() => stranger.messages.some((message) => message.type === 'snapshot'));
assert.ok(stranger.messages.find((message) => message.type === 'snapshot').features.includes('garden'));
send(stranger, 2400, -1559.98, -120);
await wait(150);
stranger.socket.send(JSON.stringify({ type: 'garden-open' }));
await until(() => stranger.messages.some((message) => message.type === 'garden-closed'));

const visitor = await connect();
await until(() => visitor.messages.some((message) => message.type === 'snapshot'));
send(visitor, 0, 40.02, -1250); await wait(120);
send(visitor, 2400, 40.02, 60); await wait(120);
for (let step = 1; step <= 8; step += 1) { send(visitor, 2400, 40.02 - step * 190, -120); await wait(120); }
send(visitor, 2400, -1559.98, -120); await wait(120);
visitor.socket.send(JSON.stringify({ type: 'garden-open' }));
await until(() => visitor.messages.some((message) => message.type === 'garden'));
assert.deepEqual(visitor.messages.find((message) => message.type === 'garden').content, content);
visitor.socket.send(JSON.stringify({ type: 'guestbook', text: 'Hello from the test.' }));
await until(() => visitor.messages.some((message) => message.type === 'guestbook-entry' && message.entry.text === 'Hello from the test.'));
assert.ok(!stranger.messages.some((message) => message.type === 'guestbook-entry'));

for (const peer of [stranger, visitor]) { const closing = once(peer.socket, 'close'); peer.socket.close(); await closing; }
console.log('Garden check passed');
