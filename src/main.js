import mqtt from 'mqtt';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
// ============ مدينة الظل — Shadow City ============
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const dist2=(x1,z1,x2,z2)=>{const dx=x2-x1,dz=z2-z1;return dx*dx+dz*dz};
const rand=(a,b)=>a+Math.random()*(b-a);
const pick=a=>a[Math.floor(Math.random()*a.length)];
let seed=1234567; const srand=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff};
const spick=a=>a[Math.floor(srand()*a.length)];

const SAVE_KEY='sc_save_v1';
let save={v:2,money:350,hp:100,armor:0,mission:0,weapons:{pistol:{owned:true,ammo:60}},collect:[],pos:null,name:'',color:'#ff8a3c',quality:'auto'};
try{const s=JSON.parse(localStorage.getItem(SAVE_KEY));if(s)save={...save,...s,v:2}}catch(e){} // v1 saves migrate: mission index continues into chapter 2
const persist=()=>{try{localStorage.setItem(SAVE_KEY,JSON.stringify(save))}catch(e){}};

// ---------- renderer / scene ----------
const canvas=$('c');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x87b8e8);
scene.fog=new THREE.Fog(0x87b8e8,180,720);
const camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,.1,1600);
const hemi=new THREE.HemisphereLight(0xcfe6ff,0x6a7a5a,.95);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff2d8,2.2);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-90;sun.shadow.camera.right=90;sun.shadow.camera.top=90;sun.shadow.camera.bottom=-90;sun.shadow.camera.far=500;sun.shadow.bias=-0.0006;
scene.add(sun);scene.add(sun.target);
const moon=new THREE.DirectionalLight(0x8fb0ff,.0);scene.add(moon);

let quality=save.quality||'auto', dynScale=.85, lastPR=0, shadowEvery=30;
function applyQuality(){
  const dpr=devicePixelRatio||1;let pr=1,shadows=true,shadowSize=1024,far=660;
  if(quality==='perf'){pr=Math.min(dpr,1);shadows=false;far=480;shadowEvery=9999}
  else if(quality==='balanced'){pr=Math.min(dpr,1.35);shadowSize=1024;far=600;shadowEvery=30}
  else if(quality==='beauty'){pr=Math.min(dpr,2);shadowSize=2048;far=820;shadowEvery=14}
  else if(quality==='ultra'){pr=Math.min(dpr,2.5);shadowSize=4096;far=1000;shadowEvery=2}
  else{pr=Math.min(dpr,1.5)*dynScale;shadowSize=1024;far=660;shadowEvery=30}
  if(Math.abs(pr-lastPR)>.01||renderer.domElement.width===0){
    lastPR=pr;renderer.setPixelRatio(pr);renderer.setSize(innerWidth,innerHeight);
  }
  renderer.shadowMap.enabled=shadows;sun.castShadow=shadows;
  if(sun.shadow.mapSize.x!==shadowSize){sun.shadow.mapSize.set(shadowSize,shadowSize);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}}
  scene.fog.far=far;camera.far=far+700;camera.updateProjectionMatrix();
  document.querySelectorAll('#quality-row .qbtn').forEach(b=>b.classList.toggle('sel',b.dataset.q===quality));
}
addEventListener('resize',applyQuality);

// ---------- world layout ----------
const CITY=360;            // half-size of built city
const ROAD_STEP=60, ROAD_W=14;
const roads=[];for(let v=-CITY;v<=CITY;v+=ROAD_STEP)roads.push(v);
const colliders=[];        // {x,z,hw,hd,h}
const collGrid=new Map();
function addCollider(x,z,hw,hd,h){const c={x,z,hw,hd,h:h||10};colliders.push(c);
  const key=Math.floor(x/60)+','+Math.floor(z/60);
  if(!collGrid.has(key))collGrid.set(key,[]);collGrid.get(key).push(c);return c}
function collide(px,pz,r){
  let x=px,z=pz;
  for(let gx=-1;gx<=1;gx++)for(let gz=-1;gz<=1;gz++){
    const cell=collGrid.get((Math.floor(px/60)+gx)+','+(Math.floor(pz/60)+gz));if(!cell)continue;
    for(const c of cell){
      const dx=x-c.x,dz=z-c.z,ox=c.hw+r-Math.abs(dx),oz=c.hd+r-Math.abs(dz);
      if(ox>0&&oz>0){if(ox<oz)x=c.x+Math.sign(dx||1)*(c.hw+r);else z=c.z+Math.sign(dz||1)*(c.hd+r)}
    }
  }
  return[x,z];
}
function losBlocked(x1,z1,x2,z2){
  const steps=Math.ceil(Math.hypot(x2-x1,z2-z1)/6);
  for(let i=1;i<steps;i++){const t=i/steps,x=lerp(x1,x2,t),z=lerp(z1,z2,t);
    const cell=collGrid.get(Math.floor(x/60)+','+Math.floor(z/60));if(!cell)continue;
    for(const c of cell)if(Math.abs(x-c.x)<c.hw&&Math.abs(z-c.z)<c.hd&&c.h>3)return true}
  return false;
}
const DISTRICTS=[
 {name:'وسط المدينة',x:0,z:0,r:150},{name:'السوق القديم',x:-180,z:60,r:120},
 {name:'الحي الجامعي',x:180,z:-140,r:130},{name:'الميناء',x:-330,z:-60,r:130},
 {name:'الشاطئ',x:60,z:360,r:170},{name:'التلال',x:-60,z:-380,r:170},
 {name:'الحديقة الكبيرة',x:230,z:170,r:120},{name:'حي النخيل',x:210,z:40,r:120},
 {name:'المدينة القديمة',x:-170,z:-190,r:120}];
function districtAt(x,z){let best='أطراف المدينة',bd=1e12;for(const d of DISTRICTS){const dd=dist2(x,z,d.x,d.z);if(dd<d.r*d.r&&dd<bd){bd=dd;best=d.name}}return best}

// ground texture painted with roads
function groundTexture(){
  const S=2048,cv=document.createElement('canvas');cv.width=cv.height=S;const g=cv.getContext('2d');
  const W=1100,sc=S/W,px=v=>(v+W/2)*sc;
  g.fillStyle='#7d9b5e';g.fillRect(0,0,S,S);                       // grass base
  g.fillStyle='#8fae6d';for(let i=0;i<2600;i++)g.fillRect(srand()*S,srand()*S,3,3);
  g.fillStyle='#e8d29a';g.fillRect(0,px(330),S,S-px(330));          // beach sand south
  g.fillStyle='#c9c2b4';g.fillRect(0,0,px(-318),S);                 // port concrete west
  g.fillStyle='#b8b0a0';g.fillRect(px(-CITY-16),px(-CITY-16),px(CITY+16)-px(-CITY-16),px(CITY+16)-px(-CITY-16)); // city pavement
  // park
  g.fillStyle='#6f9e52';g.beginPath();g.arc(px(230),px(170),95*sc,0,7);g.fill();
  g.fillStyle='#57a8c9';g.beginPath();g.arc(px(230),px(170),26*sc,0,7);g.fill();
  // roads
  for(const v of roads){
    g.fillStyle='#3c4048';g.fillRect(px(v-ROAD_W/2),px(-CITY-10),ROAD_W*sc,(CITY*2+20)*sc);
    g.fillRect(px(-CITY-10),px(v-ROAD_W/2),(CITY*2+20)*sc,ROAD_W*sc);
  }
  // coast road + port road
  g.fillStyle='#3c4048';g.fillRect(px(-CITY-10),px(322),(CITY*2+20)*sc,12*sc);
  g.fillRect(px(-332),px(-CITY-10),12*sc,(CITY*2+20)*sc);
  // lane markings
  g.fillStyle='#f5d76e';
  for(const v of roads)for(let t=-CITY;t<CITY;t+=12){
    g.fillRect(px(v)-1,px(t),2,6*sc);g.fillRect(px(t),px(v)-1,6*sc,2);
  }
  g.fillStyle='rgba(255,255,255,.85)';
  for(const vx of roads)for(const vz of roads)for(let i=-2;i<=2;i++){
    g.fillRect(px(vx+i*2.6)-2,px(vz-ROAD_W/2-3),4,2.4*sc);
    g.fillRect(px(vx+i*2.6)-2,px(vz+ROAD_W/2+0.6),4,2.4*sc);
  }
  const tex=new THREE.CanvasTexture(cv);tex.anisotropy=2;tex.colorSpace=THREE.SRGBColorSpace;return tex;
}
const ground=new THREE.Mesh(new THREE.PlaneGeometry(1100,1100),new THREE.MeshLambertMaterial({map:groundTexture()}));
ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
// sea
const seaMat=new THREE.MeshPhongMaterial({color:0x1a6f9e,shininess:160,transparent:true,opacity:.92});
const sea=new THREE.Mesh(new THREE.PlaneGeometry(2600,2600),seaMat);
sea.rotation.x=-Math.PI/2;sea.position.y=-.6;scene.add(sea);
// hills north
const hillMat=new THREE.MeshLambertMaterial({color:0x6d8a55});
for(let i=0;i<14;i++){
  const h=rand(28,72),r=rand(60,130);
  const hill=new THREE.Mesh(new THREE.ConeGeometry(r,h,7),hillMat);
  hill.position.set(rand(-520,520),h/2-2,rand(-640,-430));hill.castShadow=false;scene.add(hill);
}
// lighthouse on port point
(function(){
  const grp=new THREE.Group();
  const cols=[0xffffff,0xd23c3c,0xffffff,0xd23c3c,0xffffff];
  cols.forEach((c,i)=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(3.4-i*.35,3.8-i*.35,7,12),new THREE.MeshLambertMaterial({color:c}));m.position.y=3.5+i*7;m.castShadow=true;grp.add(m)});
  const lamp=new THREE.Mesh(new THREE.SphereGeometry(1.8,12,10),new THREE.MeshBasicMaterial({color:0xffe9a8}));
  lamp.position.y=37;grp.add(lamp);grp.userData.lamp=lamp;
  grp.position.set(-392,0,300);scene.add(grp);window.__lighthouse=grp;
  addCollider(-392,300,4,4,38);
})();

// buildings (instanced) + window texture
function buildingTexture(){
  const cv=document.createElement('canvas');cv.width=256;cv.height=512;const g=cv.getContext('2d');
  g.fillStyle='#ffffff';g.fillRect(0,0,256,512);
  for(let y=12;y<500;y+=30)for(let x=12;x<244;x+=30){
    g.fillStyle=srand()<.6?'#31445e':'#f7d774';g.fillRect(x,y,19,20);
    g.fillStyle='rgba(255,255,255,.35)';g.fillRect(x,y,19,5);
    g.fillStyle='rgba(0,0,0,.16)';g.fillRect(x,y+17,19,3);
  }
  const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const buildingPalette=[0xe8dcc8,0xd9c4a5,0xcfe0ea,0xe6b8a2,0xbcc9b8,0xf0e6d2,0xd8b4c8,0xaec6d8,0xe3cfa0,0xc9d4e8];
(function buildCity(){
  const spots=[];
  for(let bx=-CITY+30;bx<CITY;bx+=ROAD_STEP)for(let bz=-CITY+30;bz<CITY;bz+=ROAD_STEP){
    const dCenter=Math.hypot(bx,bz);
    const inPark=dist2(bx,bz,230,170)<105*105;
    const oldMarket=dist2(bx,bz,-180,60)<115*115;
    const oldTown=dist2(bx,bz,-170,-190)<115*115;
    if(inPark)continue;
    if(srand()<.08)continue; // empty lot
    const n=(oldMarket||oldTown)?4:(srand()<.5?2:1);
    for(let i=0;i<n;i++){
      const ox=n===1?0:(i%2?11:-11),oz=n===1?0:(i<2?-11:11);
      const w=n===1?rand(20,34):rand(13,19),d=n===1?rand(20,34):rand(13,19);
      let h;
      if(oldMarket||oldTown)h=rand(7,15);
      else if(dCenter<130)h=rand(34,86);
      else if(dCenter<240)h=rand(16,44);
      else h=rand(9,26);
      spots.push({x:bx+ox,z:bz+oz,w,d,h,c:oldMarket?spick([0xe8b4a0,0xf0d0a8,0xd9a08a,0xecc9a0]):spick(buildingPalette)});
    }
  }
  const geo=new THREE.BoxGeometry(1,1,1);geo.translate(0,.5,0);
  const mat=new THREE.MeshLambertMaterial({map:buildingTexture()});
  const inst=new THREE.InstancedMesh(geo,mat,spots.length);
  const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),col=new THREE.Color();
  spots.forEach((s,i)=>{
    m4.compose(new THREE.Vector3(s.x,0,s.z),q,new THREE.Vector3(s.w,s.h,s.d));
    inst.setMatrixAt(i,m4);inst.setColorAt(i,col.setHex(s.c));
    addCollider(s.x,s.z,s.w/2,s.d/2,s.h);
  });
  inst.castShadow=true;inst.receiveShadow=true;scene.add(inst);
  // rooftops details: water tanks / AC boxes instanced
  const roof=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshLambertMaterial({color:0x9a948a}),spots.length);
  spots.forEach((s,i)=>{const w=rand(2,4);m4.compose(new THREE.Vector3(s.x+rand(-s.w/4,s.w/4),s.h+w/2,s.z+rand(-s.d/4,s.d/4)),q,new THREE.Vector3(w,w,w));roof.setMatrixAt(i,m4)});
  scene.add(roof);
})();
// trees + palms + streetlights (instanced)
(function props(){
  const trunkG=new THREE.CylinderGeometry(.22,.3,2.6,6);trunkG.translate(0,1.3,0);
  const crownG=new THREE.SphereGeometry(1.9,8,7);crownG.translate(0,3.9,0);
  const spots=[];
  for(const v of roads)for(let t=-CITY+16;t<CITY;t+=34){
    if(srand()<.55)spots.push([v+ROAD_W/2+2.6,t+rand(-4,4)]);
    if(srand()<.55)spots.push([t+rand(-4,4),v-ROAD_W/2-2.6]);
  }
  for(let i=0;i<90;i++){const a=srand()*Math.PI*2,r=rand(30,100);spots.push([230+Math.cos(a)*r,170+Math.sin(a)*r])}
  for(let x=-CITY;x<=CITY;x+=26)spots.push([x+rand(-5,5),338+rand(-3,3)]); // beach palms row
  const trunks=new THREE.InstancedMesh(trunkG,new THREE.MeshLambertMaterial({color:0x7a5a3c}),spots.length);
  const crowns=new THREE.InstancedMesh(crownG,new THREE.MeshLambertMaterial({color:0x4d8a3f}),spots.length);
  const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),col=new THREE.Color();
  spots.forEach((s,i)=>{const sc=rand(.8,1.5);
    m4.compose(new THREE.Vector3(s[0],0,s[1]),q,new THREE.Vector3(sc,sc,sc));trunks.setMatrixAt(i,m4);
    crowns.setMatrixAt(i,m4);crowns.setColorAt(i,col.setHSL(.29+rand(-.04,.04),.5,rand(.3,.42)))});
  crowns.castShadow=false;scene.add(trunks,crowns); // instanced crowns in shadow pass cost more than they show
  // streetlights
  const lampSpots=[];
  for(const v of roads)for(let t=-CITY+30;t<CITY;t+=60){lampSpots.push([v+ROAD_W/2+1,t]);lampSpots.push([t,v-ROAD_W/2-1])}
  const poleG=new THREE.CylinderGeometry(.12,.12,6,6);poleG.translate(0,3,0);
  const bulbG=new THREE.SphereGeometry(.34,8,8);bulbG.translate(0,6.1,0);
  const poles=new THREE.InstancedMesh(poleG,new THREE.MeshLambertMaterial({color:0x444a55}),lampSpots.length);
  window.__lampMat=new THREE.MeshBasicMaterial({color:0x888888});
  const bulbs=new THREE.InstancedMesh(bulbG,window.__lampMat,lampSpots.length);
  lampSpots.forEach((s,i)=>{m4.compose(new THREE.Vector3(s[0],0,s[1]),q,new THREE.Vector3(1,1,1));poles.setMatrixAt(i,m4);bulbs.setMatrixAt(i,m4)});
  scene.add(poles,bulbs);
})();
// port: containers + crane + ship
(function port(){
  const cols=[0xc0392b,0x2471a3,0x229954,0xd4ac0d,0x7d3c98,0xca6f1e];
  const geo=new THREE.BoxGeometry(12,2.8,2.6);
  const inst=new THREE.InstancedMesh(geo,new THREE.MeshLambertMaterial({color:0xffffff}),110);
  const m4=new THREE.Matrix4(),e=new THREE.Euler(),q=new THREE.Quaternion(),col=new THREE.Color();let i=0;
  for(let x=-428;x<-348&&i<110;x+=15)for(let z=-300;z<300&&i<110;z+=16){
    if(srand()<.35)continue;
    const stack=1+Math.floor(srand()*3);
    for(let s=0;s<stack&&i<110;s++){
      e.set(0,srand()<.5?0:Math.PI/2,0);q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x+rand(-2,2),1.4+s*2.85,z+rand(-2,2)),q,new THREE.Vector3(1,1,1));
      inst.setMatrixAt(i,m4);inst.setColorAt(i,col.setHex(spick(cols)));i++;
    }
    addCollider(x,z,6,4,9);
  }
  inst.count=i;inst.castShadow=true;scene.add(inst);
  // crane
  const crane=new THREE.Group(),cm=new THREE.MeshLambertMaterial({color:0xe67e22});
  [[-8,-8],[8,-8],[-8,8],[8,8]].forEach(p=>{const leg=new THREE.Mesh(new THREE.BoxGeometry(1.4,34,1.4),cm);leg.position.set(p[0],17,p[1]);leg.castShadow=true;crane.add(leg)});
  const beam=new THREE.Mesh(new THREE.BoxGeometry(46,2.4,3),cm);beam.position.y=35;beam.castShadow=true;crane.add(beam);
  const cable=new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,20,4),new THREE.MeshBasicMaterial({color:0x222222}));cable.position.set(-16,24,0);crane.add(cable);
  const box=new THREE.Mesh(new THREE.BoxGeometry(12,2.8,2.6),new THREE.MeshLambertMaterial({color:0x2471a3}));box.position.set(-16,12.6,0);crane.add(box);
  crane.position.set(-400,0,-40);scene.add(crane);addCollider(-400,-40,10,10,36);
  // ship
  const ship=new THREE.Group();
  const hull=new THREE.Mesh(new THREE.BoxGeometry(90,9,16),new THREE.MeshLambertMaterial({color:0x34495e}));hull.position.y=2;ship.add(hull);
  const tower=new THREE.Mesh(new THREE.BoxGeometry(12,16,13),new THREE.MeshLambertMaterial({color:0xecf0f1}));tower.position.set(34,12,0);ship.add(tower);
  for(let k=0;k<8;k++){const b=new THREE.Mesh(new THREE.BoxGeometry(11,2.8,13),new THREE.MeshLambertMaterial({color:spick(cols)}));b.position.set(-34+k*9,8,0);ship.add(b)}
  ship.position.set(-492,0,60);ship.rotation.y=.12;scene.add(ship);
})();
// special places
const PLACES={
 safehouse:{x:36,z:96,label:'دار ياسين',color:0x2ecc71},
 shop:{x:-96,z:36,label:'محل الأسلحة',color:0xffb347},
 garage:{x:156,z:-84,label:'الكراج — صباغة وتصليح',color:0x3b9be0},
 hospital:{x:-36,z:-156,label:'المستشفى',color:0xffffff},
 police:{x:96,z:156,label:'الكوميسارية',color:0x2c3e9e},
 food:{x:-156,z:-36,label:'مطعم الشاطئ',color:0xff7a3c},
};
const markers=[];
for(const k in PLACES){
  const p=PLACES[k];
  const ring=new THREE.Mesh(new THREE.TorusGeometry(2.6,.22,8,28),new THREE.MeshBasicMaterial({color:p.color,transparent:true,opacity:.9}));
  ring.rotation.x=Math.PI/2;ring.position.set(p.x,.4,p.z);scene.add(ring);
  const beam=new THREE.Mesh(new THREE.CylinderGeometry(2.2,2.2,26,16,1,true),new THREE.MeshBasicMaterial({color:p.color,transparent:true,opacity:.14,side:THREE.DoubleSide,depthWrite:false}));
  beam.position.set(p.x,13,p.z);scene.add(beam);
  markers.push({ring,beam,...p,key:k});
}
// collectibles: golden stars
const collectibles=[];
(function(){
  const geo=new THREE.OctahedronGeometry(.85);
  const mat=new THREE.MeshBasicMaterial({color:0xffd23c});
  for(let i=0;i<30;i++){
    const x=rand(-CITY+20,CITY-20),z=rand(-CITY+20,CITY-20);
    const m=new THREE.Mesh(geo,mat);m.position.set(x,1.6,z);scene.add(m);
    collectibles.push({mesh:m,x,z,id:i,taken:save.collect.includes(i)});
    if(collectibles[i].taken)m.visible=false;
  }
})();

