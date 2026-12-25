import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

// FRACTURED — compact, local single-player round simulation built from original procedural geometry.
const canvas = document.querySelector('#world');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080c10);
scene.fog = new THREE.FogExp2(0x080c10, 0.023);
const camera = new THREE.PerspectiveCamera(67, innerWidth / innerHeight, 0.1, 120);
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;

const mats = {
  floor: new THREE.MeshStandardMaterial({color:0x151b1e, roughness:.94}),
  concrete: new THREE.MeshStandardMaterial({color:0x24292b, roughness:.9}),
  dark: new THREE.MeshStandardMaterial({color:0x090c0e, roughness:.8, metalness:.16}),
  black: new THREE.MeshStandardMaterial({color:0x101316, roughness:.56, metalness:.15}),
  white: new THREE.MeshStandardMaterial({color:0xbfc6c3, roughness:.55, metalness:.1}),
  red: new THREE.MeshStandardMaterial({color:0x6f1722, roughness:.48, metalness:.25, emissive:0x27070b, emissiveIntensity:.7}),
  redGlow: new THREE.MeshStandardMaterial({color:0xff3445, emissive:0xff1830, emissiveIntensity:3.1, roughness:.28}),
  cyan: new THREE.MeshStandardMaterial({color:0x5be2df, emissive:0x21aaa8, emissiveIntensity:1.75, roughness:.3}),
  cyanDim: new THREE.MeshStandardMaterial({color:0x256e70, emissive:0x0d4041, emissiveIntensity:.6, roughness:.5}),
  steel: new THREE.MeshStandardMaterial({color:0x464e50, roughness:.38, metalness:.72}),
  amber: new THREE.MeshStandardMaterial({color:0xd19c48, emissive:0x6e3c0e, emissiveIntensity:.8, roughness:.42})
};
const clock = new THREE.Clock();
const world = new THREE.Group(); scene.add(world);
const solid = [];
let running=false, ended=false, roundTime=240, progress=0, coins=0, xp=0, health=100, coolUntil=0;
let activeCharacter='cryfrin', mapIndex=0, mapObjects=[], anchors=[], exitPortal=null, survivor=null, killer=null;
let yaw=0, pitch=.2, cameraDist=6.1, mouseDown=false, toastTimer=0, flickerLights=[];
const keys = new Set();
const v3 = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const pick=(arr)=>arr[Math.floor(Math.random()*arr.length)];
const maps=[
 {name:'BROKEN SUBURB',fog:0x0b1115, floor:0x181e20, accent:0x8c2630, theme:'suburb'},
 {name:'CORRUPTED LABORATORY',fog:0x091215, floor:0x182124, accent:0x57c9c4, theme:'lab'},
 {name:'ABANDONED SHOPPING CENTER',fog:0x100d12, floor:0x1e1b21, accent:0xb34258, theme:'mall'},
 {name:'ENDLESS HALLWAYS',fog:0x090d13, floor:0x171b22, accent:0x6265a6, theme:'hall'}
];
function mesh(geo,mat,parent=world,pos=[0,0,0],rot=[0,0,0]){const o=new THREE.Mesh(geo,mat);o.position.set(...pos);o.rotation.set(...rot);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}
function box(parent,pos,size,mat,rot=[0,0,0]){return mesh(new THREE.BoxGeometry(...size),mat,parent,pos,rot)}
function pointLight(color,intensity,distance,pos,parent=world){const l=new THREE.PointLight(color,intensity,distance,2);l.position.set(...pos);parent.add(l);return l}
function setMatColor(mat,color){mat.color.setHex(color)}

scene.add(new THREE.HemisphereLight(0x83989d,0x151016,1.08));
const moon=new THREE.DirectionalLight(0xb7d9de,1.15);moon.position.set(-10,19,7);moon.castShadow=true;moon.shadow.mapSize.set(1024,1024);moon.shadow.camera.left=-28;moon.shadow.camera.right=28;moon.shadow.camera.top=28;moon.shadow.camera.bottom=-28;scene.add(moon);
const redFill=new THREE.PointLight(0x791b2b,12,22,2);redFill.position.set(1,5,0);scene.add(redFill);
const cyanFill=new THREE.PointLight(0x187577,7,18,2);cyanFill.position.set(-10,4,-10);scene.add(cyanFill);

