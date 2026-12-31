import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// optional: makes tapping and walking checks instant; the page works without it
const BVH=await import('three-mesh-bvh').catch(()=>null);

const $=i=>document.getElementById(i), V3=THREE.Vector3;
const phone=Math.min(innerWidth,innerHeight)<600||matchMedia('(pointer:coarse)').matches;
const SIZE={'data/model.json':2441394,'data/scan-a.json':3688332,'data/scan-b.json':7428557};

const R=new THREE.WebGLRenderer({canvas:$('gl'),antialias:true,alpha:true});
R.toneMapping=THREE.NeutralToneMapping; R.toneMappingExposure=1.06;
R.shadowMap.enabled=true; R.shadowMap.type=THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate=false;
R.localClippingEnabled=true;
const S=new THREE.Scene(), cam=new THREE.PerspectiveCamera(34,1,.3,300);
const C=new OrbitControls(cam,R.domElement);
Object.assign(C,{enableDamping:true,dampingFactor:.07,maxPolarAngle:1.53,minDistance:1.6,zoomToCursor:true,maxDistance:90,zoomSpeed:.8});

// ---------- light: one sun plus a ring of soft sky lights. The scene is still, so shadows are drawn once.
const mid=new V3(1,3.5,4);
function lamp(x,y,z,col,I,map,rad){
  const l=new THREE.DirectionalLight(col,I); l.position.copy(mid).add(new V3(x,y,z).normalize().multiplyScalar(50)); l.target.position.copy(mid);
  l.castShadow=true; l.shadow.mapSize.set(map,map); l.shadow.radius=rad; l.shadow.bias=-.0004; l.shadow.normalBias=.03;
  Object.assign(l.shadow.camera,{left:-25,right:25,top:20,bottom:-20,near:5,far:110}); S.add(l,l.target); return l}
const sun=lamp(.55,.75,.37,0xfff6ea,2.8,phone?2048:4096,2); sun.shadow.intensity=.8; // same direction as the sun in the sky image
const K=phone?3:6,sky=[]; for(let i=0;i<K;i++){const a=(i+.35)/K*Math.PI*2; sky.push(lamp(Math.cos(a),i%2?.55:1.2,Math.sin(a),0xf3f5f7,1.3/K,1024,8))}
const hemi=new THREE.HemisphereLight(0xf8f9fa,0xe9e6e0,.8); S.add(hemi);

// ---------- files
const msg=(t,f)=>{$('msg').hidden=!t; if(t){$('msg').querySelector('span').textContent=t; $('msg').querySelector('em').style.width=(f*100|0)+'%'}};
async function load(url,label){
  const r=await fetch(url); if(!r.ok) throw Error(url+' '+r.status);
  const rd=r.body.getReader(),parts=[]; let n=0;
  for(;;){const{done,value}=await rd.read(); if(done)break; parts.push(value); n+=value.length; if(label) msg(label,Math.min(1,n/SIZE[url]))}
  return JSON.parse(await new Blob(parts).text())}
async function unzip(b64){
  const s=atob(b64),u=new Uint8Array(s.length); for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}

// ---------- HDRI sky: lights the scene, shows in the glass, and is the backdrop
{ const d=await load('data/sky.json'),t=new THREE.DataTexture(new Uint16Array(await unzip(d.gz)),d.w,d.h,THREE.RGBAFormat,THREE.HalfFloatType);
  t.mapping=THREE.EquirectangularReflectionMapping; t.colorSpace=THREE.LinearSRGBColorSpace; t.minFilter=t.magFilter=THREE.LinearFilter; t.wrapS=THREE.RepeatWrapping; t.needsUpdate=true;
  // the light uses a less blue copy so the siding keeps its own grey
  const c=new Uint16Array(t.image.data),H=THREE.DataUtils; for(let i=0;i<c.length;i+=4){const p=[0,1,2].map(k=>H.fromHalfFloat(c[i+k])),m=(p[0]+p[1]+p[2])/3; for(let k=0;k<3;k++)c[i+k]=H.toHalfFloat(m+(p[k]-m)*.12)}
  const n=new THREE.DataTexture(c,d.w,d.h,THREE.RGBAFormat,THREE.HalfFloatType); n.mapping=t.mapping; n.minFilter=n.magFilter=THREE.LinearFilter; n.needsUpdate=true;
  S.environment=new THREE.PMREMGenerator(R).fromEquirectangular(n).texture; S.environmentIntensity=.95; S.background=t; S.backgroundIntensity=1.05 }