// ---------- characters ----------
function makeHuman(shirt,pants,skin){
  const g=new THREE.Group();
  const mat=c=>new THREE.MeshLambertMaterial({color:c});
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.34,.62,4,10),mat(shirt));torso.position.y=1.12;torso.castShadow=true;g.add(torso);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.27,14,12),mat(skin||0xc98e64));head.position.y=1.86;head.castShadow=true;g.add(head);
  const hair=new THREE.Mesh(new THREE.SphereGeometry(.285,14,10,0,Math.PI*2,0,Math.PI*.55),mat(0x241a12));hair.position.y=1.9;g.add(hair);
  const limbs={};
  for(const[side,sx]of[['L',-1],['R',1]]){
    const arm=new THREE.Group();arm.position.set(sx*.44,1.42,0);
    const am=new THREE.Mesh(new THREE.CapsuleGeometry(.13,.5,4,8),mat(shirt));am.position.y=-.36;am.castShadow=true;arm.add(am);
    const hand=new THREE.Mesh(new THREE.SphereGeometry(.12,8,8),mat(skin||0xc98e64));hand.position.y=-.72;arm.add(hand);
    g.add(arm);limbs['arm'+side]=arm;
    const leg=new THREE.Group();leg.position.set(sx*.19,.78,0);
    const lm=new THREE.Mesh(new THREE.CapsuleGeometry(.16,.52,4,8),mat(pants));lm.position.y=-.38;lm.castShadow=true;leg.add(lm);
    const shoe=new THREE.Mesh(new THREE.BoxGeometry(.2,.12,.34),mat(0xf2f2f2));shoe.position.set(0,-.74,.06);leg.add(shoe);
    g.add(leg);limbs['leg'+side]=leg;
  }
  g.userData.limbs=limbs;g.userData.torso=torso;
  return g;
}
function animateHuman(g,phase,speedNorm,aiming,dead){
  const L=g.userData.limbs;if(!L)return;
  if(dead){g.rotation.x=-Math.PI/2;g.position.y=.35;return}
  g.rotation.x=0;
  const sw=Math.sin(phase)*.75*speedNorm;
  L.legL.rotation.x=sw;L.legR.rotation.x=-sw;
  if(aiming){L.armR.rotation.x=-Math.PI/2;L.armL.rotation.x=-Math.PI/2+.25}
  else{L.armL.rotation.x=-sw*.85;L.armR.rotation.x=sw*.85}
}
// ---------- vehicles ----------
const CAR_TYPES={
 sedan:{name:'سيارة',top:38,accel:16,scale:[1.9,.62,4.4],cabin:[1.7,.55,2.1]},
 taxi:{name:'طاكسي',top:38,accel:16,scale:[1.9,.62,4.4],cabin:[1.7,.55,2.1]},
 police:{name:'سيارة الشرطة',top:46,accel:21,scale:[1.95,.64,4.6],cabin:[1.75,.57,2.2]},
 pickup:{name:'بيك أب',top:34,accel:14,scale:[2,.85,4.9],cabin:[1.85,.7,1.7]},
 sport:{name:'رياضية',top:58,accel:26,scale:[1.95,.5,4.5],cabin:[1.7,.45,1.9]},
 moto:{name:'موطور',top:52,accel:24,scale:[.55,.7,2.2],cabin:[.4,.4,.9]},
 bus:{name:'حافلة',top:30,accel:10,scale:[2.5,2.2,10.5],cabin:[2.3,.8,9.5]},
 ambulance:{name:'سيارة إسعاف',top:42,accel:18,scale:[2.1,1.5,5.6],cabin:[1.9,.7,1.8]},
 truck:{name:'شاحنة',top:32,accel:11,scale:[2.4,1.6,7.2],cabin:[2.2,1.1,1.9]},
};
let carIdSeq=1;
function makeCar(type,color){
  const t=CAR_TYPES[type]||CAR_TYPES.sedan;
  const g=new THREE.Group();
  const paint=new THREE.MeshPhongMaterial({color,shininess:90});
  const body=new THREE.Mesh(new THREE.BoxGeometry(t.scale[0],t.scale[1],t.scale[2]),paint);
  body.position.y=.55;body.castShadow=true;g.add(body);
  const cabin=new THREE.Mesh(new THREE.BoxGeometry(t.cabin[0],t.cabin[1],t.cabin[2]),
    new THREE.MeshPhongMaterial({color:0x18222e,shininess:140}));
  cabin.position.set(0,.55+t.scale[1]/2+t.cabin[1]/2-.06,type==='pickup'?.75:-.15);cabin.castShadow=true;g.add(cabin);
  if(type==='pickup'){const bed=new THREE.Mesh(new THREE.BoxGeometry(1.9,.5,1.9),paint);bed.position.set(0,.95,-1.35);g.add(bed)}
  if(type==='bus'){
    const win=new THREE.Mesh(new THREE.BoxGeometry(t.scale[0]+.04,.85,t.scale[2]-.6),
      new THREE.MeshPhongMaterial({color:0x18222e,shininess:140}));
    win.position.y=1.95;g.add(win);
    const stripe=new THREE.Mesh(new THREE.BoxGeometry(t.scale[0]+.04,.4,t.scale[2]+.04),
      new THREE.MeshLambertMaterial({color:0xf2f2f2}));stripe.position.y=.75;g.add(stripe);
  }
  if(type==='ambulance'){
    const crossM=new THREE.MeshBasicMaterial({color:0xd23c3c});
    for(const sx of[-1,1]){
      const v=new THREE.Mesh(new THREE.BoxGeometry(.06,.95,.32),crossM);
      v.position.set(sx*(t.scale[0]/2+.03),1.35,-.9);g.add(v);
      const hz=new THREE.Mesh(new THREE.BoxGeometry(.06,.32,.95),crossM);
      hz.position.set(sx*(t.scale[0]/2+.03),1.35,-.9);g.add(hz);
    }
    const bar=new THREE.Mesh(new THREE.BoxGeometry(1.4,.24,.55),new THREE.MeshBasicMaterial({color:0xff3333}));
    bar.position.y=2.45;g.add(bar);g.userData.lightbar=bar;
  }
  if(type==='truck'){
    const cargo=new THREE.Mesh(new THREE.BoxGeometry(2.45,2.3,4.6),
      new THREE.MeshLambertMaterial({color:0xe8e4da}));
    cargo.position.set(0,1.85,-1.15);cargo.castShadow=true;g.add(cargo);
  }
  if(type==='taxi'){const sign=new THREE.Mesh(new THREE.BoxGeometry(.9,.3,.4),new THREE.MeshBasicMaterial({color:0xffd23c}));sign.position.y=1.55;g.add(sign)}
  if(type==='police'){
    const stripe=new THREE.Mesh(new THREE.BoxGeometry(t.scale[0]+.04,.3,t.scale[2]+.04),new THREE.MeshLambertMaterial({color:0x2450c8}));
    stripe.position.y=.5;g.add(stripe);
    const bar=new THREE.Mesh(new THREE.BoxGeometry(1.3,.22,.5),new THREE.MeshBasicMaterial({color:0xff3333}));
    bar.position.y=1.62;g.add(bar);g.userData.lightbar=bar;
  }
  const wheelG=new THREE.CylinderGeometry(type==='moto'?.36:.37,type==='moto'?.36:.37,.3,14);wheelG.rotateZ(Math.PI/2);
  const wheelM=new THREE.MeshLambertMaterial({color:0x151515});
  const wheels=[];
  const wx=type==='moto'?0:t.scale[0]/2-.08,wz=t.scale[2]/2-.85;
  for(const[px,pz]of[[-wx,wz],[wx,wz],[-wx,-wz],[wx,-wz]]){
    if(type==='moto'&&px!==0)continue;
    const w=new THREE.Mesh(wheelG,wheelM);w.position.set(px,.37,pz);w.castShadow=true;g.add(w);wheels.push(w);
  }
  const hl=new THREE.MeshBasicMaterial({color:0xfff6c8});
  for(const sx of[-1,1]){const h=new THREE.Mesh(new THREE.BoxGeometry(.34,.18,.08),hl);h.position.set(sx*(t.scale[0]/2-.3),.62,t.scale[2]/2+.02);g.add(h);
    const tl=new THREE.Mesh(new THREE.BoxGeometry(.34,.16,.08),new THREE.MeshBasicMaterial({color:0xcc2222}));tl.position.set(sx*(t.scale[0]/2-.3),.64,-t.scale[2]/2-.02);g.add(tl)}
  const car={id:'car'+(carIdSeq++),type,mesh:g,wheels,speed:0,steer:0,hp:100,driver:null,ai:null,smoke:0,headlight:null,color};
  g.userData.car=car;scene.add(g);return car;
}
const cars=[];
const carColors=[0xc0392b,0x2471a3,0xecf0f1,0x2c3e50,0xf39c12,0x27ae60,0x8e44ad,0xd35400,0x7f8c8d,0x16a085];
(function spawnParked(){
  for(let i=0;i<34;i++){
    const v=pick(roads),t=rand(-CITY+20,CITY-20),vert=Math.random()<.5;
    const type=Math.random()<.12?'taxi':Math.random()<.1?'pickup':Math.random()<.08?'sport':Math.random()<.1?'moto':Math.random()<.05?'bus':Math.random()<.05?'ambulance':Math.random()<.06?'truck':'sedan';
    const car=makeCar(type,type==='taxi'?0xf5c518:type==='ambulance'?0xf4f6f8:type==='bus'?pick([0x2471a3,0x229954,0xe67e22]):pick(carColors));
    if(vert){car.mesh.position.set(v+ROAD_W/2-2.2,0,t);car.mesh.rotation.y=0}
    else{car.mesh.position.set(t,0,v-ROAD_W/2+2.2);car.mesh.rotation.y=Math.PI/2}
    cars.push(car);
  }
  // hero car near safehouse
  const hero=makeCar('sport',0xff7a3c);hero.mesh.position.set(30,0,88);hero.mesh.rotation.y=Math.PI;cars.push(hero);
})();
// traffic AI
const traffic=[];
(function spawnTraffic(){
  for(let i=0;i<12;i++){
    const type=Math.random()<.2?'taxi':'sedan';
    const car=makeCar(type,type==='taxi'?0xf5c518:pick(carColors));
    const vert=Math.random()<.5,v=pick(roads),dir=Math.random()<.5?1:-1;
    car.ai={vert,v,dir,speed:rand(8,13)};
    if(vert)car.mesh.position.set(v+dir*3.4,0,rand(-CITY,CITY));
    else car.mesh.position.set(rand(-CITY,CITY),0,v-dir*3.4);
    cars.push(car);traffic.push(car);
  }
})();
// pedestrians
const peds=[];
(function spawnPeds(){
  const shirts=[0xe74c3c,0x3498db,0x2ecc71,0xf39c12,0x9b59b6,0xecf0f1,0x1abc9c,0xe67e22];
  for(let i=0;i<18;i++){
    const mesh=makeHuman(pick(shirts),pick([0x2c3e50,0x5d4037,0x34495e,0x707b7c]));
    const v=pick(roads),vert=Math.random()<.5;
    mesh.position.set(vert?v+ROAD_W/2+1.6:rand(-CITY,CITY),0,vert?rand(-CITY,CITY):v+ROAD_W/2+1.6);
    scene.add(mesh);
    peds.push({mesh,hp:60,phase:rand(0,9),vert,v,dir:Math.random()<.5?1:-1,speed:rand(1.2,2),panic:0,dead:false,respawn:0});
  }
})();
// police units
const police=[];
function spawnPolice(){
  const car=makeCar('police',0xf4f6f8);
  const a=rand(0,Math.PI*2),d=rand(70,110);
  car.mesh.position.set(player.pos.x+Math.cos(a)*d,0,player.pos.z+Math.sin(a)*d);
  car.ai={police:true,speed:0};
  cars.push(car);police.push(car);return car;
}

// ---------- audio (synth, no assets) ----------
let AC=null;
function audio(){if(!AC){try{AC=new(window.AudioContext||window.webkitAudioContext)()}catch(e){}}if(AC&&AC.state==='suspended')AC.resume();return AC}
function beep(freq,dur,type,vol,slide){
  const ac=audio();if(!ac)return;
  const o=ac.createOscillator(),g=ac.createGain();
  o.type=type||'sine';o.frequency.value=freq;
  if(slide)o.frequency.exponentialRampToValueAtTime(Math.max(30,freq+slide),ac.currentTime+dur);
  g.gain.setValueAtTime(vol||.12,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+dur);
  o.connect(g).connect(ac.destination);o.start();o.stop(ac.currentTime+dur);
}
function noiseBurst(dur,vol,fc){
  const ac=audio();if(!ac)return;
  const buf=ac.createBuffer(1,ac.sampleRate*dur,ac.sampleRate),d=buf.getChannelData(0);
  for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*(1-i/d.length);
  const src=ac.createBufferSource();src.buffer=buf;
  const f=ac.createBiquadFilter();f.type='lowpass';f.frequency.value=fc||1800;
  const g=ac.createGain();g.gain.value=vol;
  src.connect(f).connect(g).connect(ac.destination);src.start();
}
const SFX={
 shot(){noiseBurst(.13,.5,2600);beep(160,.08,'square',.18,-110)},
 rifle(){noiseBurst(.09,.42,3200);beep(200,.06,'square',.14,-140)},
 shotgun(){noiseBurst(.3,.7,1200);beep(90,.2,'square',.25,-60)},
 reload(){beep(500,.07,'square',.08);setTimeout(()=>beep(760,.07,'square',.08),180)},
 hit(){beep(220,.09,'sawtooth',.12,-90)},
 cash(){beep(880,.09,'sine',.12);setTimeout(()=>beep(1320,.14,'sine',.12),90)},
 horn(){beep(370,.35,'square',.14);beep(466,.35,'square',.1)},
 siren(){beep(760,.22,'sine',.05,240)},
 pickup(){beep(660,.1,'sine',.12);setTimeout(()=>beep(990,.16,'sine',.12),90)},
 fail(){beep(300,.4,'sawtooth',.12,-160)},
 door(){noiseBurst(.08,.2,700)},
 crash(){noiseBurst(.35,.6,500)},
};

// ---------- player ----------
const player={
  mesh:makeHuman(new THREE.Color(save.color).getHex(),0x22304a),
  pos:new THREE.Vector3(36,0,104),velY:0,ry:Math.PI,phase:0,
  hp:save.hp??100,armor:save.armor||0,money:save.money??350,
  wanted:0,wantedTimer:0,inCar:null,aiming:false,dead:false,
  name:save.name||'',color:save.color||'#ff8a3c',
};
if(save.pos)player.pos.set(save.pos.x,0,save.pos.z);
scene.add(player.mesh);
// gun in hand
const gunMesh=new THREE.Group();
(function(){const b=new THREE.Mesh(new THREE.BoxGeometry(.09,.16,.42),new THREE.MeshLambertMaterial({color:0x1c1c22}));gunMesh.add(b);
 const grip=new THREE.Mesh(new THREE.BoxGeometry(.08,.22,.1),new THREE.MeshLambertMaterial({color:0x333333}));grip.position.set(0,-.14,-.1);gunMesh.add(grip)})();
gunMesh.position.set(.44,1.42,.55);gunMesh.visible=false;player.mesh.add(gunMesh);

const WEAPONS={
 fist:{name:'يدين',dmg:8,rate:.45,range:2.2,auto:false,spread:0},
 pistol:{name:'مسدس',dmg:22,rate:.32,range:90,auto:false,spread:.012,mag:12,price:400},
 rifle:{name:'رشاش',dmg:16,rate:.11,range:130,auto:true,spread:.03,mag:30,price:1600},
 shotgun:{name:'شوتغن',dmg:13,pellets:6,rate:.95,range:34,auto:false,spread:.07,mag:6,price:1100},
};
let curWeapon='pistol',magLeft={pistol:12,rifle:0,shotgun:0},lastShot=0,reloading=0;
if(!save.weapons)save.weapons={pistol:{owned:true,ammo:60}};
for(const w in WEAPONS)if(WEAPONS[w].mag&&save.weapons[w])magLeft[w]=Math.min(WEAPONS[w].mag,save.weapons[w].ammo);

// tracers pool
const tracers=[];
for(let i=0;i<24;i++){
  const geo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]);
  const line=new THREE.Line(geo,new THREE.LineBasicMaterial({color:0xffe08a,transparent:true,opacity:0}));
  scene.add(line);tracers.push({line,life:0});
}
let tracerIdx=0;
function tracer(a,b,color){
  const t=tracers[tracerIdx++%tracers.length];
  const p=t.line.geometry.attributes.position;
  p.setXYZ(0,a.x,a.y,a.z);p.setXYZ(1,b.x,b.y,b.z);p.needsUpdate=true;
  t.line.material.color.setHex(color||0xffe08a);t.line.material.opacity=.95;t.life=.09;
}
// particles pool (smoke/sparks)
const particles=[];
(function(){
  const geo=new THREE.SphereGeometry(.16,6,5);
  for(let i=0;i<120;i++){
    const m=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0xcccccc,transparent:true,opacity:0}));
    m.visible=false;scene.add(m);
    particles.push({m,life:0,vx:0,vy:0,vz:0,grow:0});
  }
})();
let partIdx=0;
function puff(x,y,z,color,n,spread,up,grow){
  for(let i=0;i<(n||6);i++){
    const p=particles[partIdx++%particles.length];
    p.m.position.set(x,y,z);p.m.material.color.setHex(color);p.m.material.opacity=.75;
    p.m.scale.setScalar(rand(.7,1.4));p.m.visible=true;
    p.vx=rand(-spread,spread);p.vz=rand(-spread,spread);p.vy=rand(up*.5,up);
    p.life=rand(.5,1.1);p.grow=grow||1.6;
  }
}

// ---------- HUD helpers ----------
function toast(msg,color){
  const d=document.createElement('div');d.className='toast';d.textContent=msg;
  if(color)d.style.borderInlineStartColor=color;
  $('toasts').appendChild(d);
  setTimeout(()=>{d.style.opacity='0';setTimeout(()=>d.remove(),300)},4200);
  while($('toasts').children.length>4)$('toasts').firstChild.remove();
}
function killfeed(name){
  const d=document.createElement('div');d.className='kf';d.textContent=name;
  $('killfeed').appendChild(d);setTimeout(()=>d.remove(),3500);
  while($('killfeed').children.length>4)$('killfeed').firstChild.remove();
}
let objectiveText='';
function setObjective(html){objectiveText=html;$('objective').innerHTML=html;$('objective').style.display=html?'block':'none'}
function addMoney(n,why){
  player.money=Math.max(0,player.money+n);save.money=player.money;persist();
  if(n>0){SFX.cash();toast('+'+n+' درهم'+(why?' — '+why:''),'#2ecc71')}
  else if(n<0)toast(n+' درهم'+(why?' — '+why:''),'#e74c3c');
  updateStats();
}
const _statCache={};
function _setStat(key,el,prop,val){if(_statCache[key]!==val){_statCache[key]=val;el[prop]=val}}
function updateStats(){
  _setStat('money',$('money'),'textContent',player.money.toLocaleString('ar-MA')+' درهم');
  _setStat('wanted',$('wanted'),'textContent','★'.repeat(player.wanted)+'☆'.repeat(Math.max(0,5-player.wanted)));
  $('wanted').style.opacity=player.wanted?1:.35;
  _setStat('hp',$('hp-fill').style,'width',Math.round(clamp(player.hp,0,100))+'%');
  _setStat('armor',$('armor-fill').style,'width',Math.round(clamp(player.armor,0,100))+'%');
  const w=WEAPONS[curWeapon];
  _setStat('wname',$('weapon-name'),'textContent',w.name);
  _setStat('ammo',$('ammo-num'),'innerHTML',curWeapon==='fist'?'':(magLeft[curWeapon]+' <small>/ '+(save.weapons[curWeapon]?.ammo??0)+' احتياط</small>'));
}
function addWanted(n){
  player.wanted=clamp(player.wanted+n,0,5);player.wantedTimer=0;updateStats();
  if(n>0)toast('الشرطة كتقلب عليك! النجوم: '+player.wanted,'#ffd23c');
}
function damagePlayer(dmg,fromName){
  if(player.dead||mode==='lobby')return;
  if(player.armor>0){const absorbed=Math.min(player.armor,dmg*.7);player.armor-=absorbed;dmg-=absorbed}
  player.hp-=dmg;SFX.hit();updateStats();
  puff(player.pos.x,1.4,player.pos.z,0xc0392b,5,1.4,2,1);
  if(player.hp<=0)die(fromName);
}
function die(fromName){
  player.dead=true;player.hp=0;updateStats();
  if(mode==='online')netSend({t:'died',by:fromName||''});
  if(fromName)killfeed(fromName+' ▸ '+(player.name||'ياسين'));
  const busted=player.wanted>=3&&fromName==='الشرطة';
  $('wasted-txt').textContent=busted?'تشديتي! غادي تخرج من الكوميسارية…':'غادي تفيق فالمستشفى…';
  $('wasted').style.display='flex';SFX.fail();
  setTimeout(()=>{
    $('wasted').style.display='none';
    const dest=busted?PLACES.police:PLACES.hospital;
    exitCar(true);
    player.pos.set(dest.x+6,0,dest.z+6);player.hp=100;player.armor=0;player.wanted=0;player.dead=false;
    addMoney(-Math.min(200,Math.floor(player.money*.1)),busted?'غرامة':'مصاريف المستشفى');
    clearPolice();updateStats();saveGame();
  },2600);
}
function clearPolice(){
  for(const c of police){scene.remove(c.mesh);const i=cars.indexOf(c);if(i>=0)cars.splice(i,1)}
  police.length=0;
}
function saveGame(){
  save.money=player.money;save.hp=player.hp;save.armor=player.armor;
  save.pos={x:player.pos.x,z:player.pos.z};save.name=player.name;save.color=player.color;save.quality=quality;
  persist();
}