function clearWorld(){
  for(const child of [...world.children]){world.remove(child);if(child.geometry)child.geometry.dispose();}
  solid.length=0;anchors=[];exitPortal=null;mapObjects=[];flickerLights=[];
}
function addSolid(x,z,w,d,h,material=mats.concrete,y=h/2){
  const o=box(world,[x,y,z],[w,h,d],material);solid.push({x,z,w,d,obj:o});return o;
}
function createMap(index){
  clearWorld();mapIndex=index;const data=maps[index];scene.fog.color.setHex(data.fog);scene.background.setHex(data.fog);setMatColor(mats.floor,data.floor);
  const ground=mesh(new THREE.PlaneGeometry(48,48),mats.floor,world,[0,-.08,0],[-Math.PI/2,0,0]);ground.receiveShadow=true;
  // Hairline tile seams and fractured inlays make the floor legible without masking the dark surface.
  const seamMat=new THREE.MeshBasicMaterial({color:0x536064,transparent:true,opacity:.2});
  for(let i=-22;i<=22;i+=2){const g=new THREE.BufferGeometry().setFromPoints([v3(i,.006,-22),v3(i,.006,22)]);world.add(new THREE.Line(g,seamMat));const h=new THREE.BufferGeometry().setFromPoints([v3(-22,.006,i),v3(22,.006,i)]);world.add(new THREE.Line(h,seamMat));}
  // Perimeter shell, broken open in four places to keep readable routes around the arena.
  for(let i=-21;i<=21;i+=3){if(Math.abs(i)<3)continue;addSolid(i, -22,2.8,1,4.5,mats.dark,2.15);addSolid(i,22,2.8,1,4.5,mats.dark,2.15);addSolid(-22,i,1,2.8,4.5,mats.dark,2.15);addSolid(22,i,1,2.8,4.5,mats.dark,2.15);}
  // Distorted, non-institutional landmarks vary by dimension.
  if(data.theme==='suburb'){
    for(const [x,z,r] of [[-13,-11,0],[-13,11,1],[13,-11,2],[13,11,0]]){
      const col=[0x343536,0x25292c,0x3c3538][r];
      addSolid(x,z,7,6,3.8,new THREE.MeshStandardMaterial({color:col,roughness:.92}),1.9);
      addSolid(x,z-3.1,7,.2,.24,mats.red,.45);
      for(let j=-1;j<=1;j++){box(world,[x+j*1.65,2.2,z-3.16],[.88,.8,.08],mats.cyanDim);}
      // caved roof shards
      for(let j=0;j<4;j++)mesh(new THREE.ConeGeometry(.7+Math.random()*.6,1+Math.random(),3),mats.dark,world,[x+(Math.random()-.5)*5,4.2,z+(Math.random()-.5)*4],[Math.random(),Math.random(),Math.random()]);
    }
  } else if(data.theme==='lab'){
    for(const [x,z] of [[-13,-12],[13,-12],[-13,12],[13,12]]){
      addSolid(x,z,6,5,3.8,mats.dark,1.9);
      for(let y=1;y<3.6;y+=.9)box(world,[x+3.06,y,z],[.1,.58,2.2],mats.cyanDim);
      const tube=mesh(new THREE.CylinderGeometry(.65,.65,2.7,12,1,true),new THREE.MeshStandardMaterial({color:0x467c7b,transparent:true,opacity:.35,metalness:.3,roughness:.2}),world,[x,1.55,z]);
      box(world,[x,2.9,z],[1.5,.1,1.5,mats.steel]);
    }
  } else if(data.theme==='mall'){
    for(const [x,z] of [[-14,-12],[14,-12],[-14,12],[14,12]]){
      addSolid(x,z,6,5,3,mats.dark,1.5);
      for(let n=-1;n<=1;n++)box(world,[x+n*1.5,2.3,z-2.58],[1.1,1,.08],n===0?mats.red:mats.cyanDim);
      for(let n=-1;n<=1;n++)box(world,[x+n*1.6,.6,z+3.1],[1,.8,1],mats.steel);
    }
    box(world,[0,.6,-15],[8,.3,1],mats.steel);
  } else {
    // Segmented, skewed corridor walls; intersections remain open for AI/player traversal.
    for(const z of [-14,-7,7,14])for(const x of [-14,14])if(Math.abs(z)>9||Math.abs(x)>9)addSolid(x,z,1.1,7.2,3.6,mats.dark,1.8);
    for(const x of [-7,7])for(const z of [-14,14])addSolid(x,z,7.2,1.1,3.6,mats.dark,1.8);
    for(let i=0;i<5;i++){const x=-16+i*8;addSolid(x,-3,.65,8,3.5,mats.concrete,1.75);addSolid(x,3,.65,8,3.5,mats.concrete,1.75);}
  }
  // Cover islands and dimensional debris; these doubles as solid collision volumes.
  const cover=[[-7,-9,3.4,1.1],[-3,8,1.2,3.5],[8,-7,3.8,1.1],[9,9,1.2,3.6],[0,-13,1.4,3.2],[-12,0,1.2,3.8],[13,1,1.2,3.6],[-4,-2,2.4,1.3],[5,3,2.3,1.2]];
  for(let i=0;i<cover.length;i++){
    let [x,z,w,d]=cover[i]; if(data.theme==='hall'&&i<4)continue;
    addSolid(x,z,w,d,.9,i%3===0?mats.steel:mats.concrete,.45);
    if(i%2===0)box(world,[x,.97,z],[w*.74,.08,d*.74],mats.red);
  }
  // Floating broken geometry and hanging light cages.
  for(let i=0;i<42;i++){
    const x=(Math.random()-.5)*40,z=(Math.random()-.5)*40;if(Math.abs(x)<4&&Math.abs(z)<4)continue;
    const shard=mesh(new THREE.TetrahedronGeometry(.15+Math.random()*.45,0),i%4===0?mats.cyanDim:mats.dark,world,[x,1.8+Math.random()*5,z],[Math.random()*3,Math.random()*3,Math.random()*3]);
    shard.userData.float={base:shard.position.y,speed:.35+Math.random()*.7,phase:Math.random()*6};mapObjects.push(shard);
  }
  for(const [x,z] of [[-17,-17],[17,-17],[-17,17],[17,17],[0,-18],[0,18]]){
    box(world,[x,4,z],[.16,.16,.16],mats.red);
    const lamp=pointLight(0xc73545,5,10,[x,3.9,z]);flickerLights.push(lamp);
    box(world,[x,4.1,z],[.34,.08,.34,mats.redGlow]);
  }
  makeObjectives();
  document.querySelector('#map-name').textContent=data.name;
}

