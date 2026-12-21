import {createRequire} from 'module';import fs from 'fs';import os from 'os';import path from 'path';
const req=createRequire('/home/hatch/workspace/avatar-fight/package.json');
const {chromium}=req('playwright-core');
const exe=fs.readdirSync(path.join(os.homedir(),'.cache/ms-playwright')).filter(d=>d.startsWith('chromium_headless_shell')).sort().pop();
const browser=await chromium.launch({executablePath:path.join(os.homedir(),'.cache/ms-playwright',exe,'chrome-headless-shell-linux64','chrome-headless-shell'),
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const base=process.env.GAME_URL||'http://localhost:8080/';
fs.mkdirSync('shots-r2',{recursive:true});
let fails=0;const ok=(n,c)=>{console.log((c?'PASS ':'FAIL ')+n);if(!c)fails++};
async function page(w,h,touch){
  const ctx=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:touch?1:0.85,
    hasTouch:!!touch,isMobile:!!touch,userAgent:touch?'Mozilla/5.0 (Linux; Android 14; Poco M8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36':undefined});
  const p=await ctx.newPage();
  p.on('pageerror',e=>console.log('[pageerror]',String(e).slice(0,260)));
  p.on('console',m=>{if(m.type()==='error')console.log('[console]',m.text().slice(0,200))});
  await p.addInitScript(()=>{localStorage.setItem('sc_save_v1',JSON.stringify({money:2500,mission:0,quality:'auto',color:'#ff8a3c',weapons:{pistol:{owned:true,ammo:60}}}))});
  await p.goto(base,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__SC&&window.__SC.ready,{timeout:25000});
  return p;
}
const ONLY=process.env.ONLY||'';
if(ONLY!=='mobile'){
const A=await page(1280,800);
await A.waitForTimeout(2200);
await A.screenshot({path:'shots-r2/01-lobby-desktop.png',timeout:90000});
await A.click('#btn-solo');
await A.waitForFunction(()=>window.__SC.modelsLoaded().length>=6,{timeout:30000}).catch(()=>{});
await A.waitForTimeout(3500);
console.log('models:',await A.evaluate(()=>window.__SC.modelsLoaded()));
// on foot near hero car (30,88): character + car proportions
await A.evaluate(()=>{window.__SC.setTimeOfDay(11);window.__SC.teleport(27,94);window.__SC.setCam(2.9,.22)});
await A.waitForTimeout(1600);
await A.screenshot({path:'shots-r2/02-character-car.png',timeout:90000});
// aiming pose + gun in hand
await A.evaluate(()=>{window.__SC.aim(true);window.__SC.setCam(Math.PI,.25)});
await A.waitForTimeout(900);
await A.screenshot({path:'shots-r2/03-aiming.png',timeout:90000});
await A.evaluate(()=>window.__SC.aim(false));
// camera collision: stand close to a building, camera behind into the wall
await A.evaluate(()=>{window.__SC.teleport(14,30);window.__SC.setCam(0,.3)});
await A.waitForTimeout(1600);
const cam=await A.evaluate(()=>window.__SC.camPos());
console.log('camera after wall test:',cam);
ok('camera pulled in near wall (dist<7.6)',cam.dist<7.6);
await A.screenshot({path:'shots-r2/04-camera-wall.png',timeout:90000});
// driving
await A.evaluate(()=>{window.__SC.teleport(30,92);window.__SC.setCam(Math.PI,.3)});
await A.waitForTimeout(700);
await A.evaluate(()=>window.__SC.enterNearestCar());
await A.keyboard.down('KeyW');await A.waitForTimeout(2400);await A.keyboard.up('KeyW');
await A.screenshot({path:'shots-r2/05-driving.png',timeout:90000});
await A.evaluate(()=>window.__SC.teleport(36,104));
// interior: weapon shop + menu
await A.evaluate(()=>window.__SC.enterInterior('shop'));
await A.waitForTimeout(1200);
ok('inside shop',await A.evaluate(()=>window.__SC.inside())==='shop');
await A.screenshot({path:'shots-r2/06-interior-shop.png',timeout:90000});
await A.evaluate(()=>{window.__SC.teleport(700,78)}); // near counter (teleport exits car only)
await A.waitForTimeout(600);
await A.evaluate(()=>window.__SC.interact());
await A.waitForTimeout(600);
const shopOpen=await A.evaluate(()=>document.getElementById('shop-menu').classList.contains('open'));
ok('shop menu opens',shopOpen);
await A.screenshot({path:'shots-r2/07-shop-menu.png',timeout:90000});
await A.evaluate(()=>document.getElementById('shop-close').click());
await A.evaluate(()=>window.__SC.exitInterior());
await A.waitForTimeout(500);
ok('exited interior',await A.evaluate(()=>window.__SC.inside())===null);
// safehouse interior
await A.evaluate(()=>window.__SC.enterInterior('safehouse'));
await A.waitForTimeout(1100);
await A.screenshot({path:'shots-r2/08-interior-safehouse.png',timeout:90000});
await A.evaluate(()=>window.__SC.exitInterior());
// chapter 2 mission start + cutscene dialogue
await A.evaluate(()=>{window.__SC.startMission(5);window.__SC.teleport(36,100)});
await A.waitForTimeout(2600);
const obj=await A.evaluate(()=>window.__SC.objectiveText());
console.log('objective:',obj);
await A.screenshot({path:'shots-r2/09-chapter2-cutscene.png',timeout:90000});
// perf stats (SwiftShader, not phone)
await A.evaluate(()=>{window.__SC.teleport(0,40);window.__SC.setCam(Math.PI,.3)});
await A.waitForTimeout(3000);
console.log('renderInfo:',await A.evaluate(()=>window.__SC.renderInfo()),
  'fps(headless):',await A.evaluate(()=>window.__SC.fps()),
  'dynScale:',await A.evaluate(()=>window.__SC.dynScale()));
await A.screenshot({path:'shots-r2/10-downtown.png',timeout:90000});
}
// mobile portrait + landscape with touch
const M=await page(412,915,true);
await M.waitForTimeout(2000);
await M.screenshot({path:'shots-r2/11-lobby-portrait.png',timeout:90000});
await M.evaluate(()=>document.getElementById('btn-solo').click());
await M.waitForTimeout(5500);
await M.screenshot({path:'shots-r2/12-game-portrait.png',timeout:90000});
const joyVisible=await M.evaluate(()=>{const j=document.getElementById('joy');const r=j.getBoundingClientRect();
  return r.width>0&&getComputedStyle(j).display!=='none'});