// ---------- state
const st={rot:true,scan:false,house:true,tags:true,sel:null,focus:false};
const house=[],rails=[],hitters=[]; let dirty=true;
const cut=new THREE.Plane(new V3(0,1,0),50);          // house is kept above this plane while the scan rises
const TAGS=await fetch('data/tags.json').then(r=>r.json());

const gltf=await new GLTFLoader().parseAsync(await unzip((await load('data/model.json','Loading the model')).gz),'');
S.add(gltf.scene); gltf.scene.updateMatrixWorld(true);
const box=new THREE.Box3();
gltf.scene.traverse(o=>{ if(!o.isMesh) return;
  o.castShadow=o.receiveShadow=true; const m=o.material,n=m.name; box.expandByObject(o);
  const isRail=n.startsWith('walnut')||n==='Material.002'; (isRail?rails:house).push(o);
  if(m.map) m.map.anisotropy=8; if(n.startsWith('walnut')) m.color.setRGB(1.55,1.38,1.32);
  if(n==='Material.002') m.color.set(0xe9e7e1);
  if(n==='siding')m.color.setRGB(.98,.96,.94);
  if(n==='window glass'){m.color.set(0x5b6b78);m.roughness=.06;m.metalness=.85}
  if(!isRail){m.side=THREE.DoubleSide;m.clippingPlanes=[cut]; if(/siding|roof|chimney/.test(n)) hitters.push(o)} });
const gy=box.min.y;
if(BVH){THREE.Mesh.prototype.raycast=BVH.acceleratedRaycast; for(const o of[...house,...rails])o.geometry.boundsTree=new BVH.MeshBVH(o.geometry)}
{ // ground that fades into the sky colour
  const c=document.createElement('canvas'); c.width=c.height=512; const g=c.getContext('2d'),q=g.createRadialGradient(256,256,90,256,256,256);
  q.addColorStop(0,'#fff');q.addColorStop(1,'#000'); g.fillStyle=q; g.fillRect(0,0,512,512);
  const f=new THREE.Mesh(new THREE.CircleGeometry(60,64),new THREE.MeshLambertMaterial({color:0xd3d6d3,transparent:true,alphaMap:new THREE.CanvasTexture(c),depthWrite:false}));
  f.rotation.x=-Math.PI/2; f.position.set(mid.x,gy-.01,mid.z); f.receiveShadow=true; f.renderOrder=-1; S.add(f); house.ground=f }
R.shadowMap.needsUpdate=true;

// ---------- scan
const U={h:{value:-5},px:{value:900},sz:{value:.05}}; const scan=new THREE.Group(); scan.visible=false; S.add(scan);
const pm=new THREE.ShaderMaterial({uniforms:U,vertexShader:`attribute vec3 rgb;varying vec3 c;uniform float h,px,sz;
void main(){vec4 v=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;c=mix(rgb*1.22+.015,vec3(.85,.42,.22),smoothstep(.35,0.,h-position.y));
if(position.y>h)gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=clamp(sz*px/-v.z,1.6,12.);}`,
fragmentShader:`varying vec3 c;void main(){vec2 d=gl_PointCoord-.5;if(dot(d,d)>.25)discard;gl_FragColor=vec4(c,1.);}`});
async function addScan(url,label){
  const d=await load(url,label),b=new Uint8Array(await unzip(d.gz)),n=d.n,p=new Float32Array(n*3),c=new Uint8Array(n*3),a=[0,0,0];
  for(let i=0;i<n;i++){for(let k=0;k<3;k++){const z=b[2*k*n+i]|b[(2*k+1)*n+i]<<8; a[k]+=(z>>1)^-(z&1); c[i*3+k]=b[(6+k)*n+i]}
    p[i*3]=d.lo[0]+a[0]*d.st; p[i*3+1]=d.lo[2]+a[2]*d.st; p[i*3+2]=-(d.lo[1]+a[1]*d.st)}
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(p,3)); g.setAttribute('rgb',new THREE.BufferAttribute(c,3,true));
  const m=new THREE.Points(g,pm); m.frustumCulled=false; scan.add(m); dirty=true}