function triangleMesh(parent,material,pos=[0,0,0],scale=1){
  const geo=new THREE.BufferGeometry();const s=scale;geo.setAttribute('position',new THREE.Float32BufferAttribute([0,s,0,-s*.78,-s*.68,0,s*.78,-s*.68,0],3));geo.setIndex([0,1,2]);geo.computeVertexNormals();return mesh(geo,material,parent,pos);
}
function capsule(parent,material,pos,r=.16,len=.64,rot=[0,0,0]){return mesh(new THREE.CapsuleGeometry(r,len,3,6),material,parent,pos,rot)}
function makeObjectives(){
  const positions=[[-12,-5],[11,-12],[13,8],[-11,13],[1,15]];
  const chosen=positions.sort(()=>Math.random()-.5).slice(0,3);
  for(let i=0;i<chosen.length;i++){
    const [x,z]=chosen[i],g=new THREE.Group();g.position.set(x,0,z);world.add(g);
    const base=mesh(new THREE.CylinderGeometry(.8,1,.12,6),mats.dark,g,[0,.06,0]);
    const ring=mesh(new THREE.TorusGeometry(.92,.035,6,32),mats.cyan,g,[0,.3,0],[Math.PI/2,0,0]);
    const shard=mesh(new THREE.OctahedronGeometry(.58,0),mats.cyan,g,[0,1,0],[0,0,Math.PI/4]);shard.scale.set(.6,1.3,.55);
    const inner=mesh(new THREE.TetrahedronGeometry(.29,0),mats.white,g,[0,1.05,0],[.4,.4,0]);
    const beam=mesh(new THREE.CylinderGeometry(.04,.3,2.3,5,1,true),new THREE.MeshBasicMaterial({color:0x42dbd7,transparent:true,opacity:.09,side:THREE.DoubleSide}),g,[0,1.2,0]);
    const light=pointLight(0x29bebb,2.5,7,[0,1.4,0],g);
    g.userData={x,z,active:false,charge:0,shard,ring,beam,light,index:i};anchors.push(g);
  }
  // Exit is visible from far away, but only accepts a survivor after all three anchors.
  const g=new THREE.Group();g.position.set(0,0,19);world.add(g);
  mesh(new THREE.TorusGeometry(1.65,.12,8,32),mats.red,g,[0,1.8,0],[0,0,0]);
  mesh(new THREE.TorusGeometry(1.23,.035,6,32),mats.cyanDim,g,[0,1.8,0],[0,0,0]);
  mesh(new THREE.CylinderGeometry(.05,.45,3.5,5,1,true),new THREE.MeshBasicMaterial({color:0x58eeea,transparent:true,opacity:.12,side:THREE.DoubleSide}),g,[0,1.8,0]);
  const light=pointLight(0xa12440,3,12,[0,2,0],g);g.userData={light,open:false};exitPortal=g;
}

