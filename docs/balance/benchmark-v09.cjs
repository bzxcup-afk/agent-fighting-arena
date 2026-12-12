const {chromium}=require('../../packages/agent-kit/node_modules/playwright-core');
(async()=>{
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
const p=await b.newPage({viewport:{width:1920,height:1080}});
await p.routeWebSocket('**/*',s=>{});
p.on('pageerror',e=>console.log('ERROR',e.message));
await p.goto((process.argv[2] ?? 'http://127.0.0.1:5284')+'/?mode=replay&campaign=s5-trial&v=13&match=6&lang=zh');
await p.waitForFunction(()=>window.__arena?.renderer!=null,null,{timeout:15000});
console.log(await p.evaluate(()=>{
const {renderer:r,player, status}=window.__arena;
const engine=r.scene.getEngine();
const counts=()=>[r.scene.meshes.length,r.scene.materials.length,r.scene.particleSystems.length,r.scene.lights.length];
player.seekWithEffects(738,r);r.render(player.w,null,1,0); const before=counts();
for(let i=0;i<20;i++){player.seekWithEffects(738,r);r.render(player.w,null,1,0)}
return [navigator.userAgent,engine.getGlInfo(),status(),before,counts()];
}));
await p.waitForTimeout(3000);
for(let i=0;i<3;i++){
console.log('pass',i,await p.evaluate(async()=>{
const {renderer:r,player}=window.__arena;
player.seekWithEffects(500,r);
let frames=[],start=performance.now(),last=start;
while(last-start<60000){
await new Promise(requestAnimationFrame);
const now=performance.now();frames.push(now-last);last=now;
if(player.pos>910)player.seekWithEffects(500,r);
if(player.stepForward())r.onStep(player.w,true);
}
frames.sort((a,b)=>a-b);
return [frames.length,frames[Math.floor(frames.length*.5)],frames[Math.floor(frames.length*.95)]];
}));
}
}finally{await b.close()}
})();
