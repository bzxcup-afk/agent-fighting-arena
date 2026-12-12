import { Engine, Scene } from '@babylonjs/core';
import { ArenaRenderer, FixedStep, loadFighterAsset, movePhase } from '@arena/render';
import { createWorld, LATEST_RULES, NEUTRAL, startMove, step } from '@arena/sim';
import { validateFx, type MovesFile, type Slot } from '@arena/spec';
import { createFxTemplate, FX_TEMPLATE_STYLES, type FxTemplateStyle } from '../../../packages/agent-kit/src/fx-template-data';
import { fighterIndex, loadFighter, type LoadedFighter } from './load';
import { loadArenaStage } from './scenery';
import { prefersReducedMotion } from './stage-catalog';
import { language } from './i18n';

const tr = (zh: string, en: string) => language === 'zh' ? zh : en;

/** 仅开发服务器启用。使用标准角色的副本和真实模拟步，预览不写入角色包。 */
export async function startImpactLab(q: URLSearchParams) {
  const bar = document.createElement('section');
  bar.id = 'impact-lab';
  document.body.append(bar);
  for (const id of ['hud', 'banner', 'help', 'seed']) document.getElementById(id)!.hidden = true;
  const choose = (key: string, label: string, values: string[], names: string[]) => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', label);
    values.forEach((value, i) => select.add(new Option(names[i], value)));
    if (values.includes(q.get(key) ?? '')) select.value = q.get(key)!;
    select.onchange = () => {
      const url = new URL(location.href);
      url.searchParams.set(key, select.value);
      location.assign(url);
    };
    bar.append(select);
    return select.value;
  };
  const id = choose('fighter', tr('角色','Fighter'), ['iron-tide','brass-ram'], [tr('铁潮','Iron Tide'),tr('铜羊','Brass Ram')]);
  const style = choose('style', tr('风格','Style'), ['original', ...FX_TEMPLATE_STYLES],
    [tr('原版','Original'),tr('雷霆','Thunder'),tr('炽焰','Flame'),tr('机巧','Machine'),tr('拳风','Wind')]);
  const slot = choose('move', tr('招式','Move'), ['5H',id === 'iron-tide' ? '5SP' : '6SP','super'],
    [tr('重拳','Heavy'),tr('突进','Rush'),tr('超杀','Super')]) as Slot;
  const result = choose('result',tr('交锋','Contact'),['hit','block','miss','counter'],
    [tr('命中','Hit'),tr('防御','Block'),tr('落空','Miss'),tr('打康','Counter')]);
  const stage = choose('stage',tr('场景','Stage'),['sakura-peak','lantern-quay'],[tr('樱雪峰','Sakura Peak'),tr('照水灯市','Lantern Quay')]);
  const low = choose('fx',tr('画质','Quality'),['full','low'],[tr('高画质','High'),tr('低画质','Low')]) === 'low';
  const index = await fighterIndex();
  const [a,b] = await Promise.all([id, id === 'iron-tide' ? 'brass-ram' : 'iron-tide'].map(key => loadFighter(index.find(f => f.id === key)!))) as [LoadedFighter, LoadedFighter];
  const moves = await (await fetch('/fighters/'+id+'/moves.json')).json() as MovesFile;
  const fx = style === 'original' ? a.fx : validateFx(createFxTemplate(style as FxTemplateStyle, moves), moves).fx;
  if (style !== 'original' && !fx) throw new Error(tr('模板校验失败','Invalid template'));
  const engine = new Engine(document.getElementById('view') as HTMLCanvasElement, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const [p1,p2,back] = await Promise.all([loadFighterAsset(scene,a.glbUrl),loadFighterAsset(scene,b.glbUrl),loadArenaStage(scene,stage)]);
  const r = new ArenaRenderer(scene,[p1,p2],{ ...back, fx: [fx,b.fx], fxLow: low, reducedMotion: prefersReducedMotion() });
  // 用最远可命中距离的内侧做展示，长突进不会和靶子重叠。
  const defense = result === 'block' ? {dir:6, buttons:0} : NEUTRAL;
  let startX = 3100;
  if (result !== 'miss') {
    for (let x = 2100; x >= 300; x -= 50) {
      const probe = createWorld(a.def,b.def,{rules:LATEST_RULES,startX:x});
      startMove(probe.fighters[0],slot);
      while (probe.fighters[0].mode === 'attack' && probe.frame < 100 && !probe.fighters[0].contact) {
        step(probe,[NEUTRAL,defense]);
      }
      if (probe.fighters[0].contact) { startX = Math.max(300,x-75); break; }
    }
  }
  const init = () => {
    const w = createWorld(a.def,b.def,{ rules: LATEST_RULES, startX });
    startMove(w.fighters[0],slot);
    r.reset(w);
    r.onStep(w);
    return w;
  };
  let w = init(), paused = false;
  const button = (name: string, action: () => void) => {
    const btn = document.createElement('button');
    btn.textContent = name;
    btn.onclick = action;
    bar.append(btn);
    return btn;
  };
  const play = button('', () => { paused = !paused; });
  let contact = '';
  const one = () => {
    if (!w.frame) contact = '';
    const f = w.fighters[0];
    if (result === 'counter' && f.mode === 'attack' && f.mf === f.def.moves[slot]!.startup) startMove(w.fighters[1],'5H');
    step(w,[NEUTRAL,defense]);
    r.onStep(w);
    const event = w.events.find(e => e.type === 'hit' || e.type === 'block');
    if (event) {
      contact = event.type === 'hit' && event.counter ? 'counter' : event.type;
      if (q.get('hold') === '1') paused = true;
    }
  };
  button(tr('单步','Step'), () => { paused = true; one(); });
  button(tr('重播','Restart'), () => { w = init(); paused = false; });
  button(tr('判定','Boxes'), () => { r.debug = !r.debug; });
  const status = document.createElement('output');
  bar.append(status);
  const clock = new FixedStep();
  let last = performance.now();
  window.addEventListener('resize', () => engine.resize());
  engine.runRenderLoop(() => {
    const now = performance.now(), dt = paused ? 0 : now-last;
    last = now;
    const { steps } = clock.advance(dt);
    for (let i=0;i<steps && !paused;i++) {
      if (w.frame >= 105) w = init();
      else one();
    }
    play.textContent = paused ? tr('播放','Play') : tr('暂停','Pause');
    const phase = movePhase(w.fighters[0]);
    status.textContent = 'F'+w.frame+' · '+(phase ?? '—')+' · '+(contact || '—');
    r.render(w,null,1,dt/1000);
    scene.render();
  });
}