function makeSurvivor(kind){
  const root=new THREE.Group(), rig=new THREE.Group();root.add(rig);
  const cloak=new THREE.MeshStandardMaterial({color:kind==='chef'?0xddd8c9:0x111518,roughness:.88});
  const trim=kind==='chef'?mats.dark:new THREE.MeshStandardMaterial({color:0x262b2e,roughness:.7});
  const skin=kind==='chef'?new THREE.MeshStandardMaterial({color:0xaaa18f,roughness:.85}):mats.dark;
  // Recognizable silhouette: Cryfrin's hunched black coat; Chef Jeff's ivory toque and apron.
  capsule(rig,cloak,[0,1.08,0],.34,.53);
  const torso=mesh(new THREE.CylinderGeometry(.31,.38,.7,7),cloak,rig,[0,1.14,0]);torso.rotation.z=-.08;
  const head=mesh(new THREE.IcosahedronGeometry(.27,1),skin,rig,[0,1.86,.02]);head.scale.set(.9,1.1,.85);
  if(kind==='chef'){
    const apron=box(rig,[0,1.05,.29],[.43,.68,.08],trim);apron.rotation.x=-.08;
    mesh(new THREE.CylinderGeometry(.23,.18,.16,8),mats.white,rig,[0,2.14,0]);
    const puff=mesh(new THREE.SphereGeometry(.24,8,6),mats.white,rig,[0,2.34,0]);puff.scale.set(.88,.7,.85);
    mesh(new THREE.SphereGeometry(.08,7,5),mats.white,rig,[.13,2.47,0]);
    for(const x of [-.22,.22])capsule(rig,cloak,[x,1.18,0],.12,.46,[0,0,x<0?-.2:.2]);
  } else {
    const hood=mesh(new THREE.ConeGeometry(.31,.31,5),mats.black,rig,[0,2.08,0]);hood.rotation.x=.1;
    const mask=mesh(new THREE.PlaneGeometry(.18,.16),mats.cyanDim,rig,[0,1.86,.26]);
    for(let i=0;i<4;i++){const gl=mesh(new THREE.BoxGeometry(.035,.035,.02),i===0?mats.cyan:mats.redGlow,rig,[.14+(Math.random()-.5)*.24,1.4+Math.random()*.5,.34]);gl.userData.glitch=true;}
    for(const x of [-.24,.24])capsule(rig,cloak,[x,1.12,0],.14,.55,[0,0,x<0?-.28:.22]);
  }
  const arms=[],legs=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*.39,1.38,0);rig.add(arm);capsule(arm,cloak,[0,-.31,0],.135,.38,[0,0,side*.12]);capsule(arm,trim,[0,-.68,0],.1,.28,[0,0,side*.08]);mesh(new THREE.IcosahedronGeometry(.12,0),skin,arm,[0,-.91,.02]);arms.push(arm);
    const leg=new THREE.Group();leg.position.set(side*.17,.77,0);rig.add(leg);capsule(leg,trim,[0,-.29,0],.14,.33);mesh(new THREE.BoxGeometry(.28,.15,.43),mats.dark,leg,[0,-.57,.1]);legs.push(leg);
  }
  root.userData={kind,rig,arms,legs,head,walk:0};root.position.set(0,0,15);world.add(root);return root;
}
function makeVeyrox(){
  const root=new THREE.Group(),rig=new THREE.Group();root.add(rig);
  const blue=new THREE.MeshStandardMaterial({color:0x102e52,roughness:.32,metalness:.27,emissive:0x07192c,emissiveIntensity:.55});
  const blueLight=new THREE.MeshStandardMaterial({color:0x287ac0,roughness:.3,metalness:.3});
  const faceMat=new THREE.MeshStandardMaterial({color:0xaebfc9,roughness:.48});
  const body=mesh(new THREE.IcosahedronGeometry(.63,1),blue,rig,[0,1.92,0]);body.scale.set(.9,1.25,.78);
  const head=mesh(new THREE.IcosahedronGeometry(.43,1),blue,rig,[0,2.77,.04]);head.scale.set(1,.82,.86);
  // One side of the creature's real face remains exposed beneath the crawling symbiote.
  const cheek=mesh(new THREE.SphereGeometry(.22,8,7),faceMat,rig,[.13,2.7,.39]);cheek.scale.set(.82,.9,.42);
  for(const side of [-1,1])mesh(new THREE.SphereGeometry(.055,8,6),mats.redGlow,rig,[side*.19,2.83,.4]);
  const tentacles=[];
  for(let i=0;i<6;i++){
    const side=i%2?1:-1,leg=i<2,group=new THREE.Group();group.position.set(side*(leg?.35:.49),leg?1.82:2.17,(i%3-1)*.15);rig.add(group);
    const pts=leg?[v3(0,0,0),v3(side*.22,-.43,.08),v3(side*.42,-1.02,.16),v3(side*.55,-1.65,.2),v3(side*.5,-1.78,-.18)]:[v3(0,0,0),v3(side*.35,.05,.22),v3(side*.7,-.06,.5),v3(side*.85,-.54,.56),v3(side*.6,-.84,.7)];
    const curve=new THREE.CatmullRomCurve3(pts);const tube=mesh(new THREE.TubeGeometry(curve,18,leg?.21:.145,7,false),i%3===0?blueLight:blue,group,[0,0,0]);
    for(let k=0;k<4;k++)mesh(new THREE.IcosahedronGeometry(.105,0),k%2?blueLight:mats.dark,group,[pts[k+1].x,pts[k+1].y,pts[k+1].z]);
    tentacles.push({group,leg,side,index:i});
  }
  root.userData={kind:'veyrox',rig,head,tentacles,walk:0};root.position.set(-16,0,-15);world.add(root);return root;
}
function makeSubject(){
  const root=new THREE.Group(),rig=new THREE.Group();root.add(rig);
  const obsidian=new THREE.MeshStandardMaterial({color:0x101215,roughness:.42,metalness:.4});
  const porcelain=new THREE.MeshStandardMaterial({color:0xbfc6c3,roughness:.36,metalness:.22});
  const blood=new THREE.MeshStandardMaterial({color:0x641521,roughness:.44,metalness:.25});
  // Subject's torso is deliberately split into faceted plates, with no ordinary face.
  const body=mesh(new THREE.IcosahedronGeometry(.56,1),obsidian,rig,[0,1.42,0]);body.scale.set(.72,1.18,.53);
  for(let i=0;i<13;i++){
    const shard=mesh(new THREE.TetrahedronGeometry(.2+Math.random()*.25,0),i%3===0?porcelain:(i%3===1?blood:obsidian),rig,[(Math.random()-.5)*.85,1.05+Math.random()*1.25,(Math.random()-.5)*.5],[Math.random()*3,Math.random()*3,Math.random()*3]);
  }
  const head=mesh(new THREE.IcosahedronGeometry(.37,0),obsidian,rig,[0,2.45,0]);head.scale.set(.88,1.15,.72);
  const face=triangleMesh(rig,mats.redGlow,[0,2.46,.292],.23);face.rotation.z=Math.PI;
  const brow=mesh(new THREE.TetrahedronGeometry(.15,0),blood,rig,[0,2.76,.18],[0,0,Math.PI]);
  const shoulders=[];
  for(const side of [-1,1]){
    const shoulder=mesh(new THREE.OctahedronGeometry(.29,0),side===-1?porcelain:obsidian,rig,[side*.49,1.89,0]);shoulders.push(shoulder);
  }
  const limbs=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*.5,1.85,0);rig.add(arm);
    capsule(arm,side===-1?obsidian:porcelain,[side*.06,-.43,0],.16,.45,[0,0,side*.08]);
    mesh(new THREE.CylinderGeometry(.165,.165,.13,6),blood,arm,[side*.06,-.58,0]);
    capsule(arm,side===-1?porcelain:obsidian,[side*.1,-.91,0],.12,.48,[0,0,side*.14]);
    mesh(new THREE.OctahedronGeometry(.19,0),obsidian,arm,[side*.12,-1.23,.04]);limbs.push(arm);
    const leg=new THREE.Group();leg.position.set(side*.24,.85,0);rig.add(leg);
    capsule(leg,side===-1?obsidian:porcelain,[0,-.32,0],.17,.37,[0,0,side*.06]);
    mesh(new THREE.CylinderGeometry(.17,.17,.12,6),blood,leg,[0,-.48,0]);
    capsule(leg,side===-1?porcelain:obsidian,[side*.06,-.79,0],.13,.37,[0,0,-side*.1]);
    mesh(new THREE.BoxGeometry(.32,.18,.46),obsidian,leg,[0,-1.07,.1]);limbs.push(leg);
  }
  // Rectangular glitches and triangular slivers orbit the corrupted form.
  const orbit=[];
  for(let i=0;i<16;i++){
    const geo=i%2?new THREE.TetrahedronGeometry(.12+Math.random()*.17,0):new THREE.BoxGeometry(.08+Math.random()*.18,.1+Math.random()*.23,.045);
    const piece=mesh(geo,i%4===0?mats.redGlow:(i%3===0?porcelain:obsidian),rig,[Math.cos(i)*(.7+Math.random()*.24),.4+Math.random()*2.2,Math.sin(i)*(.45+Math.random()*.25)],[Math.random()*3,Math.random()*3,Math.random()*3]);piece.userData={orbit:i,phase:Math.random()*6};orbit.push(piece);
  }
  root.userData={kind:'subject',rig,head,limbs,orbit,walk:0};root.position.set(-16,0,-15);world.add(root);return root;
}

