// 测试用假 Blender：先打印杂项输出，再按协议应答。op=exec 的 code 是 JS 字符串：
//   'print:<文本>' → stdout 返回文本；'throw:<消息>' → error；'hang' → 永不应答；'crash' → 进程退出；'noise' → 先打印无前缀的杂项行再应答
import { createInterface } from 'node:readline';

const send = o => process.stdout.write('ARENA_RPC ' + JSON.stringify(o) + '\n');
process.stdout.write('Blender 4.5.10 (fake)\nsome warning line\n');
send({ id: 0, ok: true, ready: true });
let state = 0;
createInterface({ input: process.stdin }).on('line', line => {
  const r = JSON.parse(line);
  if (r.op === 'reset' || r.op === 'load') { state = 0; return send({ id: r.id, ok: true, stdout: '', error: null }); }
  if (r.op === 'render') return send({ id: r.id, ok: true, stdout: '', error: null, data: { path: r.path } });
  const code = String(r.code);
  if (code === 'hang') return;
  if (code === 'crash') process.exit(3);
  if (code === 'noise') process.stdout.write('stray line without prefix\n');
  if (code === 'badrpc') process.stdout.write('ARENA_RPC this is not json\n');
  if (code === 'glued') process.stdout.write('Saved: something without newline');
  if (code === 'inc') { state++; return send({ id: r.id, ok: true, stdout: String(state), error: null }); }
  if (code.startsWith('throw:')) return send({ id: r.id, ok: false, stdout: '', error: code.slice(6) });
  send({ id: r.id, ok: true, stdout: code.startsWith('print:') ? code.slice(6) : '', error: null });
});
