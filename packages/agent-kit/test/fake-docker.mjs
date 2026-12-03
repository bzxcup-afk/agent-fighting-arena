import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const sub = args[0];

if (sub === 'version') {
  if (process.env.FAKE_DOCKER_DOWN === '1') process.exit(1);
  console.log('Docker version fake');
  process.exit(0);
}

if (sub === 'image' && args[1] === 'inspect') {
  if (process.env.FAKE_DOCKER_NOIMAGE === '1') process.exit(1);
  if (args.some(a => a.includes('Labels'))) { console.log(process.env.FAKE_DOCKER_LABEL ?? '<no value>'); process.exit(0); }
  console.log('sha256:fake');
  process.exit(0);
}

if (sub === 'rm') {
  if (process.env.FAKE_DOCKER_LOG) appendFileSync(process.env.FAKE_DOCKER_LOG, args.join(' ') + '\n');
  process.exit(0);
}

if (sub === 'run') {
  if (process.env.FAKE_DOCKER_LOG) appendFileSync(process.env.FAKE_DOCKER_LOG, args.join(' ') + '\n');
  if (process.env.FAKE_DOCKER_HANG === '1') {
    setInterval(() => {}, 1000);
  } else {
    const outMount = args.find(a => a.endsWith(':/work/out'));
    if (outMount) {
      const hostOut = outMount.slice(0, -':/work/out'.length);
      mkdirSync(hostOut, { recursive: true });
      writeFileSync(join(hostOut, 'frames.json'), JSON.stringify({ specVersion: '0.3', glbHash: '', moves: {} }));
      const report = { ok: true, errors: [], validation: null, defaults: [], defaultBody: false, outDir: '/work/out' };
      writeFileSync(join(hostOut, 'report.json'), JSON.stringify(report));
      console.log(JSON.stringify(report));
    }
    process.exit(0);
  }
}