// ---------- story: chapter 1 ----------
const MISSIONS=[
 {title:'الرجوع للمدينة',reward:300,
  dlg:[['ياسين','خمس سنين وأنا بعيد… المدينة تبدلات، ولكن ريحة البحر هي هي.'],
       ['الحاج عمر','ياسين! ولد الحومة رجع. سمع، عندي ليك خدمة صغيرة: وصّل هاد الصندوق للميناء، وما تسوّلش شنو فيه.'],
       ['ياسين','صافي الحاج. غير قولي فين بالضبط…']],
  steps:[{type:'goto',x:-330,z:-40,label:'سير للميناء بالصندوق',r:14},
         {type:'goto',x:36,z:96,label:'رجع لدارك فحي النخيل',r:10}]},
 {title:'طاكسي الليل',reward:450,
  dlg:[['سارة','ياسين، الطاكسي ديال خويا واقف، والزبناء كيتسناو. تقدر تسوق الليلة؟'],
       ['ياسين','علاش لا. غير خلّي البنزين عليّا هاد المرة.']],
  steps:[{type:'taxi',label:'ركب طاكسي ووصّل 2 زبناء',need:2}]},
 {title:'دين قديم',reward:700,
  dlg:[['الحاج عمر','كاين واحد سميتو الريس، كيسالني فلوس وكيهددني. بغيتك غير تخوّفو، بلا دم.'],
       ['ياسين','غادي نهضر معاه بالعقل… وإلا ما بغاش، كاين حل آخر.']],
  steps:[{type:'goto',x:-180,z:60,label:'سير للسوق القديم',r:16},
         {type:'fight',x:-186,z:74,label:'واجه رجال الريس (3)',count:3}]},
 {title:'سباق الكورنيش',reward:900,
  dlg:[['كريم','سمعت بلي رجعتي. الليلة سباق على الكورنيش، واللي يربح ياخد 900 درهم.'],
       ['ياسين','وجد راسك تخسر يا كريم.']],
  steps:[{type:'race',label:'اربح سباق الكورنيش: دوز على جميع النقاط'}]},
 {title:'الصفقة',reward:1500,
  dlg:[['الريس','ياسين… نتا اللي خربتي عليا السوق. الليلة فالميناء، غادي نساليو هاد الحساب.'],
       ['ياسين','أنا جاي. وهاد المرة ما غاديش نهرب.']],
  steps:[{type:'goto',x:-360,z:120,label:'سير لآخر الميناء',r:16},
         {type:'fight',x:-372,z:132,label:'سالي الحساب مع الريس ورجالو (4)',count:4},
         {type:'goto',x:36,z:96,label:'رجع للدار — سالات الحلقة الأولى',r:10}]},
 // ===== الحلقة الثانية =====
 {title:'أثر الريس',chapter:2,reward:800,start:{x:36,z:96},
  dlg:[['سارة','ياسين، الريس ما ماتش… شافوه البارح فالحي الجامعي كيجمع رجال جداد.'],
       ['ياسين','إذن الحساب ما سالاش. غادي نمشي نشوف بعيني.']],
  steps:[{type:'goto',x:180,z:-140,label:'سير للحي الجامعي وحقّق',r:18},
         {type:'fight',x:196,z:-124,label:'واجه رجال الريس الجداد (3)',count:3}]},
 {title:'شحنة الميناء',chapter:2,reward:1100,start:{x:-96,z:36},
  dlg:[['الحاج عمر','كاينة شحنة غادي توصل الليلة للميناء، والريس باغي يسرقها. خاصك توصل قبل منو.'],
       ['ياسين','غادي نكون تما. غير ما تقول لحتى واحد.']],
  steps:[{type:'goto',x:-392,z:300,label:'سير للمنارة فآخر الميناء',r:18},
         {type:'fight',x:-384,z:282,label:'دافع على الشحنة (4)',count:4},
         {type:'goto',x:-96,z:36,label:'رجع عند الحاج عمر',r:12}]},
 {title:'هروب من الشرطة',chapter:2,reward:1300,start:{x:96,z:156},
  dlg:[['كريم','ياسين! الشرطة عندها صورتك من ليلة الميناء. خاصك تختفي شوية…'],
       ['ياسين','غادي نمشي للكراج نصبغ السيارة، ومن بعد للتلال حتى تهدن الأمور.']],
  steps:[{type:'goto',x:156,z:-84,label:'سير للكراج وصبغ السيارة (دخل بيها)',r:16},
         {type:'goto',x:-60,z:-330,label:'اختفي فالتلال حتى تهدن الشرطة',r:26}]},
 {title:'المواجهة الأخيرة',chapter:2,reward:2500,start:{x:36,z:96},
  dlg:[['الريس','ياسين… المدينة صغيرة علينا بجوج. الليلة فالسوق القديم، واحد فينا غادي يبقى.'],
       ['ياسين','أنا جاي يا الريس. وهاد المرة، المدينة غادي ترتاح منك.'],
       ['سارة','رد بالك ياسين… رجع لينا سالم.']],
  steps:[{type:'goto',x:-180,z:60,label:'سير للسوق القديم',r:18},
         {type:'fight',x:-196,z:44,label:'المواجهة الأخيرة مع الريس ورجالو (5)',count:5},
         {type:'goto',x:60,z:330,label:'سير للشاطئ — المدينة ولات حرة',r:18}]},
];
let missionIdx=save.mission||0,missionStep=-1,missionActive=false,dlgQueue=[],dlgCb=null;
let fightEnemies=[],sideJob=null,raceState=null;
const objectiveMarker=new THREE.Mesh(new THREE.CylinderGeometry(3,3,60,20,1,true),
  new THREE.MeshBasicMaterial({color:0xffd23c,transparent:true,opacity:.22,side:THREE.DoubleSide,depthWrite:false}));
objectiveMarker.visible=false;scene.add(objectiveMarker);
let waypoint=null;
const waypointMarker=objectiveMarker.clone();
waypointMarker.material=new THREE.MeshBasicMaterial({color:0xff8a3c,transparent:true,opacity:.2,side:THREE.DoubleSide,depthWrite:false});
waypointMarker.visible=false;scene.add(waypointMarker);

function showDialogue(lines,cb){
  dlgQueue=[...lines];dlgCb=cb;$('dialogue').style.display='block';nextDlg();
}
function nextDlg(){
  if(!dlgQueue.length){$('dialogue').style.display='none';const cb=dlgCb;dlgCb=null;if(cb)cb();return}
  const[who,txt]=dlgQueue.shift();
  $('dialogue').querySelector('.who').textContent=who;
  $('dialogue').querySelector('.txt').textContent=txt;
}
$('dlg-next').addEventListener('click',()=>{audio();nextDlg()});

function missionStart(m){return m.start||{x:PLACES.safehouse.x,z:PLACES.safehouse.z}}
function startMission(i){
  if(i>=MISSIONS.length){setObjective('<b>سالات الحلقة الثانية!</b> مدينة الظل ولات حرة. تجوّل بحرية: طاكسي، توصيل، سباقات، ونجوم ذهبية.');return}
  missionIdx=i;missionActive=false;missionStep=-1;
  const m=MISSIONS[i],st=missionStart(m);
  setObjective('<b>'+(m.chapter===2?'الحلقة الثانية — ':'')+'المهمة '+(i+1)+': '+m.title+'</b><br>سير لعلامة المهمة فالخريطة');
  objectiveMarker.position.set(st.x,30,st.z);objectiveMarker.visible=true;
  waypoint={x:st.x,z:st.z};
}
let cutscene=null;
function beginMission(){
  const m=MISSIONS[missionIdx];missionActive=true;
  cutscene={t:0,x:player.pos.x,z:player.pos.z,ry:player.ry};
  showDialogue(m.dlg,()=>{cutscene=null;nextStep(0)});
}
function updateCutscene(dt){
  cutscene.t+=dt;
  const t=cutscene.t;
  const ang=cutscene.ry+Math.PI+Math.sin(t*.45)*.85;   // slow arc around the player
  const dist=lerp(11,5.2,clamp(t/3.2,0,1));            // dolly-in
  const h=lerp(4.6,2.1,clamp(t/3.2,0,1));
  camera.position.set(cutscene.x+Math.sin(ang)*dist,h,cutscene.z+Math.cos(ang)*dist);
  camera.lookAt(cutscene.x,1.55,cutscene.z);
  player.mesh.rotation.y=cutscene.ry+Math.sin(t*.45)*.3;
}
function nextStep(s){
  const m=MISSIONS[missionIdx];missionStep=s;
  if(s>=m.steps.length){completeMission();return}
  const step=m.steps[s];
  setObjective('<b>'+m.title+'</b><br>'+step.label);
  if(step.type==='goto'){objectiveMarker.position.set(step.x,30,step.z);objectiveMarker.visible=true;waypoint={x:step.x,z:step.z}}
  else if(step.type==='fight'){
    objectiveMarker.position.set(step.x,30,step.z);objectiveMarker.visible=true;waypoint={x:step.x,z:step.z};
    spawnFight(step.x,step.z,step.count);
  }
  else if(step.type==='taxi'){startTaxiJob(step.need,true)}
  else if(step.type==='race'){startRace(true)}
}
function completeMission(){
  const m=MISSIONS[missionIdx];missionActive=false;objectiveMarker.visible=false;
  toast('كملتي المهمة: '+m.title,'#ffd23c');SFX.pickup();
  addMoney(m.reward,'مهمة '+m.title);
  missionIdx++;save.mission=missionIdx;persist();saveGame();
  setTimeout(()=>startMission(missionIdx),600);
}
function failMission(why){
  missionActive=false;clearFight();sideJob=null;raceState=null;
  toast('فشلات المهمة — '+why+'. عاود من علامة الدار.','#e74c3c');SFX.fail();
  setTimeout(()=>startMission(missionIdx),800);
}
function spawnFight(x,z,count){
  clearFight();
  for(let i=0;i<count;i++){
    const mesh=makeHuman(0x1c1c22,0x111116);
    mesh.position.set(x+rand(-8,8),0,z+rand(-8,8));scene.add(mesh);
    fightEnemies.push({mesh,hp:70,phase:rand(0,9),shootCd:rand(.6,1.6),dead:false,boss:missionIdx===4&&i===0});
    if(fightEnemies[i].boss){mesh.scale.setScalar(1.18);fightEnemies[i].hp=180}
    fightEnemies[i].boss=fightEnemies[i].boss||((missionIdx===4||missionIdx===8)&&i===0)
  }
}
function clearFight(){for(const e of fightEnemies)scene.remove(e.mesh);fightEnemies=[]}
// side jobs
function startTaxiJob(need,fromMission){
  sideJob={type:'taxi',need:need||3,done:0,fromMission:!!fromMission,stage:'pickup',tx:0,tz:0,timer:0};
  newFare();
}
function newFare(){
  const v=pick(roads),t=rand(-CITY+30,CITY-30);
  sideJob.tx=Math.random()<.5?v:t;sideJob.tz=Math.random()<.5?t:v;
  sideJob.stage=sideJob.stage==='pickup'?'pickup':'drop';
  objectiveMarker.position.set(sideJob.tx,30,sideJob.tz);objectiveMarker.visible=true;
  waypoint={x:sideJob.tx,z:sideJob.tz};
  setObjective('<b>طاكسي</b><br>'+(sideJob.stage==='pickup'?'سير جيب الزبون':'وصّل الزبون للوجهة')+' ('+(sideJob.done+1)+'/'+sideJob.need+')');
}
function startDelivery(){
  sideJob={type:'delivery',done:0,need:3,stage:'pickup',tx:-96,tz:36,fromMission:false};
  objectiveMarker.position.set(-96,30,36);objectiveMarker.visible=true;waypoint={x:-96,z:36};
  setObjective('<b>توصيل</b><br>جيب الطرد من حدا محل الأسلحة');
}
const RACE_POINTS=[[-300,328],[-120,328],[60,328],[240,328],[330,240],[330,60],[240,-60],[60,-60],[-120,-60],[-300,-60],[-330,120],[-330,300]];
function startRace(fromMission){
  raceState={idx:0,fromMission:!!fromMission,t0:performance.now()};
  objectiveMarker.position.set(RACE_POINTS[0][0],30,RACE_POINTS[0][1]);objectiveMarker.visible=true;
  waypoint={x:RACE_POINTS[0][0],z:RACE_POINTS[0][1]};
  setObjective('<b>سباق الكورنيش</b><br>النقطة 1/'+RACE_POINTS.length+' — خاصك تكون فسيارة!');
}

// ---------- input ----------
const keys={};let joyVec={x:0,y:0},sprintTouch=false,fireHeld=false,aimTouch=false;
let camYaw=Math.PI,camPitch=.3,camDist=7.6;
addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT')return;
  keys[e.code]=true;audio();
  if(mode==='lobby')return;
  if(e.code==='KeyE'){if(interactTarget&&!nearestCar(4.5))interactTarget.fn();else if(interactTarget&&insidePlace)interactTarget.fn();else toggleCar()}
  if(e.code==='KeyF')player.aiming=!player.aiming;
  if(e.code==='KeyR')reload();
  if(e.code==='KeyM')toggleMap();
  if(e.code==='KeyT'||e.code==='Enter'){e.preventDefault();toggleChat(true)}
  if(e.code==='Digit1')switchWeapon('fist');
  if(e.code==='Digit2')switchWeapon('pistol');
  if(e.code==='Digit3')switchWeapon('rifle');
  if(e.code==='Digit4')switchWeapon('shotgun');
  if(e.code==='KeyQ')switchWeapon(nextWeapon());
  if(e.code==='Space'){e.preventDefault();jump()}
  if(e.code==='KeyH'&&player.inCar)SFX.horn();
  if(e.code==='Escape'){togglePause()}
});
addEventListener('keyup',e=>keys[e.code]=false);
// camera drag (mouse + touch on right side) + fire-button drag aim
let dragCam=null;
canvas.addEventListener('pointerdown',e=>{audio();dragCam={id:e.pointerId,x:e.clientX,y:e.clientY}});
addEventListener('pointermove',e=>{
  if(dragCam&&e.pointerId===dragCam.id){
    camYaw-=(e.clientX-dragCam.x)*.0052;
    camPitch=clamp(camPitch+(e.clientY-dragCam.y)*.004,-.15,1.15);
    dragCam.x=e.clientX;dragCam.y=e.clientY;
  }
  if(fireDrag&&e.pointerId===fireDrag.id){
    camYaw-=(e.clientX-fireDrag.x)*.006;
    camPitch=clamp(camPitch+(e.clientY-fireDrag.y)*.0045,-.15,1.15);
    fireDrag.x=e.clientX;fireDrag.y=e.clientY;
  }
});
addEventListener('pointerup',e=>{if(dragCam&&e.pointerId===dragCam.id)dragCam=null;if(fireDrag&&e.pointerId===fireDrag.id){fireDrag=null;fireHeld=false;$('btn-fire').classList.remove('held')}});
canvas.addEventListener('wheel',e=>{camDist=clamp(camDist+Math.sign(e.deltaY)*1.2,5,16)},{passive:true});
canvas.addEventListener('mousedown',e=>{if(mode!=='lobby'&&e.button===0&&player.aiming)fireHeld=true});
addEventListener('mouseup',()=>{if(!fireDrag)fireHeld=false});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
// joystick
(function(){
  const joy=$('joy'),knob=$('joy-knob');let jid=null;
  function setKnob(dx,dy){knob.style.transform=`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`}
  joy.addEventListener('pointerdown',e=>{jid=e.pointerId;joy.setPointerCapture(jid);move(e);audio()});
  joy.addEventListener('pointermove',e=>{if(e.pointerId===jid)move(e)});
  const end=e=>{if(e.pointerId===jid){jid=null;joyVec={x:0,y:0};setKnob(0,0)}};
  joy.addEventListener('pointerup',end);joy.addEventListener('pointercancel',end);
  function move(e){
    const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    let dx=e.clientX-cx,dy=e.clientY-cy;const len=Math.hypot(dx,dy),max=r.width/2-8;
    if(len>max){dx*=max/len;dy*=max/len}
    joyVec={x:dx/max,y:dy/max};setKnob(dx,dy);
  }
})();
let fireDrag=null;
function bindBtn(id,down,up){
  const el=$(id);
  el.addEventListener('pointerdown',e=>{e.preventDefault();audio();el.classList.add('held');down(e)});
  const end=e=>{el.classList.remove('held');if(up)up(e)};
  el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);el.addEventListener('pointerleave',end);
}
bindBtn('btn-fire',e=>{fireHeld=true;fireDrag={id:e.pointerId,x:e.clientX,y:e.clientY};if(!player.inCar)player.aiming=true},
  ()=>{fireHeld=false;fireDrag=null});
bindBtn('btn-jump',()=>jump());
bindBtn('btn-enter',()=>toggleCar());
bindBtn('btn-aim',()=>{aimTouch=!aimTouch;player.aiming=aimTouch;$('btn-aim').classList.toggle('held',aimTouch)});
bindBtn('btn-weapon',()=>switchWeapon(nextWeapon()));
bindBtn('btn-sprint',()=>sprintTouch=true,()=>sprintTouch=false);
// driving buttons: steer left, pedals right — joystick hidden in car
const driveInput={left:false,right:false,gas:false,brake:false,handbrake:false,steer:0};
let lightsOn=false;
function bindHold(id,key,onDown){
  const el=$(id);
  const start=e=>{e.preventDefault();audio();el.classList.add('held');
    try{el.setPointerCapture(e.pointerId)}catch(err){}
    if(key)driveInput[key]=true;if(onDown)onDown()};
  const end=e=>{el.classList.remove('held');if(key)driveInput[key]=false};
  el.addEventListener('pointerdown',start);
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
}
bindHold('btn-steer-l','left');bindHold('btn-steer-r','right');
bindHold('btn-gas','gas');bindHold('btn-brake','brake');
bindHold('btn-handbrake','handbrake');
bindHold('btn-horn',null,()=>SFX.horn());
bindHold('btn-lights',null,()=>{lightsOn=!lightsOn;$('btn-lights').classList.toggle('held',lightsOn);
  toast(lightsOn?'شعلتي الضوء':'طفيتي الضوء')});
