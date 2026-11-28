import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const mode = process.env.FAKE_HOST_MODE ?? 'ok';

if (mode === 'crash') process.exit(2);

if (mode === 'hang') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  if (process.env.FAKE_HOST_CHILD_PID && child.pid) {
    writeFileSync(process.env.FAKE_HOST_CHILD_PID, String(child.pid));
  }
  setInterval(() => {}, 1000);
} else {
  console.log(JSON.stringify({ type: 'tool_use', name: 'mcp__arena__arena_status' }));
  if (mode === 'bash') {
    console.log(JSON.stringify({ type: 'tool_use', name: 'Bash' }));
  }
  console.log(JSON.stringify({
    type: 'result',
    model: 'fake-model',
    total_cost_usd: 0.12,
    num_turns: 3,
    usage: { input_tokens: 100, output_tokens: 50 },
  }));
  process.exit(0);
}