// -----------------------------------------------------------------------------
// Round, controls, collision, AI, and presentation loop
// -----------------------------------------------------------------------------
const titleScreen=document.querySelector('#title-screen');
const hud=document.querySelector('#hud');
const roundEnd=document.querySelector('#round-end');
const timerEl=document.querySelector('#timer');
const objectiveCount=document.querySelector('#objective-count');
const objectiveProgress=document.querySelector('#objective-progress');
const objectiveHint=document.querySelector('#objective-hint');
const promptEl=document.querySelector('#prompt');
const promptText=document.querySelector('#prompt-text');
const promptMeter=document.querySelector('#prompt-meter');
const toastEl=document.querySelector('#toast');
const healthFill=document.querySelector('#health-fill');
const threatText=document.querySelector('#threat-text');
const directionEl=document.querySelector('#direction');
const coinsEl=document.querySelector('#coins');
const xpEl=document.querySelector('#xp');
const abilityCooldown=document.querySelector('#ability-cooldown');
let interactHeld=false, interactTarget=null, interactCharge=0;
let joyX=0, joyY=0, touchRun=false;

for(const button of document.querySelectorAll('.char-pick')){
  button.addEventListener('click',()=>{
    document.querySelectorAll('.char-pick').forEach(b=>b.classList.remove('active'));
    button.classList.add('active');activeCharacter=button.dataset.char;
  });
}