function jump(){
  if(player.inCar){SFX.horn();return}
  if(player.pos.y<=0.01&&!player.dead)player.velY=7.2;
}
function nextWeapon(){
  const owned=['fist',...Object.keys(WEAPONS).filter(w=>w!=='fist'&&save.weapons[w]?.owned)];
  return owned[(owned.indexOf(curWeapon)+1)%owned.length];
}
function switchWeapon(w){
  if(w!=='fist'&&!save.weapons[w]?.owned){toast('ما عندكش '+WEAPONS[w].name+' — شرّيه من محل الأسلحة','#ffb347');return}
  curWeapon=w;gunMesh.visible=w!=='fist';
  gunMesh.scale.set(1,1,w==='rifle'?1.9:w==='shotgun'?1.6:1);
  updateStats();
}
function reload(){
  const w=WEAPONS[curWeapon];if(!w.mag||reloading>0)return;
  const ammo=save.weapons[curWeapon]?.ammo||0;
  if(magLeft[curWeapon]>=w.mag||ammo<=0)return;
  reloading=.9;SFX.reload();
}
// gamepad
let padPrev=[];
function pollGamepad(dt){
  const gp=navigator.getGamepads?.()[0];if(!gp)return null;
  const ax=gp.axes,bt=gp.buttons.map(b=>b.pressed);
  const pressed=i=>bt[i]&&!padPrev[i];
  if(pressed(0))jump();
  if(pressed(2))toggleCar();
  if(pressed(3))switchWeapon(nextWeapon());
  if(pressed(9))togglePause();
  fireHeld=fireHeld||bt[7];
  player.aiming=bt[6]||aimTouch;
  camYaw-=(ax[2]||0)*dt*2.6;camPitch=clamp(camPitch+(ax[3]||0)*dt*1.8,-.15,1.15);
  padPrev=bt;
  return{x:Math.abs(ax[0])>.15?ax[0]:0,y:Math.abs(ax[1])>.15?ax[1]:0,sprint:bt[10]};
}

// ---------- cars interaction ----------
function nearestCar(maxD){
  let best=null,bd=(maxD||4.5)**2;
  for(const c of cars){
    if(c.driver&&c.driver!=='me')continue;
    const d=dist2(player.pos.x,player.pos.z,c.mesh.position.x,c.mesh.position.z);
    if(d<bd){bd=d;best=c}
  }
  return best;
}
function toggleCar(){
  if(mode==='lobby'||player.dead)return;
  if(player.inCar)exitCar();
  else{
    const c=nearestCar(5);if(!c){toast('قرّب من شي سيارة باش تركب','#9db4ff');return}
    enterCar(c);
  }
}
function enterCar(c){
  if(c.ai&&c.ai.police){addWanted(2)}
  if(c.ai&&!c.ai.police){c.ai=null;const i=traffic.indexOf(c);if(i>=0)traffic.splice(i,1);addWanted(1);toast('سرقتي سيارة!','#ffd23c')}
  player.inCar=c;c.driver='me';player.mesh.visible=false;SFX.door();document.body.classList.add('driving');
  if(!window.__headlight){const sp=new THREE.SpotLight(0xffeec0,0,55,.5,.5);sp.position.set(0,1,2);
    const tg=new THREE.Object3D();tg.position.set(0,0,26);sp.target=tg;window.__headlight=sp;window.__headlightTgt=tg}
  c.mesh.add(window.__headlight);c.mesh.add(window.__headlightTgt);
  $('speedo').style.display='block';
  toast('ركبتي '+CAR_TYPES[c.type].name+(c.type==='taxi'?' — قرّب من زبون ولا بدا خدمة الطاكسي من القائمة':''));
  if(c.type==='taxi'&&!sideJob&&!missionActive)startTaxiJob(3,false);
}
function exitCar(force){
  const c=player.inCar;if(!c)return;
  c.driver=null;c.speed=0;player.inCar=null;player.mesh.visible=true;document.body.classList.remove('driving');
  driveInput.left=driveInput.right=driveInput.gas=driveInput.brake=driveInput.handbrake=false;driveInput.steer=0;
  const side=new THREE.Vector3(1.8,0,0).applyAxisAngle(new THREE.Vector3(0,1,0),c.mesh.rotation.y);
  player.pos.set(c.mesh.position.x+side.x,0,c.mesh.position.z+side.z);
  const[ccx,ccz]=collide(player.pos.x,player.pos.z,.5);player.pos.x=ccx;player.pos.z=ccz;
  $('speedo').style.display='none';if(!force)SFX.door();
}

// ---------- combat ----------
function shoot(now){
  const w=WEAPONS[curWeapon];
  if(now-lastShot<w.rate||reloading>0||player.dead||player.inCar)return;
  if(curWeapon!=='fist'){
    if(magLeft[curWeapon]<=0){SFX.reload();reload();lastShot=now;return}
    magLeft[curWeapon]--;updateStats();
  }
  lastShot=now;
  if(curWeapon==='pistol')SFX.shot();else if(curWeapon==='rifle')SFX.rifle();
  else if(curWeapon==='shotgun')SFX.shotgun();else noiseBurst(.06,.2,900);
  const pellets=w.pellets||1;
  const origin=new THREE.Vector3(player.pos.x,1.55,player.pos.z);
  const fwd=new THREE.Vector3(-Math.sin(camYaw),0,-Math.cos(camYaw));
  player.ry=Math.atan2(fwd.x,fwd.z);
  for(let p=0;p<pellets;p++){
    const dir=fwd.clone();
    dir.x+=rand(-w.spread,w.spread);dir.z+=rand(-w.spread,w.spread);dir.y=rand(-w.spread,w.spread)-camPitch*.35;
    dir.normalize();
    let bestT=w.range,bestHit=null;
    const testSphere=(x,y,z,r,cb)=>{
      const oc=new THREE.Vector3(x-origin.x,y-origin.y,z-origin.z);
      const t=oc.dot(dir);if(t<0||t>bestT)return;
      const d2=oc.lengthSq()-t*t;
      if(d2<r*r){bestT=t;bestHit=cb}
    };
    for(const ped of peds)if(!ped.dead)testSphere(ped.mesh.position.x,1.1,ped.mesh.position.z,.62,()=>hitPed(ped,w,bestT));
    for(const e of fightEnemies)if(!e.dead)testSphere(e.mesh.position.x,1.1,e.mesh.position.z,.66,()=>hitEnemy(e,w,bestT));
    for(const c of cars)testSphere(c.mesh.position.x,.8,c.mesh.position.z,2.1,()=>hitCar(c,w,bestT));
    for(const id in remotes){const r=remotes[id];testSphere(r.pos.x,1.1,r.pos.z,.66,()=>hitRemote(r,w,bestT))}
    // building block
    for(let t=2;t<bestT;t+=3){
      const x=origin.x+dir.x*t,z=origin.z+dir.z*t;
      const cell=collGrid.get(Math.floor(x/60)+','+Math.floor(z/60));
      let blocked=false;
      if(cell)for(const c of cell)if(Math.abs(x-c.x)<c.hw&&Math.abs(z-c.z)<c.hd&&origin.y+dir.y*t<c.h){blocked=true;break}
      if(blocked){bestT=t;bestHit=null;break}
    }
    const end=origin.clone().add(dir.multiplyScalar(bestT));
    if(curWeapon!=='fist')tracer(new THREE.Vector3(player.pos.x+Math.sin(player.ry)*.6,1.45,player.pos.z+Math.cos(player.ry)*.6),end);
    puff(end.x,end.y,end.z,0xd8cfb8,2,.7,1,1);
    if(bestHit)bestHit();
  }
  if(mode==='online')netSend({t:'shot',x:player.pos.x,y:1.5,z:player.pos.z,dx:fwd.x,dy:0,dz:fwd.z,w:curWeapon});
  if(player.wanted===0&&Math.random()<.5&&curWeapon!=='fist')addWanted(1);
}
function falloff(w,d){return w.dmg*(d<18?1:Math.max(.35,1-(d-18)/(w.range)))}
function hitPed(ped,w,d){
  ped.hp-=falloff(w,d);ped.panic=6;puff(ped.mesh.position.x,1.3,ped.mesh.position.z,0xc0392b,6,1.5,2,1);
  if(ped.hp<=0&&!ped.dead){ped.dead=true;ped.respawn=14;addWanted(2);killfeed('ياسين ▸ مدني');
    if(Math.random()<.7)addMoney(Math.floor(rand(20,90)),'من الجيب')}
  else addWanted(1);
}
function hitEnemy(e,w,d){
  e.hp-=falloff(w,d);puff(e.mesh.position.x,1.3,e.mesh.position.z,0xc0392b,6,1.5,2,1);
  if(e.hp<=0&&!e.dead){e.dead=true;killfeed('ياسين ▸ '+(e.boss?'الريس':'رجل الريس'));
    addMoney(e.boss?500:Math.floor(rand(60,160)),'غنيمة');
    setTimeout(()=>{scene.remove(e.mesh)},4000)}
}
function hitCar(c,w,d){
  c.hp-=falloff(w,d)*.8;puff(c.mesh.position.x,1,c.mesh.position.z,0xffb347,5,2,2.4,1);
  if(c.ai&&c.ai.police)addWanted(1);
  if(c.hp<35)c.smoke=1;
  if(c.hp<=0&&!c.burnt){c.burnt=true;puff(c.mesh.position.x,1.2,c.mesh.position.z,0xff6a2a,26,3,5,2.4);SFX.crash();
    if(player.inCar===c)damagePlayer(35,'انفجار');addWanted(2)}
}
let hitmarkerT=null;
function showHitmarker(kill){
  const h=$('hitmarker');h.style.display='block';
  h.style.filter=kill?'hue-rotate(-35deg) saturate(2)':'none';
  clearTimeout(hitmarkerT);hitmarkerT=setTimeout(()=>h.style.display='none',kill?420:160);
}
function hitRemote(r,w,d){
  netSend({t:'hit',target:r.id,dmg:Math.round(falloff(w,d)),w:curWeapon});
  showHitmarker(false);
}

// ---------- interiors ----------
let insidePlace=null, interactTarget=null;
const INTERIORS={};
(function buildInteriors(){
  const defs={
    safehouse:{x:700,z:0,w:18,d:13,floor:0x8a6a4a,wall:0xe8dcc8},
    shop:{x:700,z:80,w:18,d:13,floor:0x4a4f5a,wall:0x9aa4b8},
    garage:{x:700,z:170,w:24,d:18,floor:0x555a60,wall:0xb8bcc2},
  };
  const mat=c=>new THREE.MeshLambertMaterial({color:c});
  for(const k in defs){
    const d=defs[k],g=new THREE.Group();
    const floor=new THREE.Mesh(new THREE.BoxGeometry(d.w,.2,d.d),mat(d.floor));
    floor.position.set(d.x,-.1,d.z);floor.receiveShadow=true;g.add(floor);
    const wallH=4.6,t=.4;
    const mkWall=(x,z,w,dd)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,wallH,dd),mat(d.wall));
      m.position.set(x,wallH/2,z);m.receiveShadow=true;g.add(m);addCollider(x,z,w/2,dd/2,wallH)};
    mkWall(d.x,d.z-d.d/2,d.w,t);mkWall(d.x,d.z+d.d/2,d.w,t);
    mkWall(d.x-d.w/2,d.z,t,d.d);mkWall(d.x+d.w/2,d.z,t,d.d);
    // ceiling beams (no full ceiling: camera stays free)
    for(let i=-1;i<=1;i++){const b=new THREE.Mesh(new THREE.BoxGeometry(d.w,.3,.5),mat(0x6a5a44));
      b.position.set(d.x,wallH+.1,d.z+i*d.d/3);g.add(b)}
    const box=(x,z,w,h,dd,c,y)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,dd),mat(c));
      m.position.set(d.x+x,(y||0)+h/2,d.z+z);m.castShadow=true;g.add(m);
      if(h>1)addCollider(d.x+x,d.z+z,w/2,dd/2,h);return m};
    if(k==='safehouse'){
      box(-5,-4,4.6,.8,2.2,0x3b6fe0);            // bed
      box(-5,-4,4.6,.25,2.2,0xf2f2f2,.8);
      box(5.5,-4.5,3.4,1.5,.6,0x6a4a2c);          // wardrobe
      box(0,4.8,4.4,.9,1,0x7a5a3c);               // table
      const tv=box(6.8,2,.3,1.7,3,0x14181f,1.1);  // TV
      const scr=new THREE.Mesh(new THREE.PlaneGeometry(2.7,1.45),new THREE.MeshBasicMaterial({color:0x2a6a9e}));
      scr.position.set(d.x+6.6,2.1,d.z+2);scr.rotation.y=-Math.PI/2;g.add(scr);
      box(-6.5,4.5,2.6,1,.9,0xc0392b);            // sofa
    }else if(k==='shop'){
      box(0,-3.6,9,1.15,1.1,0x2c3242);            // counter
      for(let i=0;i<4;i++){box(-6.6+i*4.4,5.6,3.6,1.7,.7,0x3a4152); // shelves
        for(let j=0;j<3;j++)box(-7.6+i*4.4+j*1.1,5.5,.8,.55,.5,[0xc0392b,0x2471a3,0x229954,0xd4ac0d][(i+j)%4],1.7)}
      for(let i=0;i<6;i++){                        // guns on wall
        const gun=new THREE.Mesh(new THREE.BoxGeometry(.12,.3,1.5),mat(0x1c1c22));
        gun.position.set(d.x-6.5+i*2.6,2.7,d.z+6.1);g.add(gun);
      }
      const scv=document.createElement('canvas');scv.width=512;scv.height=80;
      const sg=scv.getContext('2d');sg.fillStyle='#ffb347';sg.fillRect(0,0,512,80);
      sg.fillStyle='#241300';sg.font='bold 44px sans-serif';sg.textAlign='center';
      sg.fillText('محل الأسلحة',256,56);
      const stex=new THREE.CanvasTexture(scv);stex.colorSpace=THREE.SRGBColorSpace;
      const sign=new THREE.Mesh(new THREE.PlaneGeometry(6,.95),new THREE.MeshBasicMaterial({map:stex}));
      sign.position.set(d.x,3.7,d.z+6.25);sign.rotation.y=Math.PI;g.add(sign);
    }else if(k==='garage'){
      box(-8,-6,4,1.1,1.6,0xc0392b);              // tool bench
      box(8.5,-6,3,2.6,1,0x707b8c);               // shelves
      for(let i=0;i<4;i++){                        // tyre stacks
        const tyre=new THREE.Mesh(new THREE.TorusGeometry(.55,.24,8,18),mat(0x181818));
        tyre.rotation.x=Math.PI/2;tyre.position.set(d.x+9.5,.3+i*.5,d.z+5);g.add(tyre);
      }
      const lift=box(0,1,5.4,.18,3,0xf5b301);     // lift platform
      const sign=new THREE.Mesh(new THREE.BoxGeometry(7,1,.15),new THREE.MeshBasicMaterial({color:0x3b9be0}));
      sign.position.set(d.x,3.9,d.z+8.7);g.add(sign);
    }
    const lamp=new THREE.PointLight(0xffe2b0,0,34,1.6);
    lamp.position.set(d.x,4.1,d.z);g.add(lamp);
    g.visible=false;scene.add(g);
    INTERIORS[k]={...d,group:g,lamp,exit:{x:d.x,z:d.z+d.d/2-1.6}};
  }
})();
function enterInterior(key){
  const it=INTERIORS[key];if(!it||insidePlace)return;
  insidePlace={key,label:PLACES[key].label,returnPos:{x:player.pos.x,z:player.pos.z}};
  it.group.visible=true;it.lamp.intensity=90;
  if(player.inCar&&key==='garage'){
    player.inCar.mesh.position.set(it.x,0,it.z+1);player.inCar.mesh.rotation.y=0;player.inCar.speed=0;
    player.pos.set(it.x,0,it.z+1);
  }else{
    if(player.inCar)exitCar(true);
    player.pos.set(it.x,0,it.z+it.d/2-3);
  }
  camYaw=Math.PI;camCurDist=5;
  toast('دخلتي: '+PLACES[key].label,'#ffd23c');SFX.door();
  if(key==='safehouse'){player.hp=Math.min(100,player.hp+30);saveGame();updateStats()}
}
function exitInterior(){
  if(!insidePlace)return;
  const it=INTERIORS[insidePlace.key];
  it.group.visible=false;it.lamp.intensity=0;
  const back=insidePlace.returnPos;insidePlace=null;
  if(player.inCar){
    player.inCar.mesh.position.set(back.x+4,0,back.z+4);player.inCar.speed=0;
    player.pos.set(back.x+4,0,back.z+4);
  }else player.pos.set(back.x,0,back.z+3.5);
  camCurDist=7.6;SFX.door();
}
// shop / service menu (used inside shop + garage, and wardrobe in safehouse)
function openShopMenu(title,items){
  $('shop-title').textContent=title;
  const wrap=$('shop-items');wrap.innerHTML='';
  for(const it of items){
    const b=document.createElement('button');b.className='shop-item';
    const left=document.createElement('span');
    left.innerHTML='';left.appendChild(document.createTextNode(it.label));
    if(it.sub){const sm=document.createElement('small');sm.textContent=it.sub;left.appendChild(sm)}
    b.appendChild(left);
    if(it.price!==undefined){const p=document.createElement('span');p.className='price';
      p.textContent=it.price?it.price+' درهم':'مجاناً';b.appendChild(p)}
    b.disabled=!!it.disabled;
    b.addEventListener('click',()=>{audio();it.fn();openShopMenu(title,items.map(x=>x.refresh?x.refresh():x))});
    wrap.appendChild(b);
  }
  $('shop-menu').classList.add('open');
}
function closeShopMenu(){$('shop-menu').classList.remove('open')}
$('shop-close').addEventListener('click',closeShopMenu);
function shopItems(){
  const items=[];
  for(const w of['rifle','shotgun','pistol']){
    const owned=save.weapons[w]?.owned;
    items.push({label:WEAPONS[w].name,sub:owned?'عندك — ذخيرة: '+(save.weapons[w].ammo||0):'سلاح جديد',
      price:owned?0:WEAPONS[w].price,disabled:!owned&&player.money<WEAPONS[w].price,
      fn:()=>{if(!owned){save.weapons[w]={owned:true,ammo:WEAPONS[w].mag*4};
          addMoney(-WEAPONS[w].price,'شريتي '+WEAPONS[w].name);magLeft[w]=WEAPONS[w].mag;switchWeapon(w)}
        else{save.weapons[w].ammo+=WEAPONS[w].mag*2;toast('زدتي ذخيرة '+WEAPONS[w].name)}
        persist();updateStats()}});
  }
  items.push({label:'ذخيرة + درع كامل',sub:'لجميع الأسلحة اللي عندك',price:150,
    disabled:player.money<150,
    fn:()=>{for(const w in WEAPONS)if(WEAPONS[w].mag&&save.weapons[w]?.owned)save.weapons[w].ammo+=WEAPONS[w].mag*2;
      player.armor=100;addMoney(-150,'ذخيرة + درع');persist();updateStats()}});
  return items;
}
function garageItems(){
  return [
   {label:'صباغة وتصليح',sub:'كيمسح نجوم المطاردة',price:120,
    disabled:!player.inCar||player.money<120,
    fn:()=>{addMoney(-120,'صباغة وتصليح');player.inCar.hp=100;player.inCar.smoke=0;player.inCar.burnt=false;
      player.wanted=0;clearPolice();updateStats();toast('السيارة تصبغات — الشرطة ما بقاتش عارفاك','#2ecc71')}},
   {label:'صباغة جديدة (لون عشوائي)',sub:'بدّل لون سيارتك',price:80,
    disabled:!player.inCar||player.money<80,
    fn:()=>{addMoney(-80,'صباغة');player.inCar.color=pick(carColors);player.inCar.realDone=false;upgradeCars();
      toast('لون جديد للسيارة','#3b9be0')}},
  ];
}
function safehouseItems(){
  return [
   {label:'نعس وارتاح',sub:'صحة كاملة + حفظ + الوقت كيدوز',price:0,
    fn:()=>{player.hp=100;timeOfDay=(timeOfDay+6)%24;saveGame();updateStats();toast('فقتي مرتاح — تحفظ التقدم','#2ecc71')}},
   {label:'بدّل لون الملابس',sub:'من الخزانة',price:0,
    fn:()=>{const i=SWATCHES.indexOf(player.color);
      player.color=SWATCHES[(i+1)%SWATCHES.length];save.color=player.color;persist();
      const pm=makeRealHuman('man',new THREE.Color(player.color).getHex());
      if(pm){pm.position.copy(player.pos);pm.rotation.y=player.ry;
        let hand=null;pm.traverse(o=>{if(o.isBone&&o.name==='RightHand')hand=o});
        if(hand){hand.add(gunMesh);gunMesh.position.set(0,.02,.1);gunMesh.rotation.set(Math.PI/2,0,0);gunMesh.scale.setScalar(.8)}
        scene.remove(player.mesh);player.mesh=pm;scene.add(pm)}
      toast('لبسة جديدة','#ffd23c')}},
   {label:'حفظ التقدم',price:0,fn:()=>{saveGame();toast('تحفظ التقدم','#2ecc71')}},
  ];
}
function updateInteract(){
  let target=null;
  if(insidePlace){
    const it=INTERIORS[insidePlace.key];
    if(dist2(player.pos.x,player.pos.z,it.exit.x,it.exit.z)<20)
      target={label:'اخرج من '+PLACES[insidePlace.key].label,fn:exitInterior};
    else if(insidePlace.key==='shop'&&dist2(player.pos.x,player.pos.z,it.x,it.z-2)<30)
      target={label:'شري من محل الأسلحة',fn:()=>openShopMenu('محل الأسلحة',shopItems())};
    else if(insidePlace.key==='garage'&&dist2(player.pos.x,player.pos.z,it.x,it.z+1)<60)
      target={label:'خدمات الكراج',fn:()=>openShopMenu('الكراج — صباغة وتصليح',garageItems())};
    else if(insidePlace.key==='safehouse'&&dist2(player.pos.x,player.pos.z,it.x,it.z)<60)
      target={label:'الدار: نوم / ملابس / حفظ',fn:()=>openShopMenu('دار ياسين',safehouseItems())};
  }else{
    for(const k of['safehouse','shop','garage']){
      const p=PLACES[k];
      if(dist2(player.pos.x,player.pos.z,p.x,p.z)<26){
        target={label:'دخل: '+p.label,fn:()=>enterInterior(k)};break;
      }
    }
  }
  interactTarget=target;
  const btn=$('btn-interact');
  if(target){btn.textContent=target.label;btn.style.display='block'}
  else btn.style.display='none';
}
$('btn-interact').addEventListener('click',()=>{audio();if(interactTarget)interactTarget.fn()});