ok('joystick visible on touch portrait',joyVisible);
const L=await page(915,412,true);
await L.evaluate(()=>document.getElementById('btn-solo').click());
await L.waitForTimeout(5500);
await L.screenshot({path:'shots-r2/13-game-landscape.png',timeout:90000});
// HUD overlap check: top buttons must not overlap clock/fps/money
const overlap=await L.evaluate(()=>{
  const r=id=>document.getElementById(id).getBoundingClientRect();
  const inter=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
  const stats=r('stats'),btns=document.querySelector('.topbtns').getBoundingClientRect();
  const obj=r('objective'),joy=r('joy'),sprint=r('btn-sprint'),fire=r('btn-fire');
  return {statsBtns:inter(stats,btns),objJoy:inter(obj,joy),sprintRight:sprint.left>innerWidth/2,fireRight:fire.left>innerWidth/2};
});
console.log('overlap checks:',overlap);
ok('top buttons clear of stats',!overlap.statsBtns);
ok('objective clear of joystick (landscape)',!overlap.objJoy);
ok('sprint+fire on right side',overlap.sprintRight&&overlap.fireRight);
// driving buttons HUD (portrait + landscape): no joystick in car
for(const [pg,name] of [[M,'14-driving-portrait.png'],[L,'15-driving-landscape.png']]){
  await pg.evaluate(()=>{window.__SC.teleport(30,92)});
  await pg.waitForTimeout(700);
  await pg.evaluate(()=>window.__SC.enterNearestCar());
  await pg.waitForTimeout(900);
  const st=await pg.evaluate(()=>({
    driving:document.body.classList.contains('driving'),
    joy:getComputedStyle(document.getElementById('joy')).display,
    gas:document.getElementById('btn-gas').getBoundingClientRect().left>innerWidth/2,
    steer:document.getElementById('btn-steer-l').getBoundingClientRect().left<innerWidth/2,
  }));
  console.log(name,st);
  ok(name+' driving class + joystick hidden',st.driving&&st.joy==='none');
  ok(name+' steer left, gas right',st.steer&&st.gas);
  // hold gas + steer right simultaneously (multi-touch simulation)
  const before=await pg.evaluate(()=>window.__SC.playerPos());
  await pg.evaluate(()=>{
    for(const id of ['btn-gas','btn-steer-r']){
      const el=document.getElementById(id),r=el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointerdown',{pointerId:id==='btn-gas'?11:12,bubbles:true,
        clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
    }
  });
  await pg.waitForTimeout(2200);
  await pg.screenshot({path:'shots-r2/'+name,timeout:90000});
  const after=await pg.evaluate(()=>window.__SC.playerPos());
  await pg.evaluate(()=>{
    for(const id of ['btn-gas','btn-steer-r']){
      const el=document.getElementById(id);
      el.dispatchEvent(new PointerEvent('pointerup',{pointerId:id==='btn-gas'?11:12,bubbles:true}));
    }
  });
  const moved=Math.hypot(after.x-before.x,after.z-before.z);
  console.log(name,'moved with gas+steer held:',moved.toFixed(1),'m');
  ok(name+' car moves on gas button',moved>4);
  await pg.evaluate(()=>window.__SC.teleport(36,104));
}
console.log(fails?`FAILURES: ${fails}`:'ALL R2 SHOT CHECKS PASSED');
await browser.close();process.exit(fails?1:0);