document.querySelector('#start-button').addEventListener('click',startRound);
document.querySelector('#restart-button').addEventListener('click',startRound);
document.querySelector('#menu-button').addEventListener('click',showMenu);

function showMenu(){
  running=false;ended=true;
  titleScreen.classList.remove('hide');hud.classList.add('hidden');roundEnd.classList.add('hidden');
}

function startRound(){
  running=true;ended=false;roundTime=240;progress=0;health=100;coolUntil=0;
  interactHeld=false;interactCharge=0;interactTarget=null;pitch=.18;yaw=0;
  mapIndex=(mapIndex+1)%maps.length;
  createMap(mapIndex);
  survivor=makeSurvivor(activeCharacter);
  killer=Math.random()<.5?makeSubject():makeVeyrox();
  survivor.position.set(0,0,15);killer.position.set(-16,0,-15);
  document.querySelector('#survivor-label').textContent=activeCharacter==='chef'?'CHEF JEFF':'CRYFRIN';
  document.querySelector('#portrait-symbol').textContent=activeCharacter==='chef'?'◉':'◢';
  document.querySelector('#ability-name').textContent=activeCharacter==='chef'?'SUPPLY DROP':'AFTERIMAGE';
  document.querySelector('#ability-desc').textContent=activeCharacter==='chef'?'HEAL + REPAIR':'SHORT-CIRCUIT';
  titleScreen.classList.add('hide');hud.classList.remove('hidden');roundEnd.classList.add('hidden');
  updateObjectiveHUD();updateHealthHUD();showToast('THE FRACTURE IS OPEN');
}

function showToast(text){
  toastEl.textContent=text;toastEl.classList.add('show');toastTimer=2.2;
}

function endRound(won){
  if(ended)return;ended=true;running=false;
  const rewardCoins=won?120:45,rewardXp=won?300:140;
  coins+=rewardCoins;xp+=rewardXp;coinsEl.textContent=String(coins).padStart(3,'0');xpEl.textContent=String(xp).padStart(3,'0');
  document.querySelector('#end-title').textContent=won?'YOU ESCAPED':'YOU WERE FRACTURED';
  document.querySelector('#end-copy').textContent=won?'The breach closes. For now.':'The dimension keeps what it takes.';
  document.querySelector('#reward-coins').textContent='+'+rewardCoins;
  document.querySelector('#reward-xp').textContent='+'+rewardXp;
  roundEnd.classList.remove('hidden');
}

function updateHealthHUD(){healthFill.style.width=clamp(health,0,100)+'%';}
function updateObjectiveHUD(){
  objectiveCount.textContent=String(progress).padStart(2,'0')+' / 03';objectiveProgress.style.width=(progress/3*100)+'%';
  objectiveHint.innerHTML=progress>=3?'Reach the open portal at the northern breach.':'Find the anchors. Hold <b>E</b> to stabilize.';
  if(exitPortal)exitPortal.userData.open=progress>=3;
}

function showPrompt(target,text){
  interactTarget=target;promptEl.classList.remove('hidden');promptText.textContent=text;
}
function hidePrompt(){interactTarget=null;interactCharge=0;promptEl.classList.add('hidden');promptMeter.style.width='0%';}

function collides(x,z,r=.28){
  if(x<-20+r||x>20-r||z<-20+r||z>20-r)return true;
  for(const s of solid){if(Math.abs(x-s.x)<=s.w/2+r&&Math.abs(z-s.z)<=s.d/2+r)return true;}
  return false;
}

function moveEntity(entity,dx,dz,speed,dt){
  const oldX=entity.position.x,oldZ=entity.position.z;
  if(!collides(oldX+dx*speed*dt,oldZ,.34))entity.position.x+=dx*speed*dt;
  if(!collides(entity.position.x,oldZ+dz*speed*dt,.34))entity.position.z+=dz*speed*dt;
}

window.addEventListener('keydown',e=>{keys.add(e.code);if(e.code==='KeyE')interactHeld=true;if(e.code==='KeyQ')useAbility();});
window.addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='KeyE')interactHeld=false;});
window.addEventListener('mousemove',e=>{if(running&&(document.pointerLockElement===canvas||mouseDown)){yaw-=e.movementX*.0025;pitch=clamp(pitch-e.movementY*.0018,-.12,.72);}});
canvas.addEventListener('mousedown',()=>{mouseDown=true;if(!document.pointerLockElement&&running)canvas.requestPointerLock?.();});
window.addEventListener('mouseup',()=>{mouseDown=false;});

