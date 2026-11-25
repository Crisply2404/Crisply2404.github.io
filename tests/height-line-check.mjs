import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const url = process.env.SITE_URL ?? 'http://localhost:5175';
const browser = await chromium.launch({ channel: 'chrome', headless: true, downloadsPath: '.work/downloads' });
const errors = [];
const jumper = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const viewer = await browser.newPage({ viewport: { width: 1280, height: 800 } });
for (const page of [jumper, viewer]) {
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/tests/game.html`);
  await page.waitForFunction(() => window.game?.player.grounded);
}
const remoteLine = () => {
  const [remote] = window.game.remoteAvatars.values();
  return remote && { y: remote.object.position.y, shown: remote.object.getObjectByName('HeightLineDashes').visible };
};
await viewer.waitForFunction(() => window.game.remoteAvatars.size === 1);
await viewer.waitForFunction(() => Math.abs([...window.game.remoteAvatars.values()][0].object.position.y - 40) < 0.5);
assert.equal((await viewer.evaluate(remoteLine)).shown, false, 'A grounded visitor ball must not show its height line');
await jumper.keyboard.down(' ');
await viewer.waitForFunction(() => {
  const [remote] = window.game.remoteAvatars.values();
  return remote.object.position.y > 90 && remote.object.getObjectByName('HeightLineDashes').visible;
});
const airborne = await viewer.evaluate(remoteLine);
await jumper.keyboard.up(' ');
await jumper.waitForFunction(() => window.game.player.grounded);
await viewer.waitForFunction(() => {
  const [remote] = window.game.remoteAvatars.values();
  return Math.abs(remote.object.position.y - 40) < 0.5 && !remote.object.getObjectByName('HeightLineDashes').visible;
});
assert.deepEqual(errors, []);
await browser.close();
console.log(JSON.stringify({ airborne }));
console.log('访客球起跳时显示高度线、回到地面后隐藏的双浏览器检查通过。');