// ---------- places / economy ----------
let placeCd=0;
function checkPlaces(dt){
  updateInteract();
  if(insidePlace)return;
  placeCd-=dt;if(placeCd>0)return;
  for(const k in PLACES){
    const p=PLACES[k];
    if(dist2(player.pos.x,player.pos.z,p.x,p.z)>16)continue;
    placeCd=1.2;
    if(k==='shop'){toast('محل الأسلحة: ضغط زر الدخول باش تشري من الداخل','#ffb347')}
    else if(k==='garage'){toast(player.inCar?'الكراج: دخل بالسيارة للصباغة والتصليح':'الكراج: جي بسيارة ودخل بيها','#3b9be0')}
    else if(k==='food'){
      if(player.hp<100&&player.money>=40){addMoney(-40,'ماكلة');player.hp=Math.min(100,player.hp+55);updateStats();toast('صحتك رجعات','#ff7a3c')}
      else toast('مطعم الشاطئ: وجبة بـ40 درهم كترجع الصحة','#ff7a3c');
    }
    else if(k==='safehouse'){
      player.hp=Math.min(100,player.hp+30);saveGame();updateStats();
      if(!missionActive&&missionIdx<MISSIONS.length)beginMission();
      else toast('دارك — التقدم تحفظ','#2ecc71');
    }
    else if(k==='hospital'){if(player.hp<100){player.hp=Math.min(100,player.hp+40);updateStats();toast('المستشفى: تعالجتي شوية')}}
    else if(k==='police'){toast('الكوميسارية — رد بالك، الشرطة حداك','#8fb0ff')}
    break;
  }
  // collectibles
  for(const c of collectibles){
    if(c.taken)continue;
    if(dist2(player.pos.x,player.pos.z,c.x,c.z)<6.5){
      c.taken=true;c.mesh.visible=false;save.collect.push(c.id);persist();
      SFX.pickup();addMoney(100,'نجمة ذهبية '+save.collect.length+'/30');
    }
  }
}

// ---------- minimap / full map ----------
const mm=$('minimap').getContext('2d');
function drawMinimap(){
  const S=256,range=170,sc=S/range;
  mm.fillStyle='#1a5f8e';mm.fillRect(0,0,S,S);
  mm.save();mm.translate(S/2,S/2);mm.rotate(camYaw);
  const ox=-player.pos.x*sc,oz=-player.pos.z*sc;
  mm.fillStyle='#4a6b3a';mm.fillRect(ox-550*sc,oz-550*sc,1100*sc,1100*sc);
  mm.fillStyle='#8d8674';mm.fillRect(ox-(CITY+16)*sc,oz-(CITY+16)*sc,(CITY*2+32)*sc,(CITY*2+32)*sc);
  mm.fillStyle='#5d8a47';mm.beginPath();mm.arc(ox+230*sc,oz+170*sc,95*sc,0,7);mm.fill();
  mm.fillStyle='#57a8c9';mm.beginPath();mm.arc(ox+230*sc,oz+170*sc,26*sc,0,7);mm.fill();
  mm.fillStyle='#1a5f8e';mm.fillRect(ox-700*sc,oz+345*sc,1400*sc,400*sc); // sea south
  mm.fillStyle='#1a5f8e';mm.fillRect(ox-700*sc,oz-700*sc,255*sc,1400*sc); // sea west
  mm.fillStyle='#e8d29a';mm.fillRect(ox-550*sc,oz+330*sc,1100*sc,18*sc);
  mm.strokeStyle='#454b55';mm.lineWidth=Math.max(3,ROAD_W*sc);
  for(const v of roads){
    mm.beginPath();mm.moveTo(ox+v*sc,oz-CITY*sc);mm.lineTo(ox+v*sc,oz+CITY*sc);mm.stroke();
    mm.beginPath();mm.moveTo(ox-CITY*sc,oz+v*sc);mm.lineTo(ox+CITY*sc,oz+v*sc);mm.stroke();
  }
  // GPS line
  const target=waypoint;
  if(target){
    mm.strokeStyle='#ffd23c';mm.lineWidth=3;mm.setLineDash([7,5]);
    mm.beginPath();mm.moveTo(0,0);mm.lineTo(ox+target.x*sc,oz+target.z*sc);mm.stroke();mm.setLineDash([]);
    mm.fillStyle='#ffd23c';mm.beginPath();mm.arc(ox+target.x*sc,oz+target.z*sc,6,0,7);mm.fill();
  }
  for(const k in PLACES){const p=PLACES[k];mm.fillStyle='#'+p.color.toString(16).padStart(6,'0');
    mm.beginPath();mm.arc(ox+p.x*sc,oz+p.z*sc,4,0,7);mm.fill()}
  for(const c of police){mm.fillStyle=(performance.now()/300|0)%2?'#ff3333':'#3366ff';
    mm.beginPath();mm.arc(ox+c.mesh.position.x*sc,oz+c.mesh.position.z*sc,4.5,0,7);mm.fill()}
  for(const id in remotes){const r=remotes[id];mm.fillStyle=r.color||'#fff';
    mm.beginPath();mm.arc(ox+r.pos.x*sc,oz+r.pos.z*sc,4.5,0,7);mm.fill();
    mm.strokeStyle='#fff';mm.lineWidth=1.4;mm.stroke()}
  mm.restore();
  // player arrow
  mm.save();mm.translate(S/2,S/2);
  mm.fillStyle='#fff';mm.strokeStyle='#000';mm.lineWidth=1.5;
  mm.beginPath();mm.moveTo(0,-9);mm.lineTo(6,7);mm.lineTo(0,3);mm.lineTo(-6,7);mm.closePath();mm.fill();mm.stroke();
  mm.restore();
  mm.fillStyle='#fff';mm.font='bold 15px sans-serif';mm.textAlign='center';
  const nx=S/2+Math.sin(camYaw)*104,ny=S/2-Math.cos(camYaw)*104;
  mm.fillText('N',nx,ny+5);
}
function drawFullMap(){
  const cv=$('fullmap-canvas'),g=cv.getContext('2d'),S=900,sc=S/1000;
  const px=v=>(v+500)*sc;
  g.fillStyle='#1a5f8e';g.fillRect(0,0,S,S);
  g.fillStyle='#7d9b5e';g.fillRect(px(-445),px(-470),890*sc,815*sc);
  g.fillStyle='#e8d29a';g.fillRect(px(-445),px(330),890*sc,40*sc);
  g.fillStyle='#b8b0a0';g.fillRect(px(-376),px(-376),752*sc,752*sc);
  g.fillStyle='#6f9e52';g.beginPath();g.arc(px(230),px(170),95*sc,0,7);g.fill();
  g.fillStyle='#c9c2b4';g.fillRect(px(-445),px(-376),70*sc,752*sc);
  g.strokeStyle='#3c4048';g.lineWidth=ROAD_W*sc;
  for(const v of roads){
    g.beginPath();g.moveTo(px(v),px(-CITY));g.lineTo(px(v),px(CITY));g.stroke();
    g.beginPath();g.moveTo(px(-CITY),px(v));g.lineTo(px(CITY),px(v));g.stroke();
  }
  g.font='bold 21px sans-serif';g.textAlign='center';
  for(const d of DISTRICTS){g.fillStyle='rgba(0,0,0,.45)';g.fillText(d.name,px(d.x)+1,px(d.z)+1);
    g.fillStyle='#fff';g.fillText(d.name,px(d.x),px(d.z))}
  for(const k in PLACES){const p=PLACES[k];g.fillStyle='#'+p.color.toString(16).padStart(6,'0');
    g.beginPath();g.arc(px(p.x),px(p.z),8,0,7);g.fill();g.strokeStyle='#fff';g.lineWidth=2;g.stroke();
    g.fillStyle='#fff';g.font='bold 16px sans-serif';g.fillText(p.label,px(p.x),px(p.z)-14)}
  if(waypoint){g.strokeStyle='#ffd23c';g.lineWidth=4;g.setLineDash([10,7]);
    g.beginPath();g.moveTo(px(player.pos.x),px(player.pos.z));g.lineTo(px(waypoint.x),px(waypoint.z));g.stroke();g.setLineDash([]);
    g.fillStyle='#ffd23c';g.beginPath();g.arc(px(waypoint.x),px(waypoint.z),10,0,7);g.fill()}
  for(const id in remotes){const r=remotes[id];g.fillStyle=r.color||'#fff';
    g.beginPath();g.arc(px(r.pos.x),px(r.pos.z),8,0,7);g.fill();
    g.fillStyle='#fff';g.font='bold 15px sans-serif';g.fillText(r.name,px(r.pos.x),px(r.pos.z)-13)}
  g.fillStyle='#ff8a3c';g.strokeStyle='#fff';g.lineWidth=3;
  g.beginPath();g.arc(px(player.pos.x),px(player.pos.z),11,0,7);g.fill();g.stroke();
}
let mapOpen=false;
function toggleMap(force){
  mapOpen=force!==undefined?force:!mapOpen;
  $('fullmap').classList.toggle('open',mapOpen);
  if(mapOpen)drawFullMap();
}
$('btn-map').addEventListener('click',()=>toggleMap());
$('fullmap-close').addEventListener('click',()=>toggleMap(false));
$('fullmap-canvas').addEventListener('click',e=>{
  const r=e.target.getBoundingClientRect();
  const x=((e.clientX-r.left)/r.width)*1000-500;
  const z=((e.clientY-r.top)/r.height)*1000-500;
  waypoint={x:clamp(x,-440,440),z:clamp(z,-440,400)};
  waypointMarker.position.set(waypoint.x,30,waypoint.z);waypointMarker.visible=true;
  toast('تحطات علامة GPS — تبع الخط الأصفر');drawFullMap();
});

// ---------- day/night + weather ----------
let timeOfDay=10.5,weather='sun';
const rainGeo=new THREE.BufferGeometry();
(function(){
  const N=900,pos=new Float32Array(N*3);
  for(let i=0;i<N;i++){pos[i*3]=rand(-60,60);pos[i*3+1]=rand(0,45);pos[i*3+2]=rand(-60,60)}
  rainGeo.setAttribute('position',new THREE.BufferAttribute(pos,3));
})();
const rain=new THREE.Points(rainGeo,new THREE.PointsMaterial({color:0xaaccee,size:.32,transparent:true,opacity:.65}));
rain.visible=false;scene.add(rain);
const skyDay=new THREE.Color(0x87b8e8),skyDusk=new THREE.Color(0xf2a65e),skyNight=new THREE.Color(0x0b1230),skyRain=new THREE.Color(0x5a6a7d),_skyTmp=new THREE.Color();
let _clockShown='';
function updateSky(dt){
  timeOfDay=(timeOfDay+dt/60)%24; // 1 game hour per real minute
  const ang=((timeOfDay-6)/12)*Math.PI; // sunrise 6, sunset 18
  const elev=Math.sin(ang);
  const dayF=clamp(elev*1.6+.25,0,1);
  const sky=_skyTmp;
  if(weather==='rain')sky.copy(skyRain).multiplyScalar(.35+dayF*.65);
  else if(elev>-.08&&elev<.32)sky.copy(skyDusk).lerp(skyDay,clamp(elev/.32,0,1));
  else sky.copy(skyNight).lerp(skyDay,dayF);
  scene.background.copy(sky);scene.fog.color.copy(sky);
  scene.fog.near=weather==='rain'?60:180;
  sun.intensity=2.3*clamp(elev,0,1)*(weather==='rain'?.35:1);
  sun.position.set(player.pos.x+Math.cos(ang)*220,Math.max(24,elev*260),player.pos.z+90);
  sun.target.position.copy(player.pos);
  moon.intensity=.35*(1-dayF);
  moon.position.set(player.pos.x-120,180,player.pos.z-60);
  hemi.intensity=.28+dayF*.72;
  const night=dayF<.45;
  if(window.__lampMat)window.__lampMat.color.setHex(night?0xffd98a:0x888888);
  if(window.__headlight)window.__headlight.intensity=(night||lightsOn)&&player.inCar?260:0;
  const hh=Math.floor(timeOfDay),mmn=Math.floor((timeOfDay-hh)*60);
  const clockTxt=(night?'الليل ':'النهار ')+String(hh).padStart(2,'0')+':'+String(mmn).padStart(2,'0')+(weather==='rain'?' · شتا':'');
  if(clockTxt!==_clockShown){_clockShown=clockTxt;$('clock').textContent=clockTxt}
  if(weather==='rain'){
    rain.visible=true;rain.position.set(player.pos.x,0,player.pos.z);
    const p=rainGeo.attributes.position;
    for(let i=0;i<p.count;i++){let y=p.getY(i)-dt*34;if(y<0)y=45;p.setY(i,y)}
    p.needsUpdate=true;
  }else rain.visible=false;
  sea.position.y=-.6+Math.sin(performance.now()/1400)*.12;
  if(window.__lighthouse)window.__lighthouse.userData.lamp.material.color.setHex(night?0xffe9a8:0xcccccc);
}