let scanReady=null;
const getScan=()=>scanReady??=addScan('data/scan-a.json','Loading the scan').then(()=>{msg('');
  if(!phone) addScan('data/scan-b.json').then(()=>{U.sz.value=.036;dirty=true}).catch(()=>{})})
  .catch(e=>{scanReady=null;throw e});
let sweep=null;
async function setScan(on){
  st.scan=on; sync();
  if(on){try{await getScan()}catch{msg('The scan did not load. Try the switch again.',0);setTimeout(()=>msg(''),3500);st.scan=false;return sync()} if(!st.scan)return}
  st.house=!on; sync(); house.forEach(o=>o.visible=true); scan.visible=true;
  sweep={t:0,from:on?gy-1:13,to:on?13:gy-1} }
function setHouse(on){st.house=on; cut.constant=50; house.forEach(o=>o.visible=on); R.shadowMap.needsUpdate=true; dirty=true; sync()}

// ---------- tags
const mat=new THREE.MeshBasicMaterial({color:0x8a3f24,depthTest:false,transparent:true});
for(const t of TAGS){
  t.P=t.posts.map(p=>new V3(p[0],t.top,-p[1]));
  t.D=(t.dims||[]).map(d=>[new V3(d[0][0],t.top,-d[0][1]),new V3(d[1][0],t.top,-d[1][1]),d[2]]);
  const n=t.P.length-1,i=n>>1; t.at=n%2?t.P[i].clone().lerp(t.P[i+1],.5):t.P[i].clone(); if(t.id==='south')t.at.copy(t.P[5]);
  const e=t.el=document.createElement('div'); e.className='tag off'; e.innerHTML='<i></i><u></u><button><b></b><span></span></button>';
  e.querySelector('b').textContent=`${t.name} (${t.floor})`; e.querySelector('span').textContent=t.text;
  if(t.more){const m=document.createElement('span'); m.className='more'; m.textContent=t.more; e.querySelector('button').append(m)}
  t.b=e.querySelector('button'); t.i=e.querySelector('i'); t.b.onclick=()=>pick(t); $('tags').append(e);
  const c=t.chip=document.createElement('button'); c.textContent=t.name; c.onclick=()=>pick(t); $('runs').append(c);
  // spacing marks shown when a run is picked
  t.g=new THREE.Group(); t.g.visible=false; const up=new V3(0,.12,0);
  const bar=(a,b,w)=>{const l=new THREE.Mesh(new THREE.CylinderGeometry(w,w,a.distanceTo(b),6),mat); l.position.copy(a).lerp(b,.5); l.quaternion.setFromUnitVectors(new V3(0,1,0),b.clone().sub(a).normalize()); l.renderOrder=9; t.g.add(l)};
  t.D.forEach(d=>{const a=d[0].clone().add(up),b=d[1].clone().add(up),k=new V3(0,.07,0); bar(a,b,.007); for(const p of[a,b])bar(p.clone().sub(k).sub(k),p.clone().add(k),.007);
    const s=d.el=document.createElement('div'); s.className='dim'; s.textContent=d[2]; $('tags').append(s); d.m=a.lerp(b,.5)});
  if(!t.note)t.P.forEach((p,k)=>{const d=new THREE.Mesh(new THREE.SphereGeometry(.055,16,12),mat); d.position.copy(p).add(up); d.renderOrder=9; t.g.add(d);
    if(k){const a=t.P[k-1],l=new THREE.Mesh(new THREE.CylinderGeometry(.014,.014,a.distanceTo(p),6),mat); l.position.copy(a).lerp(p,.5).add(up);
      l.quaternion.setFromUnitVectors(new V3(0,1,0),p.clone().sub(a).normalize()); l.renderOrder=9; t.g.add(l)}});
  S.add(t.g)}
