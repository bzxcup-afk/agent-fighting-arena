/** pnpm exec node docs/balance/record-v09-samples.mjs http://127.0.0.1:5284 <输出目录>
 * 依赖本机 Chrome、ffmpeg。逐帧录制画布，两个场景各一卷，无 UI 和声音。
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const { chromium } = createRequire(new URL('../../packages/agent-kit/package.json', import.meta.url))('playwright-core');
const [origin, out] = process.argv.slice(2);
if (!origin || !out) throw new Error('请提供开发服务器地址和输出目录');
mkdirSync(out, { recursive: true });
const rows = readFileSync(new URL('../specs/2026-12-12-v09-sample-report.md',import.meta.url),'utf8')
  .split(/\r?\n/).filter(line => line.includes('/own/') && /^\| \d+ \|/.test(line)).map(line => line.split('|').map(x => x.trim()));
if (rows.length !== 12) throw new Error('样本清单需含 12 项');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.routeWebSocket('**/*', () => {});
  for (const stage of ['sakura-peak', 'lantern-quay']) {
    const encoder = spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-framerate','60','-vcodec','mjpeg','-i','-',
      '-pix_fmt','yuv420p','-c:v','libx264','-crf','17','-movflags','+faststart',join(out,stage+'.mp4')],{stdio:['pipe','ignore','inherit']});
    const done = once(encoder,'close');
    try {
      for (const row of rows) {
        const [first,last] = row[8].split('–').map(Number);
        if (!Number.isInteger(first) || !(last>first)) throw new Error(row[8]);
        console.log(stage,row[1],row[2],row[4],first,last);
        await page.goto(origin+'/?mode=replay&campaign=s5-trial&v=13&match='+row[4]+'&stage='+stage);
        await page.waitForFunction(() => window.__arena?.renderer && window.__arena.status().verified);
        await page.evaluate(async first => {
          const { renderer:r,player:p } = window.__arena;
          r.scene.getEngine().stopRenderLoop();
          p.seekWithEffects(first,r);
          r.render(p.w,null,1,0);
          await r.scene.whenReadyAsync();
          r.scene.render();
        },first);
        for (let at=first;at<=last;at++) {
          const jpg = await page.evaluate(advance => {
            const {renderer:r,player:p}=window.__arena;
            if (advance && p.stepForward()) {
              r.onStep(p.w);
              r.render(p.w,null,1,1/60);
              r.scene.render();
            }
            return document.querySelector('#view').toDataURL('image/jpeg',.95).split(',')[1];
          },at!==first);
          if (!encoder.stdin.write(Buffer.from(jpg,'base64'))) await once(encoder.stdin,'drain');
        }
      }
    } finally { encoder.stdin.end(); }
    if ((await done)[0]) throw new Error('ffmpeg 编码失败');
  }
} finally { await browser.close(); }