const joy=document.querySelector('#joystick'),joyKnob=document.querySelector('#joy-knob');
let joyPointer=null;
function resetJoy(){joyPointer=null;joyX=joyY=0;joyKnob.style.transform='translate(-50%, -50%)';}
joy.addEventListener('pointerdown',e=>{e.preventDefault();joyPointer=e.pointerId;joy.setPointerCapture(e.pointerId);updateJoy(e);});
joy.addEventListener('pointermove',e=>{if(e.pointerId===joyPointer)updateJoy(e);});
joy.addEventListener('pointerup',e=>{if(e.pointerId===joyPointer)resetJoy();});
joy.addEventListener('pointercancel',resetJoy);joy.addEventListener('lostpointercapture',resetJoy);
function updateJoy(e){const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,max=joy.offsetWidth*.32;joyX=clamp((e.clientX-cx)/max,-1,1);joyY=clamp((e.clientY-cy)/max,-1,1);joyKnob.style.transform=`translate(calc(-50% + ${joyX*max}px),calc(-50% + ${joyY*max}px))`;}
const lookZone=document.querySelector('#look-zone');let lookPointer=null,lastLX=0,lastLY=0;
lookZone.addEventListener('pointerdown',e=>{if(!running)return;e.preventDefault();lookPointer=e.pointerId;lastLX=e.clientX;lastLY=e.clientY;lookZone.setPointerCapture(e.pointerId);});
lookZone.addEventListener('pointermove',e=>{if(e.pointerId!==lookPointer)return;const dx=e.clientX-lastLX,dy=e.clientY-lastLY;lastLX=e.clientX;lastLY=e.clientY;yaw-=dx*.004;pitch=clamp(pitch-dy*.003,-.12,.72);});
function resetLook(e){if(!e||e.pointerId===lookPointer)lookPointer=null;}
lookZone.addEventListener('pointerup',resetLook);lookZone.addEventListener('pointercancel',resetLook);lookZone.addEventListener('lostpointercapture',resetLook);
function bindHold(id,setValue){const el=document.querySelector(id);let heldPointer=null;el.addEventListener('pointerdown',e=>{e.preventDefault();heldPointer=e.pointerId;el.setPointerCapture(e.pointerId);el.classList.add('pressed');setValue(true);});const release=e=>{if(e&&heldPointer!==e.pointerId)return;heldPointer=null;el.classList.remove('pressed');setValue(false);};el.addEventListener('pointerup',release);el.addEventListener('pointercancel',release);el.addEventListener('lostpointercapture',release);}
bindHold('#touch-run',v=>touchRun=v);
bindHold('#touch-interact',v=>interactHeld=v);
const touchAbility=document.querySelector('#touch-ability');
touchAbility.addEventListener('pointerdown',e=>{e.preventDefault();touchAbility.classList.add('pressed');touchAbility.setPointerCapture(e.pointerId);});
touchAbility.addEventListener('pointerup',e=>{touchAbility.classList.remove('pressed');useAbility();});
touchAbility.addEventListener('pointercancel',e=>touchAbility.classList.remove('pressed'));

function useAbility(){
  if(!running||performance.now()<coolUntil)return;
  coolUntil=performance.now()+12000;
  if(activeCharacter==='chef'){health=clamp(health+25,0,100);updateHealthHUD();showToast('SUPPLY DROP // HEALTH RESTORED');}
  else{const away=new THREE.Vector3().subVectors(survivor.position,killer.position).setY(0).normalize();moveEntity(survivor,away.x,away.z,4.2,.12);showToast('AFTERIMAGE // DISPLACEMENT');}
}

function animateKiller(dt,t){
  if(!killer||!survivor)return;
  const to=new THREE.Vector3().subVectors(survivor.position,killer.position);to.y=0;const dist=to.length();
  if(dist>0.2){to.normalize();moveEntity(killer,to.x,to.z,dist<3?2.15:1.55,dt);killer.lookAt(survivor.position.x,killer.position.y,survivor.position.z);}
  killer.userData.rig.rotation.z=Math.sin(t*2)*.025;
  killer.userData.walk+=dt*(dist<.2?2:5);
  if(killer.userData.tentacles){killer.userData.tentacles.forEach(q=>q.group.rotation.z=Math.sin(t*3+q.index)*.16);}
  if(killer.userData.orbit){killer.userData.orbit.forEach(p=>{p.rotation.x+=dt*.8;p.position.x=Math.cos(t+p.userData.phase)*(.7+Math.random()*0.01);p.position.z=Math.sin(t+p.userData.phase)*(.45+Math.random()*0.01);});}
  if(dist<1.55){health-=dt*(dist<.8?24:10);updateHealthHUD();if(health<=0)endRound(false);}
}