const dq=new V3();
const ray=new THREE.Raycaster(); let lastRay=0;
let drawn=0;
function drawTags(now){
  const ease=1-Math.exp(-(now-drawn)/90); drawn=now;
  const W=innerWidth,H=innerHeight,q=new V3(),L=[]; const test=now-lastRay>140; if(test)lastRay=now;
  for(const t of TAGS){
    q.copy(t.at).project(cam); t.x=(q.x*.5+.5)*W; t.y=(-q.y*.5+.5)*H;
    if(test){const d=t.at.clone().sub(cam.position),l=d.length(); ray.set(cam.position,d.normalize()); ray.far=l-.45; t.hid=!!ray.intersectObjects(hitters,false).length}
    t.w??=t.b.offsetWidth; t.h??=t.b.offsetHeight;
    const show=st.tags&&(!st.focus||st.sel===t)&&(!st.sel||st.sel===t)&&(!t.hid||st.sel===t)&&q.z<1&&t.x>0&&t.x<W&&t.y>40&&t.y<H-60;
    t.el.classList.toggle('off',!show); if(show)L.push(t)}
  for(const t of TAGS)for(const d of t.D){const on=st.sel===t&&st.tags; d.el.hidden=!on; if(on){dq.copy(d.m).project(cam); d.el.style.transform=`translate(${(dq.x*.5+.5)*W}px,${(-dq.y*.5+.5)*H}px) translate(-50%,-135%)`}}
  L.sort((a,b)=>a.y-b.y); const hr=$('hd').getBoundingClientRect(),used=[{x:(hr.left+hr.right)/2,y:hr.bottom,w:hr.width,h:hr.height}];
  for(const t of L){
    const cx=Math.min(W-t.w/2-10,Math.max(t.w/2+10,t.x)); let y=t.y-(t.note&&st.sel===t?96:46);
    for(let k=0;k<12;k++){const h=used.find(u=>Math.abs(u.x-cx)<(u.w+t.w)/2+8&&y>u.y-u.h-8&&y-t.h<u.y+8); if(!h)break; y=h.y-h.h-10}
    if(y-t.h<8){y=t.y+46+t.h; for(let k=0;k<8;k++){const h=used.find(u=>Math.abs(u.x-cx)<(u.w+t.w)/2+8&&y>u.y-u.h-8&&y-t.h<u.y+8); if(!h)break; y=h.y+t.h+10}}
    used.push({x:cx,y,w:t.w,h:t.h}); const dy=y-t.y; t.sy=t.sy===undefined?dy:t.sy+(dy-t.sy)*ease; if(Math.abs(dy-t.sy)>.5)dirty=true;
    t.el.style.transform=`translate(${t.x}px,${t.y}px)`; t.b.style.left=(cx-t.x)+'px'; t.b.style.top=t.sy+'px';
    t.i.style.top=Math.min(0,t.sy)+'px'; t.i.style.height=Math.abs(t.sy)+'px'}}
document.fonts?.ready.then(()=>{TAGS.forEach(t=>t.w=t.h=undefined);dirty=true});

// ---------- camera
let fly=null, idle=0;
const home=()=>{const a=cam.aspect,d=a<.8?84:a<1.2?50:39; return{p:new V3(mid.x-.38*d,mid.y+.2*d,mid.z+.9*d),t:new V3(1.2,a<.8?1:1.7,2.5)}};
function go(p,t,ms=1300){fly={p0:cam.position.clone(),t0:C.target.clone(),p,t,s:performance.now(),ms}; dirty=true}
function pick(t){
  if(st.sel===t&&!st.focus){back();return} if(st.sel===t)st.sel=null; st.focus=false; limits(false); $('tBack').hidden=false;
  if(st.sel===t)t=null; st.sel=t; TAGS.forEach(x=>{x.g.visible=x===t;x.el.classList.toggle('on',x===t);x.chip.setAttribute('aria-pressed',x===t)});
  if(!t){const h=home();go(h.p,h.t);return}
  t.chip.scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'});
  // stand square to the run, on the side facing away from the house
  const c=new THREE.Box3().setFromPoints(t.P).getCenter(new V3()),n=t.P.length-1,d=t.P[n].clone().sub(t.P[0]); let o=new V3(-d.z,0,d.x).normalize();
  if(o.dot(c.clone().sub(new V3(0,c.y,1)))<0)o.negate();
  const len=d.length(),dist=Math.max(t.note?3.6:7,len*.62/Math.tan(cam.fov*Math.PI/360)/Math.min(cam.aspect,1.7)+2);
  const tg=c.clone(); tg.y-=dist*.07; go(tg.clone().addScaledVector(o,dist).add(new V3(0,dist*.3,0)),tg)}