// ---------- simulation ----------
let emoteT=0,emoteKind='dance';
function updatePlayer(dt,now){
  const pad=pollGamepad(dt);
  let ix=joyVec.x,iy=joyVec.y;
  if(keys.KeyW||keys.ArrowUp)iy-=1;if(keys.KeyS||keys.ArrowDown)iy+=1;
  if(keys.KeyA||keys.ArrowLeft)ix-=1;if(keys.KeyD||keys.ArrowRight)ix+=1;
  if(pad&&(pad.x||pad.y)){ix=pad.x;iy=pad.y}
  const sprint=keys.ShiftLeft||keys.ShiftRight||sprintTouch||(pad&&pad.sprint);
  if(player.inCar){updateDriving(dt,ix,iy,sprint);return}
  const len=Math.hypot(ix,iy);
  const speedBase=player.aiming?3.4:sprint?9.2:5.6;
  let moving=false;
  if(len>.12&&!player.dead){
    moving=true;
    const nx=ix/Math.max(1,len),ny=iy/Math.max(1,len);
    // camera-relative: forward = -iy along camYaw
    const fwd={x:-Math.sin(camYaw),z:-Math.cos(camYaw)};
    const right={x:-fwd.z,z:fwd.x};
    const mx=(fwd.x*-ny+right.x*nx),mz=(fwd.z*-ny+right.z*nx);
    const ml=Math.hypot(mx,mz)||1;
    player.pos.x+=mx/ml*speedBase*Math.min(1,len)*dt;
    player.pos.z+=mz/ml*speedBase*Math.min(1,len)*dt;
    if(!player.aiming)player.ry=Math.atan2(mx,mz);
    player.phase+=dt*(sprint?13:9.5);
  }
  if(player.aiming&&!player.dead){
    player.ry=Math.atan2(-Math.sin(camYaw),-Math.cos(camYaw));
  }
  // gravity / jump / swim bounds
  if(player.pos.y>0||player.velY>0){player.velY-=22*dt;player.pos.y+=player.velY*dt;
    if(player.pos.y<0){player.pos.y=0;player.velY=0}}
  if(!insidePlace){player.pos.x=clamp(player.pos.x,-448,448);player.pos.z=clamp(player.pos.z,-448,408)}
  const[cx,cz]=collide(player.pos.x,player.pos.z,.5);player.pos.x=cx;player.pos.z=cz;
  player.mesh.position.copy(player.pos);
  player.mesh.rotation.y=player.ry;
  if(emoteT>0){emoteT-=dt;
    if(emoteKind==='dance'){player.mesh.position.y=Math.abs(Math.sin(now*7))*.5;player.mesh.rotation.y+=dt*7}
    else if(emoteKind==='cheer'){player.mesh.position.y=Math.abs(Math.sin(now*9))*.65}
    else if(emoteKind==='sit'){player.mesh.position.y=-.55;player.mesh.scale.y=.78}
    else if(emoteKind==='wave'){player.mesh.rotation.y=player.ry+Math.sin(now*6)*.35}
    if(emoteT<=0){player.mesh.scale.y=1;player.mesh.position.y=player.pos.y}
  }
  animateHuman(player.mesh,player.phase,moving?(sprint?1:.65):0,player.aiming,player.dead);
  gunMesh.visible=curWeapon!=='fist';
  if(reloading>0){reloading-=dt;
    if(reloading<=0){const w=WEAPONS[curWeapon];const need=w.mag-magLeft[curWeapon];
      const take=Math.min(need,save.weapons[curWeapon].ammo);
      magLeft[curWeapon]+=take;save.weapons[curWeapon].ammo-=take;persist();updateStats()}}
  if(fireHeld&&(WEAPONS[curWeapon].auto||curWeapon==='fist'||true))shoot(now);
  if(!WEAPONS[curWeapon].auto&&fireHeld&&now-lastShot>WEAPONS[curWeapon].rate+.18)fireHeld=fireDrag?fireHeld:false;
  $('crosshair').style.display=player.aiming?'block':'none';
  // regen slowly when calm
  if(player.wanted===0&&player.hp>0&&player.hp<100){const before=Math.round(player.hp);player.hp=Math.min(100,player.hp+dt*1.1);if(Math.round(player.hp)!==before)updateStats()}
}
function updateDriving(dt,ix,iy,sprint){
  const c=player.inCar,t=CAR_TYPES[c.type];
  const btnThrottle=(driveInput.gas?1:0)-(driveInput.brake?1:0);
  const keyThrottle=(keys.KeyW?1:0)-(keys.KeyS?1:0);
  const throttle=btnThrottle||keyThrottle||(matchMedia('(pointer:fine)').matches?-iy:0);
  const btnSteer=(driveInput.right?1:0)-(driveInput.left?1:0);
  // smooth steering with return-to-centre when released
  driveInput.steer=lerp(driveInput.steer,btnSteer,Math.min(1,dt*(btnSteer?7:9)));
  const steerIn=clamp(driveInput.steer+((keys.KeyD?1:0)-(keys.KeyA?1:0))+
    (matchMedia('(pointer:fine)').matches?ix:0),-1,1);
  const handbrake=keys.Space||driveInput.handbrake;
  if(c.burnt){c.speed=lerp(c.speed,0,dt*2)}
  else{
    if(throttle>0)c.speed+=t.accel*throttle*dt*(1-Math.max(0,c.speed)/t.top);
    else if(throttle<0){if(c.speed>1)c.speed-=26*dt;else c.speed=Math.max(-13,c.speed-10*dt)}
    else c.speed=lerp(c.speed,0,dt*.55);
    if(handbrake)c.speed=lerp(c.speed,0,dt*2.6);
  }
  c.speed=clamp(c.speed,-14,t.top*(sprint?1.12:1));
  const steerMax=.62/(1+Math.abs(c.speed)*.045);
  c.steer=lerp(c.steer,clamp(steerIn,-1,1)*steerMax,dt*7);
  if(Math.abs(c.speed)>.2){
    c.mesh.rotation.y-=c.steer*dt*(c.speed*.16)*(handbrake?1.7:1);
  }
  const ry=c.mesh.rotation.y;
  let nx=c.mesh.position.x+Math.sin(ry)*c.speed*dt;
  let nz=c.mesh.position.z+Math.cos(ry)*c.speed*dt;
  if(!insidePlace){nx=clamp(nx,-448,448);nz=clamp(nz,-448,408)}
  const[ccx,ccz]=collide(nx,nz,1.55);
  if(Math.abs(ccx-nx)>.01||Math.abs(ccz-nz)>.01){
    if(Math.abs(c.speed)>11){SFX.crash();c.hp-=Math.abs(c.speed)*.7;puff(nx,1,nz,0xffb347,10,2.6,3,1.6);
      damagePlayer(Math.abs(c.speed)*.35,'حادثة');if(c.hp<35)c.smoke=1}
    c.speed*=.25;
  }
  c.mesh.position.x=ccx;c.mesh.position.z=ccz;
  // run over peds/enemies
  if(Math.abs(c.speed)>6){
    for(const ped of peds)if(!ped.dead&&dist2(ccx,ccz,ped.mesh.position.x,ped.mesh.position.z)<4.4)hitPed(ped,{dmg:70,range:10},0);
    for(const e of fightEnemies)if(!e.dead&&dist2(ccx,ccz,e.mesh.position.x,e.mesh.position.z)<4.4)hitEnemy(e,{dmg:70,range:10},0);
  }
  for(const w of c.wheels)w.rotation.x+=c.speed*dt/.37;
  c.mesh.rotation.z=lerp(c.mesh.rotation.z,-c.steer*Math.abs(c.speed)*.004,dt*5);
  player.pos.set(ccx,0,ccz);player.ry=ry;
  const kmh=Math.abs(Math.round(c.speed*3.6));if(kmh!==c._kmh){c._kmh=kmh;$('speedo').innerHTML=kmh+' <small>كم/س</small>'}
  if(c.smoke&&Math.random()<.5)puff(ccx,1.1,ccz,c.hp<15?0x333333:0x999999,2,.5,3,2.2);
  if(fireHeld&&keys.KeyH)SFX.horn();
}
function updateTraffic(dt){
  for(const c of traffic){
    const ai=c.ai;if(!ai)continue;
    let sp=ai.speed;
    // brake for player / obstacle ahead
    const p=c.mesh.position;
    const ahead={x:p.x+Math.sin(c.mesh.rotation.y)*9,z:p.z+Math.cos(c.mesh.rotation.y)*9};
    if(dist2(ahead.x,ahead.z,player.pos.x,player.pos.z)<20)sp=0;
    c.speed=lerp(c.speed||0,sp,dt*1.6);
    if(ai.vert){p.z+=ai.dir*c.speed*dt;c.mesh.rotation.y=ai.dir>0?0:Math.PI;
      if(Math.abs(p.z)>CITY+16){ai.dir*=-1;p.x=ai.v+ai.dir*3.4}}
    else{p.x+=ai.dir*c.speed*dt;c.mesh.rotation.y=ai.dir>0?Math.PI/2:-Math.PI/2;
      if(Math.abs(p.x)>CITY+16){ai.dir*=-1;p.z=ai.v-ai.dir*3.4}}
    for(const w of c.wheels)w.rotation.x+=c.speed*dt/.37;
  }
}
function updatePeds(dt){
  for(const ped of peds){
    if(ped.dead){animateHuman(ped.mesh,0,0,false,true);ped.respawn-=dt;
      if(ped.respawn<=0){ped.dead=false;ped.hp=60;ped.mesh.rotation.x=0;
        ped.mesh.position.set(pick(roads)+8,0,rand(-CITY,CITY))}continue}
    const sp=ped.panic>0?5.2:ped.speed;
    if(ped.panic>0)ped.panic-=dt;
    if(ped.vert){ped.mesh.position.z+=ped.dir*sp*dt;ped.mesh.rotation.y=ped.dir>0?0:Math.PI;
      if(Math.abs(ped.mesh.position.z)>CITY)ped.dir*=-1}
    else{ped.mesh.position.x+=ped.dir*sp*dt;ped.mesh.rotation.y=ped.dir>0?Math.PI/2:-Math.PI/2;
      if(Math.abs(ped.mesh.position.x)>CITY)ped.dir*=-1}
    ped.phase+=dt*(ped.panic>0?13:8);
    animateHuman(ped.mesh,ped.phase,ped.panic>0?1:.5,false,false);
  }
}
let sirenCd=0;
function updatePolice(dt){
  // wanted decay
  if(player.wanted>0){
    player.wantedTimer+=dt;
    const need=police.length===0?14:26;
    if(player.wantedTimer>need){player.wanted--;player.wantedTimer=0;updateStats();
      if(player.wanted===0){clearPolice();toast('هربتي من الشرطة!','#2ecc71')}}
  }
  const wantCount=player.wanted===0?0:Math.min(5,player.wanted+1);
  while(police.length<wantCount)spawnPolice();
  while(police.length>wantCount){const c=police.pop();scene.remove(c.mesh);cars.splice(cars.indexOf(c),1)}
  sirenCd-=dt;
  if(police.length&&sirenCd<=0){SFX.siren();sirenCd=1.4}
  for(const c of police){
    const p=c.mesh.position;
    const dx=player.pos.x-p.x,dz=player.pos.z-p.z,d=Math.hypot(dx,dz);
    const targetRy=Math.atan2(dx,dz);
    let diff=targetRy-c.mesh.rotation.y;
    while(diff>Math.PI)diff-=Math.PI*2;while(diff<-Math.PI)diff+=Math.PI*2;
    c.mesh.rotation.y+=clamp(diff,-dt*1.9,dt*1.9);
    const top=player.inCar?CAR_TYPES.police.top:26;
    c.speed=lerp(c.speed||0,d>7?top:0,dt*.9);
    let nx=p.x+Math.sin(c.mesh.rotation.y)*c.speed*dt;
    let nz=p.z+Math.cos(c.mesh.rotation.y)*c.speed*dt;
    const[ccx,ccz]=collide(nx,nz,1.55);
    if(Math.abs(ccx-nx)>.4||Math.abs(ccz-nz)>.4)c.speed*=.4;
    p.x=ccx;p.z=ccz;
    for(const w of c.wheels)w.rotation.x+=c.speed*dt/.37;
    if(c.mesh.userData.lightbar)c.mesh.userData.lightbar.material.color.setHex((performance.now()/220|0)%2?0xff3333:0x3366ff);
    // ram / bust
    if(d<4.2){
      if(player.inCar){if(Math.abs(player.inCar.speed)<3&&Math.abs(c.speed)<6)damagePlayer(dt*7,'الشرطة')}
      else damagePlayer(dt*11,'الشرطة');
    }
    if(d>260){const a=rand(0,Math.PI*2);p.set(player.pos.x+Math.cos(a)*95,0,player.pos.z+Math.sin(a)*95)}
  }
}
function updateEnemies(dt,now){
  for(const e of fightEnemies){
    if(e.dead){animateHuman(e.mesh,0,0,false,true);continue}
    const p=e.mesh.position,dx=player.pos.x-p.x,dz=player.pos.z-p.z,d=Math.hypot(dx,dz);
    e.mesh.rotation.y=Math.atan2(dx,dz);
    if(d>16){p.x+=dx/d*4.6*dt;p.z+=dz/d*4.6*dt;e.phase+=dt*10;
      const[cx,cz]=collide(p.x,p.z,.5);p.x=cx;p.z=cz;
      animateHuman(e.mesh,e.phase,.8,false,false)}
    else{
      animateHuman(e.mesh,e.phase,0,true,false);
      e.shootCd-=dt;
      if(e.shootCd<=0&&!player.dead&&mode!=='lobby'){
        e.shootCd=rand(.8,1.7);
        SFX.shot();
        const from=new THREE.Vector3(p.x,1.5,p.z);
        const hitP=clamp(.62-d*.008, .18,.6)*(player.inCar?.45:1);
        const to=new THREE.Vector3(player.pos.x+rand(-2,2),1.3,player.pos.z+rand(-2,2));
        tracer(from,to,0xff9a7a);
        if(Math.random()<hitP)damagePlayer(e.boss?13:8,e.boss?'الريس':'رجل الريس');
      }
    }
  }
  if(missionActive&&MISSIONS[missionIdx].steps[missionStep]?.type==='fight'){
    if(fightEnemies.length&&fightEnemies.every(e=>e.dead)){clearFight();nextStep(missionStep+1)}
  }
}
function updateMissions(dt){
  if(mode==='lobby')return;
  const m=MISSIONS[missionIdx];
  // reach mission start
  if(!missionActive&&missionIdx<MISSIONS.length&&!sideJob&&!raceState&&!insidePlace){
    const st=missionStart(MISSIONS[missionIdx]);
    if(dist2(player.pos.x,player.pos.z,st.x,st.z)<30)beginMission();
  }
  if(missionActive&&m){
    const step=m.steps[missionStep];
    if(step&&step.type==='goto'){
      if(dist2(player.pos.x,player.pos.z,step.x,step.z)<step.r*step.r){SFX.pickup();nextStep(missionStep+1)}
    }
  }
  if(sideJob){
    const d2=dist2(player.pos.x,player.pos.z,sideJob.tx,sideJob.tz);
    if(sideJob.type==='taxi'){
      if(!player.inCar||player.inCar.type!=='taxi'){/* hint only */}
      else if(d2<42){
        if(sideJob.stage==='pickup'){sideJob.stage='drop';toast('ركب الزبون — وصّلو للعلامة');SFX.pickup();newFare()}
        else{sideJob.done++;addMoney(Math.floor(rand(90,190)),'أجرة طاكسي');
          if(sideJob.done>=sideJob.need){const fm=sideJob.fromMission;sideJob=null;objectiveMarker.visible=false;
            if(fm)nextStep(missionStep+1);else{toast('سالات خدمة الطاكسي','#2ecc71');startMission(missionIdx)}}
          else{sideJob.stage='pickup';newFare()}}
      }
    }
    else if(sideJob.type==='delivery'&&d2<42){
      if(sideJob.stage==='pickup'){sideJob.stage='drop';
        sideJob.tx=rand(-CITY+40,CITY-40);sideJob.tz=rand(-CITY+40,CITY-40);
        objectiveMarker.position.set(sideJob.tx,30,sideJob.tz);waypoint={x:sideJob.tx,z:sideJob.tz};
        setObjective('<b>توصيل</b><br>وصّل الطرد للعلامة ('+(sideJob.done+1)+'/'+sideJob.need+')');toast('هزيتي الطرد')}
      else{sideJob.done++;addMoney(Math.floor(rand(120,220)),'توصيل');
        if(sideJob.done>=sideJob.need){sideJob=null;objectiveMarker.visible=false;toast('سالات التوصيلات','#2ecc71');startMission(missionIdx)}
        else{sideJob.stage='pickup';sideJob.tx=-96;sideJob.tz=36;
          objectiveMarker.position.set(-96,30,36);waypoint={x:-96,z:36};
          setObjective('<b>توصيل</b><br>جيب طرد آخر من محل الأسلحة')}}
    }
  }
  if(raceState){
    const[rx,rz]=RACE_POINTS[raceState.idx];
    if(dist2(player.pos.x,player.pos.z,rx,rz)<180){
      raceState.idx++;SFX.pickup();
      if(mode==='online')netSend({t:'race',idx:raceState.idx,done:raceState.idx>=RACE_POINTS.length,
        secs:Math.round((performance.now()-raceState.t0)/1000)});
      if(raceState.idx>=RACE_POINTS.length){
        const secs=Math.round((performance.now()-raceState.t0)/1000);
        const fm=raceState.fromMission;raceState=null;objectiveMarker.visible=false;
        toast('ربحتي السباق في '+secs+' ثانية!','#ffd23c');
        if(fm)nextStep(missionStep+1);else{addMoney(600,'سباق الكورنيش');startMission(missionIdx)}
      }else{
        objectiveMarker.position.set(RACE_POINTS[raceState.idx][0],30,RACE_POINTS[raceState.idx][1]);
        waypoint={x:RACE_POINTS[raceState.idx][0],z:RACE_POINTS[raceState.idx][1]};
        setObjective('<b>سباق الكورنيش</b><br>النقطة '+(raceState.idx+1)+'/'+RACE_POINTS.length);
      }
    }
  }
  // marker pulse + collectible spin
  const t=performance.now()/1000;
  objectiveMarker.material.opacity=.16+Math.sin(t*4)*.08;
  for(const mk of markers){mk.ring.rotation.z=t*1.4;mk.ring.position.y=.4+Math.sin(t*3)*.15}
  for(const c of collectibles)if(!c.taken){c.mesh.rotation.y=t*2.4;c.mesh.position.y=1.6+Math.sin(t*3+c.id)*.3}
}

// ---------- network / lobby ----------
let mode='lobby',ws=null,wsReady=false,myId=null,rooms=[],currentRoom=null,reconnectT=null;
const remotes={};const chatLogArr=[];
const SERVER=(window.SC_SERVER||'').replace(/\/$/,'');
function setStatus(txt,cls){$('status-text').textContent=txt;$('status-dot').className='dot '+(cls||'')}
function netSend(obj){if(ws&&ws.readyState===1)ws.send(JSON.stringify(obj))}
function connectWS(){
  if(SERVER&&SERVER.startsWith('mqtt'))return; // MQTT transport below
  if(!SERVER){setStatus('السيرفر ما مهيأش — القصة بوحدك خدامة','bad');return}
  setStatus('كنتصل بالسيرفر… (إلا كان ناعس يقدر ياخد حتى دقيقة)');
  try{ws=new WebSocket(SERVER.replace(/^http/,'ws'))}catch(e){setStatus('ما قدرناش نتصلو بالسيرفر — جرّب القصة بوحدك','bad');return}
  ws.onopen=()=>{wsReady=true;setStatus('متصل — الغرف كتبان لجميع اللاعبين','ok');
    netSend({t:'hello',name:player.name||'ياسين',color:player.color})};
  ws.onmessage=ev=>{let m;try{m=JSON.parse(ev.data)}catch(e){return}onNet(m)};
  ws.onclose=()=>{wsReady=false;
    if(mode==='online'){toast('تقطع الاتصال بالسيرفر — كنعاود نتصل…','#e74c3c')}
    setStatus('السيرفر ما كيجاوبش دابا — القصة بوحدك خدامة، والأونلاين غادي يرجع بوحدو','bad');
    clearTimeout(reconnectT);reconnectT=setTimeout(connectWS,6000)};
  ws.onerror=()=>{try{ws.close()}catch(e){}};
}
function onNet(m){
  if(m.t==='welcome'){myId=m.id;rooms=m.rooms||[];renderRooms()}
  else if(m.t==='rooms'){rooms=m.rooms||[];renderRooms()}
  else if(m.t==='joined'){
    currentRoom=m.room;myId=m.you;
    for(const p of m.players)if(p.id!==myId)addRemote(p);
    if(m.spawn){player.pos.set(m.spawn.x,0,m.spawn.z)}
    enterGame('online');
    toast('دخلتي لغرفة «'+m.room.name+'» — '+m.room.count+'/'+m.room.max+' لاعبين','#2ecc71');
    if(m.room.mode==='race')setTimeout(()=>{if(mode==='online'&&!raceState){startRace(false);
      toast('سباق الغرفة بدا — تقدمك كيبان لباقي اللاعبين','#ffd23c')}},2500);
    addChatLine('النظام','مرحباً بيك فغرفة '+m.room.name+'. الدردشة بزر الرسائل ولا T.');
  }
  else if(m.t==='left'){currentRoom=null}
  else if(m.t==='error'){$('lobby-msg').textContent=m.msg||'وقع مشكل';toast(m.msg||'وقع مشكل','#e74c3c')}
  else if(m.t==='pjoin'){addRemote(m.player);toast(m.player.name+' دخل للغرفة');addChatLine('النظام',m.player.name+' دخل')}
  else if(m.t==='pleave'){removeRemote(m.id);if(m.name)toast(m.name+' خرج من الغرفة')}
  else if(m.t==='pstate'){const r=remotes[m.id];if(r){
    r.target.set(m.x,m.y||0,m.z);r.targetRy=m.ry;r.anim=m.anim;r.hp=m.hp;r.veh=m.veh;r.lastSeen=performance.now()}}
  else if(m.t==='chat'){addChatLine(m.name,m.msg);if(mode!=='lobby'&&!chatOpen)toast(m.name+': '+m.msg.slice(0,60),'#9db4ff')}
  else if(m.t==='emote'){const r=remotes[m.id];if(r){r.emoteT=1.9;r.emoteKind=m.e||'dance'}}
  else if(m.t==='shot'){
    const from=new THREE.Vector3(m.x,m.y||1.5,m.z);
    const to=from.clone().add(new THREE.Vector3(m.dx,m.dy||0,m.dz).multiplyScalar(60));
    tracer(from,to,0xffc98a);SFX.shot();
  }
  else if(m.t==='hit'){damagePlayer(m.dmg||10,m.name||'لاعب')}
  else if(m.t==='died'){
    const r=remotes[m.id];
    killfeed((m.by||'المدينة')+' ▸ '+(r?r.name:'لاعب'));
    if(m.by&&(m.by===(player.name||'ياسين'))){showHitmarker(true);toast('قضيتي على '+(r?r.name:'لاعب')+'!','#ffd23c');addMoney(150,'فوز فالقتال')}
  }
  else if(m.t==='race'){
    const r=remotes[m.id];
    if(r)toast(r.name+(m.done?' سالا السباق في '+m.secs+' ثانية!':' وصل للنقطة '+m.idx+'/'+RACE_POINTS.length),'#9db4ff');
  }
}
function addRemote(p){
  if(remotes[p.id])return;
  const mesh=makeHuman(new THREE.Color(p.color||'#3498db').getHex(),0x2c3e50);
  mesh.position.set(0,0,0);scene.add(mesh);
  const plate=document.createElement('div');plate.className='nameplate';
  plate.innerHTML='';const nm=document.createElement('div');nm.textContent=p.name;plate.appendChild(nm);
  const hb=document.createElement('div');hb.className='hpbar';const hf=document.createElement('i');hf.style.width='100%';hb.appendChild(hf);plate.appendChild(hb);
  $('plates').appendChild(plate);
  remotes[p.id]={id:p.id,name:p.name,color:p.color,mesh,plate,hpFill:hf,
    pos:new THREE.Vector3(0,0,0),target:new THREE.Vector3(0,0,0),ry:0,targetRy:0,phase:0,anim:'idle',hp:100,veh:null,emoteT:0,carMesh:null,lastSeen:performance.now()};
}
function removeRemote(id){
  const r=remotes[id];if(!r)return;
  scene.remove(r.mesh);r.plate.remove();
  if(r.carMesh)scene.remove(r.carMesh);
  delete remotes[id];
}
function clearRemotes(){for(const id in remotes)removeRemote(id)}
const MODE_LABEL={free:'تجوال حر',story:'قصة تعاونية',race:'سباق'};
function renderRooms(){
  const list=$('rooms-list');list.innerHTML='';
  $('rooms-count').textContent=rooms.length?'('+rooms.length+')':'';
  if(!rooms.length){
    list.innerHTML='<div class="empty-rooms">ما كاينة حتى غرفة دابا.<br>صاوب نتا الأولى — غادي تبان لجميع اللاعبين مباشرة، بلا كود.</div>';
    return;
  }
  for(const r of rooms){
    const row=document.createElement('div');row.className='room-row';
    const info=document.createElement('div');info.className='info';
    const nm=document.createElement('div');nm.className='rname';nm.textContent=r.name;
    const meta=document.createElement('div');meta.className='rmeta';
    const mins=Math.max(0,Math.round((Date.now()-r.created)/60000));
    meta.textContent='المضيف: '+r.host+(mins?' · من '+mins+' دقيقة':' · دابا');
    info.append(nm,meta);
    const tag=document.createElement('span');tag.className='mode-tag';tag.textContent=MODE_LABEL[r.mode]||r.mode;
    const pc=document.createElement('span');pc.className='pcount';pc.textContent=r.count+'/'+r.max;
    const btn=document.createElement('button');btn.className='join-btn';btn.textContent='دخل';
    btn.disabled=r.count>=r.max;if(btn.disabled)btn.textContent='عامرة';
    btn.addEventListener('click',()=>{audio();joinRoom(r.id)});
    row.append(info,tag,pc,btn);list.appendChild(row);
  }
}
function playerInfo(){return{name:player.name||'ياسين',color:player.color}}
function createRoom(name,max,modeSel){
  if(!wsReady){$('lobby-msg').textContent='السيرفر ما متصلش دابا — صبر شوية ولا العب القصة بوحدك.';return}
  netSend({t:'create',name:name||('غرفة '+(player.name||'ياسين')),max:max||8,mode:modeSel||'free',player:playerInfo()});
}
function joinRoom(id){
  if(!wsReady){$('lobby-msg').textContent='السيرفر ما متصلش دابا.';return}
  netSend({t:'join',roomId:id,player:playerInfo()});
}
function quickJoin(){
  const open=rooms.filter(r=>r.count<r.max).sort((a,b)=>b.count-a.count);
  if(open.length)joinRoom(open[0].id);
  else createRoom('غرفة '+(player.name||'ياسين'),8,'free');
}
function leaveRoom(){
  if(mode==='online')netSend({t:'leave'});
  clearRemotes();currentRoom=null;mode='lobby';
  $('hud').classList.remove('on');$('lobby').style.display='block';
  saveGame();netSend({t:'list'});
}
// chat
let chatOpen=false;
function toggleChat(force){
  chatOpen=force!==undefined?force:!chatOpen;
  $('chat-box').style.display=chatOpen?'flex':'none';
  if(chatOpen)setTimeout(()=>$('chat-input').focus(),50);
}
function addChatLine(name,msg){
  chatLogArr.push(name+': '+msg);if(chatLogArr.length>60)chatLogArr.shift();
  const log=$('chat-log');const d=document.createElement('div');
  const b=document.createElement('b');b.textContent=name+': ';d.appendChild(b);
  d.appendChild(document.createTextNode(msg));log.appendChild(d);
  while(log.children.length>40)log.firstChild.remove();
  log.scrollTop=log.scrollHeight;
}
function sendChat(msg){
  msg=(msg||'').trim();if(!msg)return;
  if(mode==='online')netSend({t:'chat',msg});
  else addChatLine(player.name||'ياسين',msg);
}
$('chat-send').addEventListener('click',()=>{sendChat($('chat-input').value);$('chat-input').value=''});
$('chat-input').addEventListener('keydown',e=>{
  if(e.key==='Enter'){sendChat($('chat-input').value);$('chat-input').value=''}
  if(e.key==='Escape')toggleChat(false);
  e.stopPropagation();
});
$('btn-chat').addEventListener('click',()=>toggleChat());