function updateObjectives(dt,t){
  let nearest=null,nearestD=Infinity;
  for(const a of anchors){
    if(a.userData.active)continue;
    const d=survivor.position.distanceTo(a.position);if(d<nearestD){nearestD=d;nearest=a;}
  }
  for(const a of anchors){a.userData.ring.rotation.z+=dt*.35;a.userData.shard.rotation.y+=dt*.6;if(a.userData.active)a.userData.ring.material=mats.redGlow;}
  if(nearestD<2.05){showPrompt(nearest,'STABILIZE ANCHOR');}
  else if(progress>=3&&survivor.position.distanceTo(exitPortal.position)<2.1){showPrompt(exitPortal,'ESCAPE THE FRACTURE');}
  else hidePrompt();
  if(interactHeld&&interactTarget){
    if(interactTarget===nearest||interactTarget===exitPortal&&progress>=3){
      interactCharge+=dt*(activeCharacter==='cryfrin'?1.12:1);promptMeter.style.width=clamp(interactCharge/1.7*100,0,100)+'%';
      if(interactCharge>=1.7){
        if(interactTarget===nearest){nearest.userData.active=true;nearest.userData.charge=0;progress++;nearest.userData.ring.material=mats.redGlow;nearest.userData.light.intensity=5;showToast('ANCHOR STABILIZED // '+progress+' OF 3');updateObjectiveHUD();}
        else endRound(true);
        interactCharge=0;hidePrompt();
      }
    }
  }else if(!interactHeld)interactCharge=Math.max(0,interactCharge-dt*.8);
}

function updateSurvivor(dt,t){
  let mx=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0)+joyX;
  let mz=(keys.has('KeyS')?1:0)-(keys.has('KeyW')?1:0)+joyY;
  const len=Math.hypot(mx,mz);if(len>1){mx/=len;mz/=len;}
  if(len>.05){
    const sin=Math.sin(yaw),cos=Math.cos(yaw);
    const dx=mx*cos-mz*sin,dz=mx*sin+mz*cos;
    const runningMove=keys.has('ShiftLeft')||keys.has('ShiftRight')||touchRun;
    moveEntity(survivor,dx,dz,runningMove?6.2:3.8,dt);survivor.rotation.y=Math.atan2(dx,dz);survivor.userData.walk+=dt*(runningMove?11:7);
  }
  for(let i=0;i<survivor.userData.legs.length;i++){survivor.userData.legs[i].rotation.x=Math.sin(survivor.userData.walk+(i?Math.PI:0))* (len>.05?.38:.08);survivor.userData.arms[i].rotation.x=-Math.sin(survivor.userData.walk+(i?Math.PI:0))* (len>.05?.22:.04);}
  survivor.userData.rig.position.y=Math.abs(Math.sin(survivor.userData.walk))* (len>.05?.035:0);
}

function updateCamera(dt){
  if(!survivor)return;
  const target=survivor.position.clone().add(v3(0,1.65,0));
  const cp=Math.cos(pitch),sp=Math.sin(pitch);
  const desired=target.clone().add(v3(Math.sin(yaw)*cameraDist*cp,Math.sin(pitch)*cameraDist+1.2,Math.cos(yaw)*cameraDist*cp));
  camera.position.lerp(desired,1-Math.pow(.001,dt));camera.lookAt(target);
}

function updateHUD(){
  const m=Math.floor(roundTime/60),s=Math.floor(roundTime%60);timerEl.textContent=String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
  const dist=killer&&survivor?killer.position.distanceTo(survivor.position):99;
  const bars=document.querySelectorAll('.threat-bars i');bars.forEach((b,i)=>b.classList.toggle('hot',dist<10+i*1.5));
  threatText.textContent=dist<4?'CRITICAL':dist<9?'HIGH':dist<15?'MEDIUM':'LOW';
  if(anchors.length&&survivor){
    const target=progress>=3?exitPortal:anchors.reduce((a,b)=>a.position.distanceTo(survivor.position)<b.position.distanceTo(survivor.position)?a:b);
    if(target&&exitPortal){
      const dir=new THREE.Vector3().subVectors(target.position,survivor.position);const screenAngle=Math.atan2(dir.x,dir.z)-yaw;
      directionEl.innerHTML=progress>=3?'ESCAPE SIGNAL <b>'+('◆')+'</b>':'ANCHOR SIGNAL <b>'+Math.abs(screenAngle)<.6?'▲':'·'+'</b>';
    }
  }
  const now=performance.now(),remain=Math.max(0,coolUntil-now)/12000;abilityCooldown.style.width=(remain*100)+'%';
  directionEl.innerHTML=progress>=3?'ESCAPE SIGNAL <b>◆</b>':'ANCHOR SIGNAL <b>···</b>';
}

function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.05),t=clock.elapsedTime;
  for(const shard of mapObjects){shard.position.y=shard.userData.float.base+Math.sin(t*shard.userData.float.speed+shard.userData.float.phase)*.35;shard.rotation.x+=dt*.12;}
  for(let i=0;i<flickerLights.length;i++){const l=flickerLights[i];l.intensity=4.2+(Math.random()-.5)*(i%3===0?4:1.4);}
  if(running&&!ended){roundTime-=dt;if(roundTime<=0){endRound(false);return;}updateSurvivor(dt,t);animateKiller(dt,t);updateObjectives(dt,t);updateCamera(dt);updateHUD();}
  else updateCamera(dt);
  renderer.render(scene,camera);
}

createMap(0);survivor=makeSurvivor(activeCharacter);killer=makeSubject();survivor.position.set(0,0,15);killer.position.set(-16,0,-15);running=false;updateCamera(.016);animate();