C.addEventListener('start',()=>{fly=null;idle=Infinity}); C.addEventListener('end',()=>{idle=performance.now()+3000}); C.addEventListener('change',()=>dirty=true);

// ---------- tap to zoom: tap any spot and the camera flies up to it. Drag then circles that spot, down to floor level.
const rc=new THREE.Raycaster(), DOWN=new V3(0,-1,0), solid=[...house,...rails]; let raw=null;
const ring=new THREE.Mesh(new THREE.RingGeometry(.8,1,48),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,depthTest:false,toneMapped:false})); ring.visible=false; ring.renderOrder=20; S.add(ring); let ringT=0;
const seen=()=>st.house||st.scan?solid:rails;
function cast(o,d,far,list,ok){ rc.set(o,d); rc.near=0; rc.far=far; rc.firstHitOnly=!ok; let b=null; for(const m of list){const h=[]; m.raycast(rc,h); for(const x of h)if((!b||x.distance<b.distance)&&(!ok||ok(x)))b=x} return b }
const nor=(h,d)=>{const n=h.face.normal.clone().transformDirection(h.object.matrixWorld); return n.dot(d)>0?n.negate():n};
const isFloor=h=>Math.abs(h.face.normal.clone().transformDirection(h.object.matrixWorld).y)>.998;   // decks, terraces and treads are level; caps and slats are not
const floorUnder=(x,y,z,drop=6)=>{const h=cast(new V3(x,y,z),DOWN,drop,solid,isFloor); return h?h.point.y:gy};
function limits(on){ C.minDistance=on?.18:1.6; C.maxPolarAngle=on?1.72:1.53; C.zoomToCursor=!on; if(!on){raw=null;cam.near=.3;cam.updateProjectionMatrix()} }
function zoomTo(p,n){ // p is the tapped spot, n points out of the surface
  const away=cam.position.clone().sub(p),l=away.length(),d=Math.min(2.4,Math.max(.6,l*.35)),t=p.clone().addScaledVector(n,.01),el0=Math.asin(away.y/l),az=Math.atan2(away.x,away.z);
  const low=p.y-floorUnder(p.x+n.x*.03,p.y+.02,p.z+n.z*.03,1)<.45&&Math.abs(n.y)<.9;   // near the floor: come in low, to see the gap under it
  const want=low?Math.min(el0,.07):Math.min(el0,.6); let best=null;
  for(let k=0;k<=8;k++){ const el=want+(el0-want)*k/8,q=new V3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el)),c=t.clone().addScaledVector(q,d); if(c.y<floorUnder(c.x,Math.max(c.y,t.y)+.05,c.z)+.04)continue;
    const h=cast(t.clone().addScaledVector(q,.03),q,d,seen()); if(!h){best=c;break} }
  st.focus=true; limits(true); $('tBack').hidden=false; go(best||t.clone().add(away.multiplyScalar(d/l)),t,1000);
  ring.position.copy(t); ring.quaternion.setFromUnitVectors(new V3(0,0,1),n); ring.userData.s=d*.05; ringT=performance.now(); toast('') }
function tapAt(cx,cy){ if(sweep||fly)return; cam.updateMatrixWorld(); const q=new THREE.Raycaster();
  const at=(x,y,list)=>{q.setFromCamera(new THREE.Vector2(x/innerWidth*2-1,1-y/innerHeight*2),cam); const o=q.ray.origin.clone(),d=q.ray.direction.clone(); return{o,d,h:cast(o,d,250,list)}};
  let a=at(cx,cy,seen());
  if(!a.h||!rails.includes(a.h.object)||isFloor(a.h)){ // a tap between two slats means the railing, not what is behind it
    const far=a.h?a.h.distance:1e9; snap:for(const r of[5,10,phone?18:14])for(let i=0;i<8;i++){ const b=at(cx+Math.sin(i*.785)*r,cy-Math.cos(i*.785)*r,seen()); if(b.h&&rails.includes(b.h.object)&&!isFloor(b.h)&&b.h.distance<far-.15){a=b;break snap} } }
  const{o,d,h}=a; if(h)zoomTo(h.point.clone(),nor(h,d)); else if(d.y<-.01){const p=o.clone().addScaledVector(d,(gy-o.y)/d.y); if(p.distanceTo(mid)<30)zoomTo(p,new V3(0,1,0))} }