// lobby UI wiring
const SWATCHES=['#ff8a3c','#e74c3c','#3498db','#2ecc71','#9b59b6','#f5c518','#ecf0f1','#1abc9c'];
SWATCHES.forEach(c=>{
  const d=document.createElement('div');d.className='sw'+(c===player.color?' sel':'');
  d.style.background=c;
  d.addEventListener('click',()=>{
    player.color=c;save.color=c;persist();
    document.querySelectorAll('.sw').forEach(s=>s.classList.toggle('sel',s.style.background===d.style.background));
    player.mesh.userData.torso.material.color.set(c);
  });
  $('swatches').appendChild(d);
});
$('player-name').value=player.name;
$('player-name').addEventListener('input',e=>{player.name=e.target.value.trim().slice(0,20);save.name=player.name;persist()});
$('btn-create').addEventListener('click',()=>{audio();$('create-form').classList.toggle('open');
  $('room-name').value='غرفة '+(player.name||'ياسين')});
$('btn-create-confirm').addEventListener('click',()=>{
  audio();createRoom($('room-name').value.trim(),parseInt($('room-max').value),$('room-mode').value)});
$('btn-quick').addEventListener('click',()=>{audio();quickJoin()});
$('btn-solo').addEventListener('click',()=>{audio();enterGame('solo')});

function enterGame(m){
  mode=m;$('lobby').style.display='none';$('hud').classList.add('on');
  updateStats();startMission(missionIdx);
  if(m==='solo')toast('القصة: ياسين رجع لمدينة الظل. سير لدارك فحي النخيل.','#ffd23c');
  goFullscreen();
}
function goFullscreen(){
  try{
    if(!matchMedia('(pointer:coarse)').matches)return;
    const el=document.documentElement;
    const p=el.requestFullscreen?el.requestFullscreen():null;
    const lock=()=>{try{screen.orientation?.lock?.('landscape').catch(()=>{})}catch(e){}};
    if(p&&p.then)p.then(lock).catch(lock);else lock();
  }catch(e){}
}
$('btn-full').addEventListener('click',()=>{audio();goFullscreen()});
// pause menu
let pauseOpen=false;
function togglePause(force){
  pauseOpen=force!==undefined?force:!pauseOpen;
  $('pause-menu').classList.toggle('open',pauseOpen);
}
$('btn-pause').addEventListener('click',()=>togglePause());
$('pm-resume').addEventListener('click',()=>togglePause(false));
$('pm-weather').addEventListener('click',()=>{weather=weather==='sun'?'rain':'sun';toast(weather==='rain'?'بدات الشتا':'رجعات الشمس');togglePause(false)});
$('pm-time').addEventListener('click',()=>{timeOfDay=timeOfDay>6&&timeOfDay<18?21.5:10.5;togglePause(false)});
function playEmote(kind){
  emoteKind=kind||'dance';emoteT=kind==='sit'?2.6:1.9;
  if(mode==='online')netSend({t:'emote',e:emoteKind});
}
$('pm-emote').addEventListener('click',()=>{togglePause(false);$('emote-wheel').classList.toggle('open')});
$('btn-emote').addEventListener('click',()=>{audio();$('emote-wheel').classList.toggle('open')});
document.querySelectorAll('.emote-btn').forEach(b=>b.addEventListener('click',()=>{
  audio();playEmote(b.dataset.emote);$('emote-wheel').classList.remove('open');
}));
$('pm-save').addEventListener('click',()=>{saveGame();toast('تحفظ التقدم','#2ecc71');togglePause(false)});
$('pm-leave').addEventListener('click',()=>{togglePause(false);leaveRoom()});
document.querySelectorAll('#quality-row .qbtn').forEach(b=>b.addEventListener('click',()=>{
  quality=b.dataset.q;save.quality=quality;persist();applyQuality();
  toast('الجودة: '+b.textContent);
}));

// remote players update + nameplates
const projV=new THREE.Vector3();
function updateRemotes(dt){
  for(const id in remotes){
    const r=remotes[id];
    const prevX=r.pos.x,prevZ=r.pos.z;
    r.pos.lerp(r.target,Math.min(1,dt*10));
    let diff=r.targetRy-r.ry;
    while(diff>Math.PI)diff-=Math.PI*2;while(diff<-Math.PI)diff+=Math.PI*2;
    r.ry+=diff*Math.min(1,dt*10);
    const spd=Math.hypot(r.pos.x-prevX,r.pos.z-prevZ)/Math.max(dt,.001);
    r.phase+=dt*(spd>6?13:9);
    if(r.veh){
      r.mesh.visible=false;
      if(!r.carMesh||r.carMesh.userData.type!==r.veh.type){
        if(r.carMesh)scene.remove(r.carMesh);
        const tmp=makeCar(r.veh.type||'sedan',new THREE.Color(r.color||'#3498db').getHex());
        r.carMesh=tmp.mesh;r.carMesh.userData.type=r.veh.type;
        const i=cars.indexOf(tmp);if(i>=0)cars.splice(i,1);
      }
      r.carMesh.visible=true;
      r.carMesh.position.set(r.veh.x,0,r.veh.z);r.carMesh.rotation.y=r.veh.ry;
    }else{
      if(r.carMesh)r.carMesh.visible=false;
      r.mesh.visible=true;
      r.mesh.position.copy(r.pos);r.mesh.rotation.y=r.ry;
      if(r.emoteT>0){r.emoteT-=dt;const nowS=performance.now()/1000;
        if(r.emoteKind==='cheer')r.mesh.position.y=Math.abs(Math.sin(nowS*9))*.65;
        else if(r.emoteKind==='sit'){r.mesh.position.y=-.55;r.mesh.scale.y=.78}
        else if(r.emoteKind==='wave')r.mesh.rotation.y=r.ry+Math.sin(nowS*6)*.35;
        else{r.mesh.position.y=Math.abs(Math.sin(nowS*7))*.5;r.mesh.rotation.y+=dt*7}
        if(r.emoteT<=0){r.mesh.scale.y=1;r.mesh.position.y=r.pos.y}
      }
      animateHuman(r.mesh,r.phase,spd>1?clamp(spd/8,.3,1):0,r.anim==='aim',r.hp<=0);
    }
    // nameplate: distance fade + LOS
    const d=Math.hypot(r.pos.x-player.pos.x,r.pos.z-player.pos.z);
    let show=d<70&&mode!=='lobby';
    if(show&&d>14&&losBlocked(player.pos.x,player.pos.z,r.pos.x,r.pos.z))show=false;
    if(!show){r.plate.style.display='none';continue}
    projV.set(r.pos.x,2.45,r.pos.z).project(camera);
    if(projV.z>1){r.plate.style.display='none';continue}
    r.plate.style.display='block';
    r.plate.style.left=((projV.x*.5+.5)*innerWidth)+'px';
    r.plate.style.top=((-projV.y*.5+.5)*innerHeight)+'px';
    r.plate.style.opacity=clamp(1.15-d/70,.25,1);
    r.hpFill.style.width=clamp(r.hp??100,0,100)+'%';
  }
}
// state broadcast 18Hz
let stateCd=0;
function broadcastState(dt){
  if(mode!=='online')return;
  stateCd-=dt;if(stateCd>0)return;stateCd=1/18;
  const c=player.inCar;
  netSend({t:'state',x:+player.pos.x.toFixed(2),y:+player.pos.y.toFixed(2),z:+player.pos.z.toFixed(2),
    ry:+player.ry.toFixed(3),anim:player.aiming?'aim':(c?'drive':'move'),hp:Math.round(player.hp),
    veh:c?{id:c.id,type:c.type,x:+c.mesh.position.x.toFixed(2),y:0,z:+c.mesh.position.z.toFixed(2),
      ry:+c.mesh.rotation.y.toFixed(3),sp:+c.speed.toFixed(1)}:null});
}

// ---------- ready-made models (CC0, see CREDITS.md) ----------
const realModels={};const mixers=[];
function loadModels(){
  const loader=new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const files={man:'models/human-man.glb',woman:'models/human-woman.glb',
    sedan:'models/car-sedan.glb',police:'models/car-police.glb',
    pickup:'models/car-pickup.glb',truck:'models/car-truck.glb',
    bus:'models/car-bus.glb',ambulance:'models/car-ambulance.glb',moto:'models/car-moto.glb'};
  for(const k in files){
    loader.load(files[k],g=>{
      realModels[k]=g;console.log('[models] loaded',k);
      if(k==='man'||k==='woman')upgradeHumans();
      else upgradeCars();
    },undefined,err=>console.warn('[models] failed',k,err&&err.message));
  }
}
function tintCloth(root,colorHex){
  const outfit=new THREE.Color(colorHex);
  const pants=new THREE.Color(colorHex).multiplyScalar(.32).lerp(new THREE.Color(0x1c2436),.55);
  root.traverse(o=>{
    if(!o.isMesh)return;o.castShadow=true;
    // skinned meshes: give a generous bounding sphere so frustum culling works
    if(o.isSkinnedMesh&&o.geometry&&!o.geometry.userData.bsFixed){
      o.geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1,0),2.4);
      o.geometry.userData.bsFixed=true;
    }
    o.frustumCulled=true;
    const mats=Array.isArray(o.material)?o.material:[o.material];
    const cloned=mats.map(m=>{
      const c=m.clone();const n=(c.name||'').toLowerCase();
      if(/singlet|outfit|shirt|top|jacket|dress/.test(n)){
        c.map=null;c.color=outfit.clone();
      }else if(/shorts|pants|trouser|skirt|bottom/.test(n)){
        c.map=null;c.color=pants.clone();
      }else if(/sneaker|shoe|boot/.test(n)){
        c.map=null;c.color=new THREE.Color(0xf2f2f2);
      }else if(/glove/.test(n)){
        c.map=null;c.color=new THREE.Color(0x22242c);
      }
      // skin/eyes/hair/teeth keep their real textures
      return c;
    });
    o.material=Array.isArray(o.material)?cloned:cloned[0];
  });
}
function makeRealHuman(kind,colorHex){
  const src=realModels[kind];if(!src)return null;
  const clone=SkeletonUtils.clone(src.scene);
  const box=new THREE.Box3().setFromObject(clone);
  const h=box.max.y-box.min.y||1.8,sc=1.82/h;
  const slim=kind==='woman'?.94:.86; // MMA preset reads squashed/fat at uniform scale
  clone.scale.set(sc*slim,sc,sc*slim);clone.position.y=-box.min.y*sc;
  tintCloth(clone,colorHex);
  const wrap=new THREE.Group();wrap.add(clone);
  const mixer=new THREE.AnimationMixer(clone);
  const actions={};
  for(const clip of src.animations){
    const key=clip.name.toLowerCase();
    if(['idle','walk','run','cheer'].includes(key))actions[key]=mixer.clipAction(clip);
    if(key==='fighting stance')actions.stance=mixer.clipAction(clip);
    if(key.startsWith('death'))actions.death=mixer.clipAction(clip);
  }
  if(actions.idle)actions.idle.play();
  wrap.userData.real={mixer,actions,cur:'idle',wrap};
  mixers.push(wrap.userData.real);
  return wrap;
}
function setHumanAnim(mesh,state){
  const r=mesh?.userData?.real;if(!r||r.cur===state)return;
  const next=r.actions[state]||r.actions.idle;if(!next)return;
  const prev=r.actions[r.cur];
  next.reset().fadeIn(.22).play();
  if(prev&&prev!==next)prev.fadeOut(.22);
  r.cur=state;
}
let humansUpgraded=false;
function upgradeHumans(){
  if(!realModels.man)return;
  if(!humansUpgraded){
    humansUpgraded=true;
    // player
    const pm=makeRealHuman('man',new THREE.Color(player.color).getHex());
    if(pm){pm.position.copy(player.pos);pm.rotation.y=player.ry;
      let hand=null;pm.traverse(o=>{if(o.isBone&&o.name==='RightHand')hand=o});
      if(hand){
        hand.add(gunMesh);
        gunMesh.position.set(0,.02,.1);
        gunMesh.rotation.set(Math.PI/2,0,0);
        gunMesh.scale.setScalar(.8);
      }else{pm.add(gunMesh);gunMesh.position.set(.4,1.32,.38)}
      scene.remove(player.mesh);player.mesh=pm;scene.add(pm)}
    // pedestrians: mix man/woman with outfit colours
    peds.forEach((ped,i)=>{
      const kind=(i%3===0&&realModels.woman)?'woman':'man';
      const rm=makeRealHuman(kind,pick([0xe74c3c,0x3498db,0x2ecc71,0xf39c12,0x9b59b6,0xecf0f1,0x1abc9c,0xe67e22,0x34495e]));
      if(rm){rm.position.copy(ped.mesh.position);rm.rotation.y=ped.mesh.rotation.y;
        scene.remove(ped.mesh);ped.mesh=rm;scene.add(rm)}
    });
    // remotes already present
    for(const id in remotes){
      const r=remotes[id];
      const rm=makeRealHuman('man',new THREE.Color(r.color||'#3498db').getHex());
      if(rm){rm.position.copy(r.pos);scene.remove(r.mesh);r.mesh=rm;scene.add(rm)}
    }
    toast('تحمّلات الشخصيات الواقعية','#2ecc71');
  }
}
const CAR_MODEL={sedan:'sedan',taxi:'sedan',sport:'sedan',police:'police',pickup:'pickup',truck:'truck',moto:'moto',bus:'bus',ambulance:'ambulance'};
const CAR_DIMS={sedan:[4.55,1.86,1.42],taxi:[4.55,1.86,1.42],sport:[4.5,1.92,1.28],police:[4.65,1.9,1.48],
 pickup:[5.15,1.98,1.78],truck:[7.0,2.45,2.9],bus:[10.4,2.5,3.0],ambulance:[5.6,2.1,2.55],moto:[2.15,.62,1.18]};
function upgradeCars(){
  for(const car of cars){
    if(car.realDone)continue;
    const key=CAR_MODEL[car.type];const src=realModels[key];
    if(!src)continue;
    car.realDone=true;
    const clone=src.scene.clone(true);
    const box=new THREE.Box3().setFromObject(clone);
    const size=new THREE.Vector3();box.getSize(size);
    const dims=CAR_DIMS[car.type]||CAR_DIMS.sedan; // [length,width,height] metres
    const longX=size.x>size.z;
    // non-uniform scale to true car proportions (model read as a stretched limo)
    if(key==='moto')clone.rotation.y=Math.PI; // model front is -Z, game cars face +Z
    if(longX){
      clone.rotation.y=Math.PI/2;
      clone.scale.set(dims[0]/(size.x||1),dims[2]/(size.y||1),dims[1]/(size.z||1));
    }else{
      clone.scale.set(dims[1]/(size.x||1),dims[2]/(size.y||1),dims[0]/(size.z||1));
    }
    clone.position.y=-box.min.y*clone.scale.y;
    clone.traverse(o=>{
      if(!o.isMesh)return;o.castShadow=true;
      const mats=Array.isArray(o.material)?o.material:[o.material];
      const cloned=mats.map(m=>{
        const c=m.clone();const n=(c.name||'').toLowerCase();
        // Quaternius palette atlas: multiplying colour tints the white body
        // panels to the paint colour while windows/tyres stay dark.
        if(/palette|atlas|white|body|paint/.test(n)&&car.type!=='police'&&car.type!=='ambulance')
          c.color=new THREE.Color(car.color);
        return c;
      });
      o.material=Array.isArray(o.material)?cloned:cloned[0];
    });
    // hide procedural body parts, keep group + headlight
    car.mesh.children.forEach(ch=>{if(!ch.isSpotLight&&ch.type!=='Object3D')ch.visible=false});
    car.mesh.add(clone);car.realMesh=clone;
    const realWheels=[];
    clone.traverse(o=>{if(o.isGroup&&/wheel/i.test(o.name))realWheels.push(o)});
    if(realWheels.length)car.wheels=realWheels;
    // lights + livery on top of the real model
    const hlM=new THREE.MeshBasicMaterial({color:0xfff6c8});
    const tlM=new THREE.MeshBasicMaterial({color:0xcc2222});
    for(const sx of[-1,1]){
      const h=new THREE.Mesh(new THREE.BoxGeometry(.3,.13,.06),hlM);
      h.position.set(sx*(dims[1]/2-.32),dims[2]*.44,dims[0]/2+.01);car.mesh.add(h);
      const t=new THREE.Mesh(new THREE.BoxGeometry(.3,.12,.06),tlM);
      t.position.set(sx*(dims[1]/2-.32),dims[2]*.47,-dims[0]/2-.01);car.mesh.add(t);
    }
    if(car.type==='police'||car.type==='ambulance'){
      const stripe=new THREE.Mesh(new THREE.BoxGeometry(dims[1]+.05,.3,dims[0]+.05),
        new THREE.MeshLambertMaterial({color:car.type==='police'?0x2450c8:0xd23c3c}));
      stripe.position.y=dims[2]*.36;car.mesh.add(stripe);
      const bar=new THREE.Mesh(new THREE.BoxGeometry(1.3,.22,.5),
        new THREE.MeshBasicMaterial({color:0xff3333}));
      bar.position.y=dims[2]+.12;car.mesh.add(bar);car.mesh.userData.lightbar=bar;
    }
    if(car.type==='taxi'){
      const sign=new THREE.Mesh(new THREE.BoxGeometry(.9,.3,.4),
        new THREE.MeshBasicMaterial({color:0xffd23c}));
      sign.position.y=dims[2]+.16;car.mesh.add(sign);
    }
  }
}
// new spawns after models loaded get upgraded in loop tick (cheap check)
setInterval(()=>{if(Object.keys(realModels).length)upgradeCars()},4000);