function back(){ if(st.sel){const t=st.sel;st.sel=null;t.g.visible=false;t.el.classList.remove('on');t.chip.setAttribute('aria-pressed',false)} st.focus=false; limits(false); $('tBack').hidden=true; const h=home(); go(h.p,h.t) }
// close up, keep the camera on this side of walls and above the floor, so nothing gets in the way
function keepClear(){ if(!st.focus||fly){raw=null;return} raw=cam.position.clone(); const t=C.target,p=cam.position; let moved=false;
  const f=floorUnder(p.x,Math.max(p.y,t.y)+.05,p.z); if(p.y<f+.035){p.y=f+.035;moved=true}
  if(st.house){const d=p.clone().sub(t),l=d.length(); d.normalize(); const h=cast(t.clone().addScaledVector(d,.02),d,l,house); if(h&&h.distance+.02<l+.05){p.copy(t).addScaledVector(d,Math.max(.12,h.distance-.05));moved=true}}
  if(moved)cam.lookAt(t); const nr=Math.min(.3,Math.max(.015,p.distanceTo(t)*.08)); if(Math.abs(nr-cam.near)>cam.near*.1){cam.near=nr;cam.updateProjectionMatrix()} }
C.addEventListener('start',()=>{if(st.focus)raw=null});
let toastT=0; function toast(s,ms=3000){ clearTimeout(toastT); $('toast').textContent=s; $('toast').hidden=!s; if(s)toastT=setTimeout(()=>$('toast').hidden=true,ms) }
{ // a tap is a short press that does not move; everything else is a drag
  const cv=R.domElement,pt=new Set(); let press=null;
  cv.addEventListener('pointerdown',e=>{pt.add(e.pointerId); press=pt.size===1&&!e.button?{x:e.clientX,y:e.clientY,t:performance.now()}:null});
  cv.addEventListener('pointermove',e=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>7)press=null});
  const up=e=>{pt.delete(e.pointerId); const p=press; press=null; if(e.type==='pointerup'&&p&&performance.now()-p.t<450)tapAt(e.clientX,e.clientY)};
  cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',up) }
$('tBack').onclick=back;

// ---------- controls
function sync(){[['tRot','rot'],['tScan','scan'],['tHouse','house'],['tTags','tags']].forEach(([i,k])=>$(i).setAttribute('aria-checked',st[k]))}
$('tRot').onclick=()=>{st.rot=!st.rot;idle=0;sync();dirty=true};
$('tScan').onclick=()=>{if(!sweep)setScan(!st.scan)};
$('tHouse').onclick=()=>{if(!sweep)setHouse(!st.house)};
$('tTags').onclick=()=>{st.tags=!st.tags;sync();dirty=true};
addEventListener('keydown',e=>{if(e.key==='Escape'&&(st.sel||st.focus))back()});

// ---------- speed: watch the real frame rate and step the quality down on slow machines (a still view is always drawn sharp)
const LV=[{px:phone?1.75:2,sky:true},{px:1,sky:true},{px:1,sky:false},{px:.7,sky:false},{px:.5,sky:false}]; let lv=0,sharp=true;
const ratio=s=>Math.min(devicePixelRatio,LV[s?Math.min(lv,1):lv].px);
function setLevel(n){ n=Math.min(LV.length-1,Math.max(0,n)); if(n===lv)return; const a=LV[lv].sky,b=LV[n].sky; lv=n;
  if(a!==b){sky.forEach(l=>{l.visible=b;l.castShadow=b}); hemi.intensity+=b?-.55:.55; R.shadowMap.type=b?THREE.PCFSoftShadowMap:THREE.PCFShadowMap; S.traverse(o=>{if(o.material&&o.isMesh)o.material.needsUpdate=true}); R.shadowMap.needsUpdate=true}
  size()}
{const g=R.getContext(),x=g.getExtension('WEBGL_debug_renderer_info'),n=x?String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)):''; if(/swiftshader|software|basic render|llvmpipe/i.test(n))queueMicrotask(()=>setLevel(3))}
let fN=0,fT=0,quiet=performance.now()+2500,tried=null,locked=false;
function watch(now,ms,moving){ if(locked||!moving||document.hidden||ms>4000||now<quiet){fN=fT=0;return}
  fN++; fT+=ms; if(fT<1200||fN<3)return; const fps=1000*fN/fT; fN=fT=0;
  if(tried){ if(fps<tried.fps*1.12){locked=true; setLevel(tried.lv); return} tried=null }   // lower quality did not help (a 30 Hz screen, a remote desktop): put it back
  if(fps<38&&lv<LV.length-1){tried={fps,lv}; setLevel(lv+(fps<14?2:1)); quiet=now+800} }
function size(){const w=innerWidth,h=innerHeight; R.setPixelRatio(ratio(sharp)); R.setSize(w,h,false); cam.aspect=w/h; cam.updateProjectionMatrix();
  U.px.value=h*R.getPixelRatio()/(2*Math.tan(cam.fov*Math.PI/360)); dirty=true}
addEventListener('resize',()=>{size(); if(!st.sel&&!idle&&!st.focus){const h=home();cam.position.copy(h.p);C.target.copy(h.t)}});
size(); {const h=home();cam.position.copy(h.p);C.target.copy(h.t)} C.update();

let last=performance.now(),still=0;
function frame(now){
  requestAnimationFrame(frame); const ms=now-last,dt=Math.min(.05,ms/1000); last=now; C.dampingFactor=1-Math.pow(.93,Math.min(ms,500)/16.7);
  if(sweep){sweep.t=Math.min(1,sweep.t+dt/1.9); const k=sweep.t*sweep.t*(3-2*sweep.t),y=sweep.from+(sweep.to-sweep.from)*k; U.h.value=y; cut.constant=-y;
    if(sweep.t===1){sweep=null; cut.constant=50; if(!st.scan)scan.visible=false; house.forEach(o=>o.visible=st.house); R.shadowMap.needsUpdate=true} dirty=true}
  if(fly){let k=Math.min(1,(now-fly.s)/fly.ms); if(k===1)idle=0; k=k<.5?4*k*k*k:1-Math.pow(2-2*k,3)/2;
    C.target.lerpVectors(fly.t0,fly.t,k);
    const a=new THREE.Spherical().setFromVector3(fly.p0.clone().sub(fly.t0)),b=new THREE.Spherical().setFromVector3(fly.p.clone().sub(fly.t)); let dth=b.theta-a.theta; dth-=Math.round(dth/(2*Math.PI))*2*Math.PI;
    cam.position.setFromSpherical(new THREE.Spherical(a.radius+(b.radius-a.radius)*k,a.phi+(b.phi-a.phi)*k,a.theta+dth*k)).add(C.target); if(now-fly.s>=fly.ms)fly=null; dirty=true}
  if(raw&&!fly){cam.position.copy(raw)} C.autoRotate=st.rot&&!fly&&!st.sel&&!st.focus&&now>idle; C.autoRotateSpeed=1.1; C.update(dt); keepClear();
  if(ringT){const k=(now-ringT)/1100; ring.visible=k<1; ring.material.opacity=1-k; ring.scale.setScalar(ring.userData.s*(.5+k)); if(k>=1)ringT=0; dirty=true}
  const moving=dirty||C.autoRotate; watch(now,ms,moving);
  if(moving){ if(sharp&&lv>1){sharp=false;size()} still=now; dirty=false; cam.updateMatrixWorld(); drawTags(now); R.render(S,cam)}
  else if(!sharp&&now-still>350){sharp=true; size(); dirty=false; R.render(S,cam)} }
msg(''); sync(); requestAnimationFrame(frame); toast((matchMedia('(pointer:coarse)').matches?'Tap':'Click')+' any spot to zoom in on it',6000);
window.__v={tapAt,zoomTo,back,V3,get fly(){return fly},setLevel,get lv(){return lv},R,st,cam,C,TAGS,pick,setScan,setHouse,home,get sweep(){return sweep},set dirty(v){dirty=v}};