// ---------- camera + main loop ----------
let frameN=0;let lastT=performance.now(),fpsAcc=0,fpsN=0,fpsShown=0,districtCd=0,saveCd=0,mmCd=0,cullCd=0;
function cullWorld(){
  // hide far cars/peds entirely (draw + skinning cost), police/remotes exempt
  for(const c of cars){
    if(c===player.inCar||(c.ai&&c.ai.police)){c.mesh.visible=true;continue}
    c.mesh.visible=dist2(c.mesh.position.x,c.mesh.position.z,player.pos.x,player.pos.z)<240*240;
  }
  for(const ped of peds)
    ped.mesh.visible=dist2(ped.mesh.position.x,ped.mesh.position.z,player.pos.x,player.pos.z)<200*200;
}
const _camTarget=new THREE.Vector3(),_camPos=new THREE.Vector3(),_camLook=new THREE.Vector3();
let camCurDist=7.6;
function camBlockedDist(tx,tz,ty,dx,dz,dy,maxDist){
  // march from player toward desired camera spot; stop before first building
  const steps=Math.max(4,Math.ceil(maxDist/.9));
  for(let i=2;i<=steps;i++){
    const d=maxDist*i/steps;
    const x=tx+dx*d,z=tz+dz*d,y=ty+dy*d;
    const cell=collGrid.get(Math.floor(x/60)+','+Math.floor(z/60));
    if(!cell)continue;
    for(const c of cell){
      if(Math.abs(x-c.x)<c.hw+.35&&Math.abs(z-c.z)<c.hd+.35&&y<c.h+.3)
        return Math.max(1.5,maxDist*(i-1)/steps-.4);
    }
  }
  return maxDist;
}
function updateCamera(dt){
  if(cutscene){updateCutscene(dt);return}
  const target=_camTarget.copy(player.pos);target.y+=player.inCar?2.2:1.9;
  let dist=player.aiming?4.2:(player.inCar?camDist+3.5:camDist);
  if(insidePlace)dist=Math.min(dist,5.2);
  const dx=Math.sin(camYaw)*Math.cos(camPitch),dz=Math.cos(camYaw)*Math.cos(camPitch),dy=Math.sin(camPitch);
  const allowed=camBlockedDist(target.x,target.z,target.y,dx,dz,dy,dist);
  // pull in fast when blocked, ease back out slowly
  camCurDist=allowed<camCurDist?allowed:lerp(camCurDist,allowed,Math.min(1,dt*2.2));
  const cx=target.x+dx*camCurDist;
  const cz=target.z+dz*camCurDist;
  const cy=target.y+dy*camCurDist;
  camera.position.lerp(_camPos.set(cx,Math.max(cy,.7),cz),Math.min(1,dt*14));
  const look=_camLook.copy(target);
  look.x-=Math.sin(camYaw)*6;look.z-=Math.cos(camYaw)*6;look.y-=camPitch*3.2;
  camera.lookAt(look);
  if(player.inCar&&Math.abs(player.inCar.speed)>4){
    // gentle auto-follow behind car when not dragging
    if(!dragCam){
      let want=player.inCar.mesh.rotation.y+Math.PI;
      let diff=want-camYaw;
      while(diff>Math.PI)diff-=Math.PI*2;while(diff<-Math.PI)diff+=Math.PI*2;
      camYaw+=diff*dt*.7;
    }
  }
}
function loop(){
  requestAnimationFrame(loop);
  const nowMs=performance.now();
  let dt=Math.min(.05,(nowMs-lastT)/1000);lastT=nowMs;
  const now=nowMs/1000;
  fpsAcc+=dt;fpsN++;
  if(fpsAcc>=.4){fpsShown=Math.round(fpsN/fpsAcc);fpsAcc=0;fpsN=0;
    $('fps').textContent=fpsShown+' FPS';
    if(quality==='auto'&&mode!=='lobby'){
      if(fpsShown<45&&dynScale>.45){dynScale=Math.max(.45,dynScale-(fpsShown<30?.22:.13));applyQuality()}
      else if(fpsShown>57&&dynScale<1){dynScale=Math.min(1,dynScale+.07);applyQuality()}
    }
  }
  if(mode!=='lobby'&&!pauseOpen&&!mapOpen){
    updatePlayer(dt,now);
    updateTraffic(dt);updatePeds(dt);updatePolice(dt);updateEnemies(dt,now);
    updateMissions(dt);checkPlaces(dt);broadcastState(dt);
    // animate real humans by speed
    const pSpeed=player.inCar?0:(Math.hypot(joyVec.x,joyVec.y)>.12||keys.KeyW||keys.KeyA||keys.KeyS||keys.KeyD?1:0);
    setHumanAnim(player.mesh,player.dead?'death':emoteT>0&&(emoteKind==='cheer'||emoteKind==='wave')?'cheer':emoteT>0?'idle':player.aiming&&!pSpeed?'stance':pSpeed?(keys.ShiftLeft||sprintTouch?'run':'walk'):'idle');
    for(const ped of peds)setHumanAnim(ped.mesh,ped.dead?'death':ped.panic>0?'run':'walk');
    for(const e of fightEnemies)setHumanAnim(e.mesh,e.dead?'death':'run');
    districtCd-=dt;
    if(districtCd<=0){districtCd=.8;$('district').textContent=insidePlace?insidePlace.label:districtAt(player.pos.x,player.pos.z)}
    saveCd-=dt;if(saveCd<=0){saveCd=20;saveGame()}
    mmCd-=dt;if(mmCd<=0){mmCd=.085;drawMinimap()} // ~12fps is plenty for a minimap
    cullCd-=dt;if(cullCd<=0){cullCd=.5;cullWorld()}
  }
  if(mode==='lobby'){
    // slow orbit over the city behind lobby is hidden; still render for warm-up
    const t=now*.03;
    camera.position.set(Math.sin(t)*190,95,Math.cos(t)*190);
    camera.lookAt(0,0,0);
  }else updateCamera(dt);
  if(mode!=='lobby')updateRemotes(dt);
  if(mode!=='lobby'){
    // skinned animation is a real CPU cost: full rate near, throttled far
    for(const mx of mixers){
      const w=mx.wrap;if(!w||!w.visible)continue;
      const d2=dist2(w.position.x,w.position.z,player.pos.x,player.pos.z);
      if(d2<70*70)mx.mixer.update(dt);
      else if(d2<150*150){mx._acc=(mx._acc||0)+dt;if(frameN%3===0){mx.mixer.update(mx._acc);mx._acc=0}}
    }
  }
  // tracers + particles
  for(const t of tracers)if(t.life>0){t.life-=dt;t.line.material.opacity=Math.max(0,t.life*9)}
  for(const p of particles)if(p.life>0){
    p.life-=dt;p.m.position.x+=p.vx*dt;p.m.position.y+=p.vy*dt;p.m.position.z+=p.vz*dt;
    p.m.scale.multiplyScalar(1+p.grow*dt);p.m.material.opacity=Math.max(0,p.life*.7);
    if(p.life<=0)p.m.visible=false;
  }
  if(mode!=='lobby')updateSky(dt);
  frameN++;
  if(quality!=='perf'&&mode!=='lobby'&&(frameN%shadowEvery)===0)renderer.shadowMap.needsUpdate=true;
  if(mode!=='lobby')renderer.render(scene,camera);
}
// ---------- init ----------
applyQuality();updateStats();renderRooms();connectWS();loadModels();
player.mesh.position.copy(player.pos);
switchWeapon(save.weapons.rifle?.owned?'rifle':'pistol');
setInterval(()=>{if(wsReady&&mode==='lobby')netSend({t:'list'})},5000);
loop();

// ---------- test hooks ----------
window.__SC={
  get ready(){return true},
  get rooms(){return rooms},
  get mode(){return mode},
  get chatLog(){return chatLogArr},
  playerPos:()=>({x:player.pos.x,y:player.pos.y,z:player.pos.z}),
  playerCount:()=>Object.keys(remotes).length,
  remotePos:()=>{const r=Object.values(remotes)[0];return r?{x:r.pos.x,z:r.pos.z}:null},
  startSolo:()=>enterGame('solo'),
  createRoom:name=>createRoom(name,8,'free'),
  joinRoomByName:name=>{const r=rooms.find(r=>r.name===name);if(r)joinRoom(r.id);return !!r},
  quickJoin:()=>quickJoin(),
  leaveRoom:()=>leaveRoom(),
  sendChat:msg=>sendChat(msg),
  teleport:(x,z)=>{exitCar(true);player.pos.set(x,0,z);camYaw=Math.PI},
  setTimeOfDay:h=>{timeOfDay=h},
  openMap:()=>toggleMap(true),closeMap:()=>toggleMap(false),
  startMission:i=>{missionIdx=i;startMission(i)},
  objectiveText:()=>objectiveText,
  modelsLoaded:()=>Object.keys(realModels),
  enterNearestCar:()=>toggleCar(),
  setWanted:n=>{player.wanted=n;updateStats()},
  enterInterior:k=>enterInterior(k),
  exitInterior:()=>exitInterior(),
  inside:()=>insidePlace?insidePlace.key:null,
  interact:()=>{if(interactTarget)interactTarget.fn()},
  fps:()=>fpsShown,
  dynScale:()=>dynScale,
  renderInfo:()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles}),
  setQuality:q=>{quality=q;applyQuality()},
  camPos:()=>({x:camera.position.x,y:camera.position.y,z:camera.position.z,dist:camCurDist}),
  setCam:(yaw,pitch)=>{camYaw=yaw;camPitch=pitch},
  missionIdx:()=>missionIdx,
  playEmote:k=>playEmote(k),
  aim:v=>{player.aiming=!!v},
  money:()=>player.money,
};

// ---------- MQTT public-broker transport (default online) ----------
// Free tiers for a WS server were all blocked (Koyeb quota full on every
// account, Render requires a card), so the shipped online transport is MQTT
// over WSS via a public broker: outbound WSS works behind CGNAT on phones.
// Room registry = retained messages; presence = retained + last-will.
// The Node WS server in server/ speaks the same protocol and can be used by
// setting localStorage sc_server to its https URL.
const MQTT_BROKERS=localStorage.getItem('sc_mqtt')?[localStorage.getItem('sc_mqtt')]:['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt','wss://mqtt.eclipseprojects.io:443/mqtt'];
let mqBrokerIdx=0,mqEverConnected=false;
const MQ='sc1';
let mq=null,mqRooms=new Map(),mqPresence=new Map(),mqMembers=new Map(),mqHostId=null,mqConnectAt=0;
const useMqtt=!SERVER||SERVER.startsWith('mqtt');
function mqPublish(topic,obj,retain){
  if(mq&&mq.connected)mq.publish(topic,typeof obj==='string'?obj:JSON.stringify(obj),{qos:retain?1:0,retain:!!retain});
}
function mqRoomsList(){
  const out=[];const now=Date.now();
  for(const[id,r]of mqRooms){
    let count=0,hostAlive=false;
    for(const[key,p]of mqPresence){
      if(p.roomId===id){count++;if(p.id===r.hostId)hostAlive=true}
    }
    if(!hostAlive&&now-mqConnectAt>9000&&count===0)continue;
    out.push({id,name:r.name,host:r.host,max:r.max,mode:r.mode,count:Math.max(count,hostAlive?1:0),created:r.created,hostId:r.hostId});
  }
  return out.sort((a,b)=>b.count-a.count);
}
function mqRefreshRooms(){rooms=mqRoomsList();renderRooms()}
function connectMqtt(willRoomId){
  if(mq){try{mq.end(true)}catch(e){}}
  myId=myId||('p'+Math.random().toString(36).slice(2,10));
  const opts={clientId:'sc-'+myId+'-'+Math.random().toString(36).slice(2,6),clean:true,connectTimeout:12000,reconnectPeriod:4000};
  if(willRoomId){
    opts.will={topic:`${MQ}/presence/${willRoomId}/${myId}`,payload:'',qos:1,retain:true};
  }
  setStatus('كنتصل بسيرفر الغرف…');
  mq=mqtt.connect(MQTT_BROKERS[mqBrokerIdx%MQTT_BROKERS.length],opts);
  mq.on('connect',()=>{
    wsReady=true;mqEverConnected=true;mqConnectAt=Date.now();
    setStatus('متصل — الغرف كتبان لجميع اللاعبين','ok');
    mq.subscribe([`${MQ}/rooms/+`,`${MQ}/presence/+/+`],{qos:1});
    if(currentRoom){
      mq.subscribe(`${MQ}/room/${currentRoom.id}/msg`,{qos:0});
      mqPublish(`${MQ}/presence/${currentRoom.id}/${myId}`,{id:myId,roomId:currentRoom.id,...playerInfo()},true);
      if(mqHostId===myId)mqPublish(`${MQ}/rooms/${currentRoom.id}`,
        {name:currentRoom.name,host:player.name||'ياسين',hostId:myId,max:currentRoom.max,mode:currentRoom.mode,created:currentRoom.created},true);
    }
  });
  mq.on('message',(topic,payload)=>{
    const parts=topic.split('/');const text=payload.toString();
    if(parts[1]==='rooms'){
      const id=parts[2];
      if(!text){mqRooms.delete(id)}
      else{try{mqRooms.set(id,JSON.parse(text))}catch(e){}}
      mqRefreshRooms();return;
    }
    if(parts[1]==='presence'){
      const key=parts[2]+'/'+parts[3];
      if(!text){
        const gone=mqPresence.get(key);mqPresence.delete(key);
        if(gone&&currentRoom&&gone.roomId===currentRoom.id&&gone.id!==myId&&mqMembers.has(gone.id)){
          const m=mqMembers.get(gone.id);mqMembers.delete(gone.id);
          onNet({t:'pleave',id:gone.id,name:m.name});
          mqMaybeTakeHost(gone.id);
        }
      }else{
        try{const p=JSON.parse(text);mqPresence.set(key,p);
          if(currentRoom&&p.roomId===currentRoom.id&&p.id!==myId&&!mqMembers.has(p.id)){
            mqMembers.set(p.id,p);onNet({t:'pjoin',player:p});
          }
        }catch(e){}
      }
      mqRefreshRooms();return;
    }
    if(parts[1]==='room'&&currentRoom&&parts[2]===currentRoom.id){
      let m;try{m=JSON.parse(text)}catch(e){return}
      if(m.from===myId)return;
      if(m.t==='chat')onNet({t:'chat',id:m.from,name:m.name,msg:m.msg});
      else if(m.t==='state')onNet({t:'pstate',id:m.from,...m.s});
      else if(m.t==='emote')onNet({t:'emote',id:m.from,e:m.e});
      else if(m.t==='shot')onNet({t:'shot',id:m.from,...m.s});
      else if(m.t==='hit'&&m.target===myId)onNet({t:'hit',from:m.from,name:m.name,dmg:m.dmg,w:m.w});
      else if(m.t==='died')onNet({t:'died',id:m.from,by:m.by});
      else if(m.t==='race')onNet({t:'race',id:m.from,idx:m.idx,done:m.done,secs:m.secs});
      else if(m.t==='pleave'&&mqMembers.has(m.from)){
        const mem=mqMembers.get(m.from);mqMembers.delete(m.from);
        onNet({t:'pleave',id:m.from,name:mem.name});mqMaybeTakeHost(m.from);
      }
    }
  });
  mq.on('error',()=>{
    if(!mqEverConnected&&mqBrokerIdx<MQTT_BROKERS.length-1){
      mqBrokerIdx++;const wr=currentRoom?currentRoom.id:null;
      setTimeout(()=>connectMqtt(wr),600);
    }
  });
  mq.on('close',()=>{if(wsReady){wsReady=false;setStatus('تقطع الاتصال — كنعاود نتصل… القصة بوحدك خدامة','bad')}});
}
function mqMaybeTakeHost(leftId){
  if(!currentRoom||mqHostId!==leftId)return;
  const ids=[myId,...mqMembers.keys()].sort();
  if(ids[0]===myId){
    mqHostId=myId;
    mqPublish(`${MQ}/rooms/${currentRoom.id}`,
      {name:currentRoom.name,host:player.name||'ياسين',hostId:myId,max:currentRoom.max,mode:currentRoom.mode,created:currentRoom.created},true);
    toast('ولّيتي نتا مضيف الغرفة');
  }else mqHostId=ids[0];
}
function mqJoin(room,spawnIdx){
  currentRoom=room;mqMembers=new Map();
  for(const p of mqPresence.values())
    if(p.roomId===room.id&&p.id!==myId)mqMembers.set(p.id,p);
  connectMqtt(room.id); // reconnect with last-will for presence cleanup
  const players=[{id:myId,...playerInfo()},...mqMembers.values()];
  const a=(spawnIdx||0)*Math.PI/4;
  onNet({t:'joined',room:{...room,count:players.length},you:myId,players,
    spawn:{x:Math.cos(a)*6,z:Math.sin(a)*6}});
}
const _createRoom=createRoom,_joinRoom=joinRoom,_leaveRoom=leaveRoom,_netSend=netSend;
createRoom=function(name,max,modeSel){
  if(!useMqtt)return _createRoom(name,max,modeSel);
  if(!wsReady){$('lobby-msg').textContent='مازال كنتصل بالسيرفر — صبر ثواني وعاود.';return}
  const id='r'+Math.random().toString(36).slice(2,10);
  const room={id,name:name||('غرفة '+(player.name||'ياسين')),host:player.name||'ياسين',hostId:myId,
    max:clamp(max||8,2,16),mode:modeSel||'free',created:Date.now(),count:1};
  mqHostId=myId;
  mqPublish(`${MQ}/rooms/${id}`,{name:room.name,host:room.host,hostId:myId,max:room.max,mode:room.mode,created:room.created},true);
  mqRooms.set(id,room);mqRefreshRooms();
  mqJoin(room,0);
};
joinRoom=function(id){
  if(!useMqtt)return _joinRoom(id);
  if(!wsReady){$('lobby-msg').textContent='مازال كنتصل بالسيرفر — صبر ثواني وعاود.';return}
  const room=mqRoomsList().find(r=>r.id===id);
  if(!room){$('lobby-msg').textContent='هاد الغرفة ما بقاتش موجودة.';return}
  if(room.count>=room.max){$('lobby-msg').textContent='الغرفة عامرة.';return}
  mqHostId=room.hostId;
  mqJoin(room,room.count);
};
leaveRoom=function(){
  if(!useMqtt)return _leaveRoom();
  if(currentRoom){
    mqPublish(`${MQ}/room/${currentRoom.id}/msg`,{t:'pleave',from:myId});
    mqPublish(`${MQ}/presence/${currentRoom.id}/${myId}`,'',true);
    if(mqHostId===myId&&mqMembers.size===0)mqPublish(`${MQ}/rooms/${currentRoom.id}`,'',true);
    mq.unsubscribe(`${MQ}/room/${currentRoom.id}/msg`);
  }
  clearRemotes();currentRoom=null;mqMembers=new Map();mode='lobby';
  $('hud').classList.remove('on');$('lobby').style.display='block';
  saveGame();mqRefreshRooms();
};
netSend=function(obj){
  if(!useMqtt)return _netSend(obj);
  if(!currentRoom)return;
  const topic=`${MQ}/room/${currentRoom.id}/msg`;
  if(obj.t==='state')mqPublish(topic,{t:'state',from:myId,s:{x:obj.x,y:obj.y,z:obj.z,ry:obj.ry,anim:obj.anim,veh:obj.veh,hp:obj.hp}});
  else if(obj.t==='chat')mqPublish(topic,{t:'chat',from:myId,name:player.name||'ياسين',msg:obj.msg});
  else if(obj.t==='emote')mqPublish(topic,{t:'emote',from:myId,e:obj.e});
  else if(obj.t==='shot')mqPublish(topic,{t:'shot',from:myId,s:{x:obj.x,y:obj.y,z:obj.z,dx:obj.dx,dy:obj.dy,dz:obj.dz,w:obj.w}});
  else if(obj.t==='hit')mqPublish(topic,{t:'hit',from:myId,name:player.name||'ياسين',target:obj.target,dmg:obj.dmg,w:obj.w});
  else if(obj.t==='died')mqPublish(topic,{t:'died',from:myId,by:obj.by});
  else if(obj.t==='race')mqPublish(topic,{t:'race',from:myId,idx:obj.idx,done:obj.done,secs:obj.secs});
};
if(useMqtt){clearTimeout(reconnectT);if(ws){try{ws.close()}catch(e){}}connectMqtt(null)}
