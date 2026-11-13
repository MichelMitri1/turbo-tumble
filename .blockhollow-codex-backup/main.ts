import * as T from 'three';
import './styles.css';
import { atlas, B, names, colors, solid, plants, logs, blockIds, tile } from './blocks';
import { World, SEA } from './world';
import { BIOMES } from './biomes';
import { BreakOverlay, Particles, Weather } from './effects';
import { TOOL_LIFE, combatHit, fallDamage, spendExhaustion, canSprint } from './mechanics';
import { QUALITY, loadQuality, applyQuality, skyEnvironment } from './graphics';
import type { Quality } from './graphics';

const root=document.querySelector<HTMLDivElement>('#game')!;
root.innerHTML=`<div id="view"></div><div id="vignette"></div><div id="hud" hidden><div id="location"></div><div id="crosshair">+</div><div id="target"></div><div id="attack-meter"><i></i></div><div id="breath"></div><div id="toast"></div><div id="survival"></div><div id="hotbar"></div><div id="hint">WASD move · Space jump · Shift sprint · C sneak · E inventory · Esc pause</div></div><div id="overlay"></div>`;
const $=(id:string)=>document.getElementById(id)!;
const scene=new T.Scene();scene.background=new T.Color('#a3c9d8');scene.fog=new T.Fog('#a3c9d8',36,73);
const renderer=new T.WebGLRenderer({antialias:false});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=T.SRGBColorSpace;$('view').append(renderer.domElement);
const camera=new T.PerspectiveCamera(75,innerWidth/innerHeight,.05,180);camera.rotation.order='YXZ';
const ambient=new T.HemisphereLight('#d7eaff','#514936',2.2);scene.add(ambient);
const sunLight=new T.DirectionalLight('#fff1cb',1.4);sunLight.position.set(50,80,30);scene.add(sunLight);
const {texture,canvas:atlasCanvas,normal,roughness,emissive}=atlas();
const material=new T.MeshStandardMaterial({map:texture,normalMap:normal,normalScale:new T.Vector2(.35,.35),roughnessMap:roughness,roughness:1,emissiveMap:emissive,emissive:'#ffffff',emissiveIntensity:1.1,vertexColors:true,alphaTest:.4});
const waterMaterial=new T.MeshStandardMaterial({map:texture,normalMap:normal,normalScale:new T.Vector2(.12,.12),roughness:.22,metalness:.1,vertexColors:true,transparent:true,opacity:.66});
scene.environment=skyEnvironment(renderer).texture;scene.environmentIntensity=.3;
renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
let quality:Quality=loadQuality();applyQuality(quality,renderer,sunLight,material,normal);scene.add(sunLight.target);
const cracks=new BreakOverlay(scene),particles=new Particles(scene),weather=new Weather(scene);
const glowLights=Array.from({length:4},()=>{const light=new T.PointLight('#ffc878',0,9,2);scene.add(light);return light;});
let glowClock=0;

const outline=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1.006,1.006,1.006)),new T.LineBasicMaterial({color:0x202820}));scene.add(outline);outline.visible=false;
const sun=new T.Mesh(new T.BoxGeometry(6,6,.4),new T.MeshBasicMaterial({color:'#fff1bd'}));scene.add(sun);
const moon=new T.Mesh(new T.BoxGeometry(4,4,.4),new T.MeshBasicMaterial({color:'#cbd6eb'}));scene.add(moon);
const cloudGroup=new T.Group();scene.add(cloudGroup);for(let i=0;i<22;i++){const m=new T.Mesh(new T.BoxGeometry(8+i%4*3,1.3,4+i%3*3),new T.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.72}));m.position.set(Math.sin(i*8)*100,53+(i%3)*2,Math.cos(i*7)*100);cloudGroup.add(m);}
scene.add(camera);
const handGroup=new T.Group();camera.add(handGroup);handGroup.position.set(.48,-.4,-.72);handGroup.rotation.set(.15,-.35,.12);
const hand=new T.Mesh(new T.BoxGeometry(.19,.48,.2),new T.MeshLambertMaterial({color:'#bc916e'}));hand.rotation.z=-.2;handGroup.add(hand);
const held=new T.Mesh(new T.BoxGeometry(.27,.27,.27),new T.MeshLambertMaterial({map:texture}));held.position.set(-.07,.17,-.08);handGroup.add(held);
const heldBaseUV=held.geometry.getAttribute('uv').clone();
const handLight=new T.PointLight('#fff3d3',1.2,2);handLight.position.set(.1,0,-.3);camera.add(handLight);
function updateHeld(){const id=Number(bar[selected]);held.visible=Number.isInteger(id)&&(mode==='creative'||(inventory[id]||0)>0);if(!held.visible)return;const uv=held.geometry.getAttribute('uv');const base=heldBaseUV;for(let i=0;i<uv.count;i++)uv.setXY(i,(tile(id,2)%16)/16+.001+base.getX(i)*.0605,1-Math.floor(tile(id,2)/16)/4-.249+base.getY(i)*.248);uv.needsUpdate=true;}
const icons:Record<number,string>={};for(const b of blockIds){const c=document.createElement('canvas');c.width=c.height=32;const ctx=c.getContext('2d')!;ctx.imageSmoothingEnabled=false;ctx.drawImage(atlasCanvas,(tile(b,2)%16)*16,Math.floor(tile(b,2)/16)*16,16,16,0,0,32,32);icons[b]=c.toDataURL();}
const itemNames:Record<string,string>={...Object.fromEntries(names.map((n,i)=>[String(i),n])),stick:'Sticks',pick:'Wood pickaxe',stonepick:'Stone pickaxe',ironpick:'Iron pickaxe',sword:'Stone sword',food:'Apples',coal:'Coal',iron:'Iron ingot',axe:'Stone axe',shovel:'Stone shovel',hoe:'Stone hoe',seeds:'Wheat seeds',wheat:'Wheat',bread:'Bread',wool:'Wool'};
const itemEmoji:Record<string,string>={stick:'╱',pick:'⛏',stonepick:'⛏',ironpick:'⛏',sword:'⚔',food:'●',coal:'◆',iron:'▰',axe:'⚒',shovel:'↟',hoe:'┐',seeds:'⁙',wheat:'♧',bread:'▰',wool:'▧'};
const icon=(id:string)=>icons[+id]?`<img alt="" src="${icons[+id]}">`:`<span class="item-symbol">${itemEmoji[id]??'◆'}</span>`;
type Station={items:Record<string,number>;remaining:number;output:string;count:number};
type SavedCreature={id:number;p:number[];hp:number;angle:number;awake:boolean};
type SavedDrop={id:string;n:number;p:number[];age:number};
type Save={creatures?:SavedCreature[];drops?:SavedDrop[];generation?:number;durability?:Record<string,number>;saturation?:number;exhaustion?:number;spawn?:number[];stations?:Record<string,Station>;growth?:[string,number][];day?:number;version:1;seed:string;mode:string;edits:Record<string,number>;pos:number[];inventory:Record<string,number>;bar:string[];time:number;health:number;hunger:number;};
let world=new World(scene,material,waterMaterial,'Blockhollow');
let mode='survival', started=false, panel='menu', selected=0, health=20,hunger=20,time=.24,vy=0,grounded=false,yaw=0,pitch=0,fly=false,mining=0,mineKey='',holding=false,attackCooldown=0,survivalClock=0,saveClock=0,toastClock=0;
let durability:Record<string,number>={},saturation=5,exhaustion=0,breath=10,breathClock=0,fallStart=0,damageCooldown=0,dayCount=0;
let spawn=new T.Vector3(),stations:Record<string,Station>={},simulationClock=0,attackSwing=0,lastCombat:{damage:number;critical:boolean}|null=null;
let inventory:Record<string,number>={},bar=['2','3','5','7','4','9','16','pick','food'];
const pos=new T.Vector3(8,30,8),keys=new Set<string>(),direction=new T.Vector3();
let target:ReturnType<World['ray']>=null;
let audio:AudioContext|undefined;
function sound(kind:'break'|'place'|'step'|'hurt'|'craft'|'critical',block=0){try{audio??=new AudioContext();void audio.resume();const o=audio.createOscillator(),g=audio.createGain();o.type=kind==='craft'?'sine':'triangle';o.frequency.setValueAtTime(kind==='critical'?900:kind==='craft'?620:kind==='hurt'?90:kind==='step'?(logs.has(block)||block===B.Planks?140:block===B.Sand||block===B.Snow?65:95):220,audio.currentTime);o.frequency.exponentialRampToValueAtTime(40,audio.currentTime+.12);g.gain.setValueAtTime(kind==='step'?.025:.07,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.13);o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.14);}catch{ /* Audio is optional. */ }}
function toast(message:string){$('toast').textContent=message;toastClock=3;}
function hud(){
 updateHeld();
 $('hotbar').innerHTML=bar.map((id,i)=>`<button class="slot ${i===selected?'selected':''}" data-slot="${i}" title="${itemNames[id]} (${i+1})"><small>${i+1}</small>${icon(id)}<b>${mode==='creative'?'∞':inventory[id]||''}</b>${TOOL_LIFE[id]&&(inventory[id]||0)>0?`<i class="durability" style="width:${Math.max(0,((durability[id]??TOOL_LIFE[id])/TOOL_LIFE[id]))*85}%"></i>`:''}</button>`).join('');
 $('survival').innerHTML=mode==='creative'?'<span>CREATIVE · F to fly</span>':`<span class="hearts">${'♥'.repeat(Math.ceil(health/2))}<i>${'♡'.repeat(10-Math.ceil(health/2))}</i></span><span class="hunger">${'◆'.repeat(Math.ceil(hunger/2))}<i>${'◇'.repeat(10-Math.ceil(hunger/2))}</i></span>`;
 $('hotbar').querySelectorAll<HTMLButtonElement>('button').forEach(el=>el.onclick=()=>{selected=Number(el.dataset.slot);hud();});
}
function wear(id:string,cost=1){if(mode==='creative'||!TOOL_LIFE[id]||!(inventory[id]>0))return;durability[id]=(durability[id]??TOOL_LIFE[id])-cost;if(durability[id]<=0){inventory[id]--;delete durability[id];sound('break');toast(`${itemNames[id]} broke.`);}hud();}
function add(id:string,n=1){inventory[id]=(inventory[id]||0)+n;hud();}
function save(){if(!started)return;const data:Save={creatures:mobs.map(m=>({id:m.id,p:m.group.position.toArray(),hp:m.hp,angle:m.angle,awake:m.awake})),drops:drops.map(d=>({id:d.id,n:d.n,p:d.mesh.position.toArray(),age:d.age})),generation:world.generation,durability,saturation,exhaustion,spawn:spawn.toArray(),stations,growth:[...world.growth],day:dayCount,version:1,seed:world.seedText,mode,edits:world.edits,pos:pos.toArray(),inventory,bar,time,health,hunger};try{localStorage.setItem('blockhollow-world-v1',JSON.stringify(data));return true;}catch{toast('Storage is full. Download your world from the pause menu.');return false;}}
function validSave(s:unknown):s is Save {
 if(!s||typeof s!=='object')return false;const v=s as Save;
 const item=(id:string)=>Object.hasOwn(itemNames,id)&&id!=='0';
 return v.version===1&&typeof v.seed==='string'&&v.seed.length<=80&&['survival','creative'].includes(v.mode)
  &&Array.isArray(v.pos)&&v.pos.length===3&&v.pos.every(n=>Number.isFinite(n)&&Math.abs(n)<10000000)
  &&Array.isArray(v.bar)&&v.bar.length===9&&v.bar.every(id=>typeof id==='string'&&item(id))
  &&!!v.inventory&&typeof v.inventory==='object'&&Object.entries(v.inventory).every(([id,n])=>item(id)&&Number.isInteger(n)&&n>=0&&n<=10000000)
  &&Number.isFinite(v.time)&&v.time>=0&&v.time<1&&Number.isFinite(v.health)&&v.health>=0&&v.health<=20&&Number.isFinite(v.hunger)&&v.hunger>=0&&v.hunger<=20
  &&(v.creatures===undefined||Array.isArray(v.creatures)&&v.creatures.length<=14&&new Set(v.creatures.map(m=>m.id)).size===v.creatures.length&&v.creatures.every(m=>!!m&&Number.isInteger(m.id)&&m.id>=0&&m.id<14&&Array.isArray(m.p)&&m.p.length===3&&m.p.every(n=>Number.isFinite(n)&&Math.abs(n)<10000000)&&Number.isFinite(m.hp)&&m.hp>0&&m.hp<=12&&Number.isFinite(m.angle)&&typeof m.awake==='boolean'))
  &&(v.drops===undefined||Array.isArray(v.drops)&&v.drops.length<=128&&v.drops.every(d=>!!d&&item(d.id)&&Number.isInteger(d.n)&&d.n>0&&d.n<=1000000&&Array.isArray(d.p)&&d.p.length===3&&d.p.every(n=>Number.isFinite(n)&&Math.abs(n)<10000000)&&Number.isFinite(d.age)&&d.age>=0&&d.age<=300))
  &&(v.generation===undefined||v.generation===1||v.generation===2)
  &&(v.durability===undefined||!!v.durability&&typeof v.durability==='object'&&Object.entries(v.durability).every(([id,n])=>Object.hasOwn(TOOL_LIFE,id)&&Number.isFinite(n)&&n>=0&&n<=TOOL_LIFE[id]))
  &&(v.spawn===undefined||Array.isArray(v.spawn)&&v.spawn.length===3&&v.spawn.every(n=>Number.isFinite(n)&&Math.abs(n)<10000000))
  &&(v.saturation===undefined||Number.isFinite(v.saturation)&&v.saturation>=0&&v.saturation<=20)
  &&(v.exhaustion===undefined||Number.isFinite(v.exhaustion)&&v.exhaustion>=0&&v.exhaustion<100)
  &&(v.day===undefined||Number.isInteger(v.day)&&v.day>=0)
  &&(v.growth===undefined||Array.isArray(v.growth)&&v.growth.length<10000&&v.growth.every(e=>Array.isArray(e)&&e.length===2&&/^-?\d+,\d+,-?\d+$/.test(e[0])&&Number.isFinite(e[1])&&e[1]>=0))
  &&(v.stations===undefined||!!v.stations&&typeof v.stations==='object'&&Object.entries(v.stations).every(([key,st])=>/^-?\d+,\d+,-?\d+$/.test(key)&&!!st&&typeof st==='object'&&Number.isFinite(st.remaining)&&st.remaining>=0&&st.remaining<=60&&Number.isInteger(st.count)&&st.count>=0&&st.count<=1000000&&(st.output===''||item(st.output))&&!!st.items&&typeof st.items==='object'&&Object.entries(st.items).every(([id,n])=>item(id)&&Number.isInteger(n)&&n>=0&&n<=1000000)))
  &&!!v.edits&&typeof v.edits==='object'&&Object.entries(v.edits).every(([key,n])=>/^-?\d+,\d+,-?\d+$/.test(key)&&Number(key.split(',')[1])>0&&Number(key.split(',')[1])<64&&Number.isInteger(n)&&n>=0&&(n===0||blockIds.includes(n)));
}
function readSave():Save|null {try{const s:unknown=JSON.parse(localStorage.getItem('blockhollow-world-v1')||'null');return validSave(s)?s:null;}catch{return null;}}
function importWorld(){const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;try{if(file.size>10000000)throw new Error('World file is too large.');const data:unknown=JSON.parse(await file.text());if(!validSave(data))throw new Error('This is not a valid Blockhollow world.');start(data);}catch(e){const message=document.createElement('p');message.setAttribute('role','alert');message.textContent=e instanceof Error?e.message:'Could not load world.';$('overlay').querySelector('.menu-actions')?.append(message);}};input.click();}

function lock(){if(!started)return;panel='';$('overlay').hidden=true;keys.clear();void renderer.domElement.requestPointerLock()?.catch(()=>{toast('Click the world to capture your mouse.');});}
function resetMining(){mining=0;mineKey='';cracks.hide();}
function show(html:string){resetMining();rightHeld=false;eatTime=0;$('overlay').hidden=false;$('overlay').innerHTML=html;holding=false;keys.clear();if(document.pointerLockElement)document.exitPointerLock();}
function menu(){panel='menu';const saved=readSave();show(`<div class="menu"><a class="back" href="/">← THE ARCADE</a><div class="eyebrow">AN ENDLESS LITTLE ADVENTURE</div><h1>BLOCK<span>HOLLOW</span></h1><div class="splash">One more block.</div><p class="intro">A world to get lost in.<br>A place to make your own.</p><div class="menu-actions">${saved?'<button id="continue" class="primary">Continue your world <span>→</span></button>':''}<button id="new" ${saved?'':'class="primary"'}>Create a new world <span>＋</span></button><button id="how">How to play <span>?</span></button><button id="import">Import downloaded world <span>↑</span></button></div><div class="menu-foot">EXPLORE · GATHER · CRAFT · BUILD</div></div><div class="edition">BLOCKHOLLOW<br><span>Browser edition / Original textures & audio</span></div>`);
 $('new').onclick=createMenu;$('import').onclick=importWorld;if(saved)$('continue').onclick=()=>start(saved);$('how').onclick=()=>{panel='help';show(`<section class="dialog"><div class="eyebrow">YOUR FIRST DAY</div><h2>Make yourself at home.</h2><p>Hold left click to gather wood. Open your inventory with E, turn logs into planks, and make a workbench and a pickaxe. Place a workbench nearby to craft better tools. Use a furnace to smelt, a chest to store supplies, and a bed to set your respawn point. Hoe dirt beside water and plant seeds to grow wheat. Build shelter before nightfall.</p><div class="controls"><b>W A S D</b><span>Move</span><b>Mouse</b><span>Look around</span><b>Space / Shift / C</b><span>Jump or swim / Sprint / Sneak</span><b>Left / Right click</b><span>Mine or attack / Place or eat</span><b>1–9 / Scroll</b><span>Select hotbar slot</span><b>E / Esc</b><span>Inventory / Pause</span><b>F / Q</b><span>Creative flight / Fly down</span></div><p>Worlds save automatically on this device. Falling, fully charged hits can crit; sprint hits knock enemies back. Desktop keyboard and mouse recommended.</p><button id="back">Back</button></section>`);$('back').onclick=menu;};}
function createMenu(){panel='create';show(`<section class="dialog"><div class="eyebrow">A FRESH START</div><h2>Your next adventure.</h2><label>World seed<input id="seed" maxlength="80" value="${Math.floor(Math.random()*999999)}" autocomplete="off"></label><label>Game mode<select id="mode"><option value="survival">Survival — gather, craft, stay alive</option><option value="creative">Creative — unlimited blocks and flight</option></select></label><p>Forests, snowfields, deserts, deep caves. Every seed makes a different world.${readSave()?' Creating a world replaces your current local save. You can download it from the pause menu first.':''}</p><button id="begin" class="primary">Let’s go →</button><button id="back">Back</button></section>`);$('begin').onclick=()=>{mode=($('mode') as HTMLSelectElement).value;start(null,($('seed') as HTMLInputElement).value||'Blockhollow');};$('back').onclick=menu;}
function start(saved:Save|null,seed='Blockhollow'){
 world.dispose();clearMobs();particles.clear();clearDrops();resetMining();world=new World(scene,material,waterMaterial,saved?.seed??seed,saved?saved.generation??1:2);world.edits=saved?.edits??{};mode=saved?.mode??mode;inventory=saved?.inventory??{food:3};bar=saved?.bar??['2','3','5','7','4','9','16','pick','food'];health=saved?.health===0?20:saved?.health??20;hunger=saved?.hunger??20;time=saved?.time??.24;
 if(saved)pos.fromArray(saved.health===0?saved.spawn??saved.pos:saved.pos);else{pos.set(8,0,8);for(let n=0;n<150&&world.height(pos.x,pos.z)<=SEA+1;n++){pos.x+=3;pos.z+=2;}pos.y=world.ground(pos.x,pos.z)+.1;}
 durability=saved?.durability??{};saturation=saved?.saturation??5;exhaustion=saved?.exhaustion??0;stations=saved?.stations??{};dayCount=saved?.day??0;world.growth=new Map(saved?.growth??[]);spawn.fromArray(saved?.spawn??pos.toArray());breath=10;fallStart=pos.y;damageCooldown=0;attackCooldown=0;simulationClock=0;vy=0;fly=false;pitch=0;yaw=0;started=true;$('hud').hidden=false;for(let i=0;i<12;i++)world.stream(pos.x,pos.z);spawnMobs(saved?.creatures);for(const d of saved?.drops??[]){drop(d.id,d.n,d.p[0]-.5,d.p[1]-.5,d.p[2]-.5);drops[drops.length-1].age=d.age;}hud();save();lock();toast(mode==='survival'?'Start with a tree. Hold left click to gather logs.':'Unlimited blocks. E opens your building palette.');
}
function pause(){if(!started||panel==='dead')return;panel='pause';save();show(`<section class="dialog pause"><div class="eyebrow">TAKE A BREATHER</div><h2>Game paused.</h2><p>Your world is saved on this device.</p><button id="resume" class="primary">Back to the world →</button><button id="graphics">Graphics & performance</button><button id="download">Download world</button><button id="quit">Save & return to title</button></section>`);$('resume').onclick=lock;$('graphics').onclick=graphicsMenu;$('download').onclick=()=>{save();const blob=new Blob([localStorage.getItem('blockhollow-world-v1')||''],{type:'application/json'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='blockhollow-world.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};$('quit').onclick=()=>{save();started=false;$('hud').hidden=true;menu();};}
function graphicsMenu(){panel='graphics';show(`<section class="dialog"><div class="eyebrow">MAKE IT FEEL RIGHT</div><h2>Graphics & performance</h2><label>Visual quality<select id="quality"><option value="fast">Fast — shorter view, no shadows</option><option value="balanced">Balanced — PBR, soft shadows</option><option value="rich">Rich — longer view, sharper shadows</option></select></label><p>Pixel textures with surface relief, roughness, ambient occlusion and emissive blocks. This renderer uses rasterized lighting, not hardware ray tracing.</p><p>Current rendering: ${renderer.info.render.calls} draw calls · ${Math.round(renderer.info.render.triangles/1000)}k triangles.</p><button id="graphics-back" class="primary">Done</button></section>`);($('quality') as HTMLSelectElement).value=quality;$('quality').onchange=()=>{quality=($('quality') as HTMLSelectElement).value as Quality;applyQuality(quality,renderer,sunLight,material,normal);};$('graphics-back').onclick=pause;}
const recipes:{name:string;out:string;n:number;cost:Record<string,number>;table?:boolean}[]=[
 {name:'Oak planks',out:'7',n:4,cost:{5:1}}, {name:'Sticks',out:'stick',n:4,cost:{7:2}}, {name:'Workbench',out:'15',n:1,cost:{7:4}},
 {name:'Wood pickaxe',out:'pick',n:1,cost:{7:3,stick:2}}, {name:'Stone pickaxe',out:'stonepick',n:1,cost:{3:3,stick:2},table:true},
 {name:'Stone sword',out:'sword',n:1,cost:{3:2,stick:1},table:true}, {name:'Stone bricks',out:'8',n:4,cost:{3:4}},
 {name:'Glowstone',out:'16',n:4,cost:{coal:1,stick:1}}, {name:'Furnace',out:String(B.Furnace),n:1,cost:{3:8},table:true},
 {name:'Iron pickaxe',out:'ironpick',n:1,cost:{iron:3,stick:2},table:true}, {name:'Chest',out:String(B.Chest),n:1,cost:{7:8},table:true},
 {name:'Bed',out:String(B.Bed),n:1,cost:{7:3,wool:3},table:true},
 {name:'Stone axe',out:'axe',n:1,cost:{3:3,stick:2},table:true},
 {name:'Stone shovel',out:'shovel',n:1,cost:{3:1,stick:2},table:true},
 {name:'Stone hoe',out:'hoe',n:1,cost:{3:2,stick:2},table:true},
 {name:'Bread',out:'bread',n:1,cost:{wheat:3}},
 ...[B.Birch,B.Spruce,B.Acacia].map(id=>({name:`${names[id]} → planks`,out:'7',n:4,cost:{[id]:1}})),
];
function nearTable(){for(let x=-3;x<=3;x++)for(let y=-2;y<=2;y++)for(let z=-3;z<=3;z++)if(world.get(pos.x+x,pos.y+y,pos.z+z)===B.Table)return true;return false;}
function openInventory(){panel='inventory';const ids=mode==='creative'?[...blockIds.filter(id=>id!==B.Bedrock&&id!==B.Water&&id!==B.RipeCrop).map(String),'pick','stonepick','ironpick','sword','axe','shovel','hoe','seeds','food','bread']:Object.keys(inventory).filter(id=>inventory[id]>0);const table=nearTable();
 show(`<section class="inventory dialog"><div class="inventory-head"><div><div class="eyebrow">${mode==='creative'?'BUILD WITHOUT LIMITS':'EVERY ADVENTURE STARTS WITH A LOG'}</div><h2>Inventory & crafting</h2></div><button id="close" aria-label="Close inventory">✕</button></div><p>Select an item to equip it in hotbar slot ${selected+1}. Use 1–9 to choose a different slot.</p><div class="inventory-layout"><div><h3>Your supplies</h3><div class="items">${ids.map(id=>`<button class="supply" data-item="${id}" title="${itemNames[id]}">${icon(id)}<span>${itemNames[id]}</span><b>${mode==='creative'?'∞':inventory[id]}</b></button>`).join('')||'<p>Nothing yet. Gather logs by holding left click on a tree.</p>'}</div></div><div><h3>Crafting <small>${table?'Workbench nearby ✓':'Hand crafting'}</small></h3><div class="recipes">${recipes.map((r,i)=>{const available=Object.entries(r.cost).every(([id,n])=>(inventory[id]||0)>=n)&&(!r.table||table);return `<button data-recipe="${i}" ${available?'':'disabled'}>${icon(r.out)}<span><b>${r.name} ×${r.n}</b><small>${Object.entries(r.cost).map(([id,n])=>`${n} ${itemNames[id]}`).join(' · ')}${r.table&&!table?' · Needs nearby workbench':''}</small></span></button>`;}).join('')}</div></div></div><div class="inventory-footer">Hold right click with food selected to eat. C sneaks along edges. Stone and ores need a pickaxe.</div></section>`);
 $('close').onclick=lock;$('overlay').querySelectorAll<HTMLButtonElement>('[data-item]').forEach(e=>e.onclick=()=>{bar[selected]=e.dataset.item!;hud();openInventory();});$('overlay').querySelectorAll<HTMLButtonElement>('[data-recipe]').forEach(e=>e.onclick=()=>{const r=recipes[Number(e.dataset.recipe)];if(!Object.entries(r.cost).every(([id,n])=>(inventory[id]||0)>=n)||r.table&&!nearTable())return;for(const [id,n]of Object.entries(r.cost))inventory[id]-=n;add(r.out,r.n);bar[selected]=r.out;sound('craft');hud();openInventory();});
}
function collide(p:T.Vector3){for(let x=Math.floor(p.x-.29);x<=Math.floor(p.x+.29);x++)for(let y=Math.floor(p.y+.01);y<=Math.floor(p.y+1.75);y++)for(let z=Math.floor(p.z-.29);z<=Math.floor(p.z+.29);z++)if(solid(world.get(x,y,z)))return true;return false;}
function hurt(n:number){if(mode==='creative'||damageCooldown>0||health<=0)return;damageCooldown=.7;exhaustion+=.1;health=Math.max(0,health-n);sound('hurt');$('vignette').classList.add('hurt');setTimeout(()=>$('vignette').classList.remove('hurt'),250);hud();if(health<=0){panel='dead';show('<section class="dialog"><div class="eyebrow">THE WILD HAD OTHER PLANS</div><h2>You fell.</h2><p>Your builds and inventory are safe. Take another breath.</p><button id="respawn" class="primary">Respawn →</button></section>');$('respawn').onclick=()=>{health=20;hunger=20;pos.copy(spawn);if(collide(pos))pos.y=world.ground(pos.x,pos.z)+.1;vy=0;fallStart=pos.y;breath=10;hud();lock();};}}
function place(){const id=bar[selected];if(id==='food'||id==='bread'){if((mode==='creative'||(inventory[id]||0)>0)&&hunger<20&&eatTime===0){eating=id;eatTime=1.6;toast('Eating… keep holding right click');}return;}
 if(!target)return;
 if(id==='hoe'&&(mode==='creative'||inventory.hoe>0)&&(target.b===B.Grass||target.b===B.Dirt)){world.set(target.x,target.y,target.z,B.Farmland);wear('hoe');sound('place');return;}
 if(target.b===B.Chest||target.b===B.Furnace){openStation(target.x,target.y,target.z,target.b);return;}
 if(target.b===B.Bed){spawn.set(target.x+.5,target.y+1.1,target.z+.5);if(time>.73||time<.17){if(mobs.some(m=>m.hostile&&m.group.visible&&m.group.position.distanceTo(pos)<8)){toast('Monsters are too close to sleep.');return;}time=.24;dayCount++;health=Math.min(20,health+4);toast('Good morning. Respawn point set.');}else toast('Respawn point set. Sleep here at night.');save();return;}
 if(target.b===B.Table){openInventory();return;}
 const b=id==='seeds'?B.Crop:Number(id);if(!blockIds.includes(b)||b===B.Bedrock||b===B.Water)return;if(mode!=='creative'&&!(inventory[id]>0)){toast('Gather or craft this item first.');return;}
 const [x,y,z]=target.place;if(y<=0||y>=64||solid(world.get(x,y,z)))return;
 if((b===B.Crop&&world.get(x,y-1,z)!==B.Farmland)||(b===B.Sapling&&![B.Dirt,B.Grass].includes(world.get(x,y-1,z) as 1))){toast(b===B.Crop?'Use a hoe on dirt near water before planting.':'Saplings need grass or dirt.');return;}
 if(solid(b)&&x+1>pos.x-.3&&x<pos.x+.3&&z+1>pos.z-.3&&z<pos.z+.3&&y+1>pos.y&&y<pos.y+1.8)return;
 world.set(x,y,z,b);if(mode!=='creative')inventory[id]--;sound('place');hud();}
let eating='',eatTime=0,rightHeld=false;
function mine(dt:number){if(!holding||!target){resetMining();return;}const key=`${target.x},${target.y},${target.z}:${bar[selected]}`;if(key!==mineKey){resetMining();mineKey=key;}if(target.b===B.Bedrock){cracks.hide();return;}
 const tool=bar[selected],hasTool=mode==='creative'||(inventory[tool]||0)>0,pick=hasTool&&tool.includes('pick'),wood=logs.has(target.b)||[B.Planks,B.Table,B.Chest].includes(target.b as 7),rock=[B.Stone,B.Coal,B.Iron,B.Brick,B.Furnace,B.Sandstone,B.Terracotta].includes(target.b as 3);
 let duration=mode==='creative'?.15:plants.has(target.b)||target.b===B.Leaves?.12:rock?(pick?(tool==='ironpick'?.22:tool==='stonepick'?.38:.65):2.5):wood?(hasTool&&tool==='axe'?.3:1.1):hasTool&&tool==='shovel'?.15:.45;
 if(mode!=='creative'&&(!grounded||world.get(pos.x,pos.y+1.6,pos.z)===B.Water))duration*=5;
 mining+=dt;cracks.show(target.x,target.y,target.z,mining/duration);
 if(Math.floor(mining*9)!==Math.floor((mining-dt)*9)){sound('step',target.b);particles.burst(target.x+.5,target.y+.5,target.z+.5,colors[target.b],2);}
 if(mining>=duration){const {x,y,z,b}=target;
  particles.burst(x+.5,y+.5,z+.5,colors[b],22);
  if(mode!=='creative'){
   if(rock&&!pick)toast('Use a pickaxe to collect stone and ore.');else if(b===B.Iron&&tool==='pick')toast('Iron needs a stone or iron pickaxe.');
   else if(b===B.Leaves){if(Math.random()<.2)drop('food',1,x,y,z);if(Math.random()<.3)drop(String(B.Sapling),1,x,y,z);}
   else if(b===B.TallGrass){if(Math.random()<.5)drop('seeds',1,x,y,z);}
   else if(b===B.DeadBush)drop('stick',2,x,y,z);
   else if(b===B.RipeCrop){drop('wheat',1,x,y,z);drop('seeds',2,x,y,z);}
   else if(b===B.Crop)drop('seeds',1,x,y,z);
   else if(b!==B.Glass&&b!==B.Ice)drop(String(b===B.Grass||b===B.Farmland?B.Dirt:b===B.Coal?'coal':b),1,x,y,z);
   if(hasTool&&!plants.has(b))wear(tool);exhaustion+=.005;
  }
  const stationKey=`${x},${y},${z}`,st=stations[stationKey];if(st){if(st.remaining>0&&st.count>0)drop(st.output==='iron'?'11':'4',st.count,x,y,z);for(const [id,n]of Object.entries(st.items))if(n)drop(id,n,x,y,z);delete stations[stationKey];}
  world.set(x,y,z,b===B.Ice?B.Water:B.Air);sound('break');resetMining();
  if(logs.has(b))for(let dx=-3;dx<=3;dx++)for(let dy=0;dy<=7;dy++)for(let dz=-3;dz<=3;dz++)if(world.get(x+dx,y+dy,z+dz)===B.Leaves)leafDecay.set(`${x+dx},${y+dy},${z+dz}`,3+Math.random()*5);
 }}
const leafDecay=new Map<string,number>();
type Drop={id:string;n:number;mesh:T.Mesh;age:number;vy:number;};const drops:Drop[]=[];const dropGeometry=new T.BoxGeometry(.22,.22,.22);
function drop(id:string,n:number,x:number,y:number,z:number){if(drops.length>=128){const old=drops.shift()!;scene.remove(old.mesh);(old.mesh.material as T.Material).dispose();}const mesh=new T.Mesh(dropGeometry,new T.MeshLambertMaterial({color:colors[Number(id)]||'#d1b572'}));mesh.position.set(x+.5,y+.5,z+.5);scene.add(mesh);drops.push({id,n,mesh,age:0,vy:2});}
function clearDrops(){for(const d of drops){scene.remove(d.mesh);(d.mesh.material as T.Material).dispose();}drops.length=0;leafDecay.clear();}
function updateDrops(dt:number){for(let i=drops.length-1;i>=0;i--){const d=drops[i];d.age+=dt;d.mesh.rotation.y+=dt*1.8;d.vy=Math.max(-15,d.vy-dt*12);const next=d.mesh.position.y+d.vy*dt;if(!solid(world.get(d.mesh.position.x,next-.15,d.mesh.position.z)))d.mesh.position.y=next;else d.vy=0;
 const player=pos.clone().add(new T.Vector3(0,.7,0)),distance=d.mesh.position.distanceTo(player);if(d.age>.5&&distance<2)d.mesh.position.lerp(player,Math.min(1,dt*8));if(d.age>.5&&distance<.8||d.age>300){if(distance<.8){add(d.id,d.n);sound('craft');}scene.remove(d.mesh);(d.mesh.material as T.Material).dispose();drops.splice(i,1);}}}
let activeStation:{x:number;y:number;z:number;b:number}|null=null;
function openStation(x:number,y:number,z:number,b:number){panel='station';activeStation={x,y,z,b};const key=`${x},${y},${z}`,st=stations[key]??={items:{},remaining:0,output:'',count:0};
 const row=(id:string,n:number,attribute:string)=>`<button ${attribute}="${id}">${icon(id)} ${itemNames[id]} ×${n}</button>`;
 show(`<section class="dialog"><div class="eyebrow">${b===B.Chest?'KEEP YOUR FINDS SAFE':'FUEL + HEAT + TIME'}</div><h2>${names[b]}</h2>${b===B.Chest?`<h3>Store one item</h3><div class="station-items">${Object.entries(inventory).filter(([,n])=>n>0).map(([id,n])=>row(id,n,'data-store')).join('')}</div><h3>Take one item</h3>`:`<p id="furnace-status">${st.remaining>0?`Smelting: ${Math.ceil(st.remaining)}s remaining`:'Ready. One coal smelts up to eight items.'}</p><button id="smelt-iron" ${st.remaining>0?'disabled':''}>Smelt iron ore</button><button id="smelt-glass" ${st.remaining>0?'disabled':''}>Smelt sand</button><h3>Collect output</h3>`}<div class="station-items">${Object.entries(st.items).filter(([,n])=>n>0).map(([id,n])=>row(id,n,'data-take')).join('')||'<p>Empty</p>'}</div><button id="station-close" class="primary">Done</button></section>`);
 $('station-close').onclick=lock;
 $('overlay').querySelectorAll<HTMLButtonElement>('[data-store]').forEach(el=>el.onclick=()=>{const id=el.dataset.store!;if((inventory[id]||0)<=0)return;if(TOOL_LIFE[id]&&durability[id]!==undefined){toast('Keep used tools in your inventory.');return;}inventory[id]--;st.items[id]=(st.items[id]||0)+1;hud();openStation(x,y,z,b);});
 $('overlay').querySelectorAll<HTMLButtonElement>('[data-take]').forEach(el=>el.onclick=()=>{const id=el.dataset.take!;if(!(st.items[id]>0))return;st.items[id]--;add(id);openStation(x,y,z,b);});
 if(b===B.Furnace)for(const [button,input,output]of [['smelt-iron','11','iron'],['smelt-glass','4','9']])$(button).onclick=()=>{if(st.remaining>0)return;if(!(inventory[input]>0&&inventory.coal>0)){toast('You need the input material and coal.');return;}const count=Math.min(8,inventory[input]);inventory[input]-=count;inventory.coal--;st.remaining=count*4;st.count=count;st.output=output;hud();openStation(x,y,z,b);};
}
// Lightweight articulated voxel creatures, with ground following and hostile night behaviour.
type Mob={id:number;group:T.Group;legs:T.Mesh[];hostile:boolean;hp:number;angle:number;timer:number;hit:number;panic:number;flash:number;burn:number;knock:T.Vector3;kind:string;awake:boolean;};
const mobs:Mob[]=[];const mobGeometry=new T.BoxGeometry(1,1,1);
function clearMobs(){for(const m of mobs){scene.remove(m.group);m.group.traverse(o=>{if(o instanceof T.Mesh)(o.material as T.Material).dispose();});}mobs.length=0;}
function spawnMobs(saved?:SavedCreature[]){for(let i=0;i<14;i++){const restored=saved?.find(m=>m.id===i);if(saved&&!restored)continue;const hostile=i>=9,g=new T.Group(),legs:T.Mesh[]=[];const kind=hostile?'walker':i%3===0?'sheep':i%3===1?'pig':'cow',tint=hostile?'#657849':kind==='sheep'?'#dfd8c8':kind==='cow'?'#776c57':'#b88070';
 const part=(x:number,y:number,z:number,sx:number,sy:number,sz:number,color:string)=>{const m=new T.Mesh(mobGeometry,new T.MeshLambertMaterial({color}));m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=true;m.receiveShadow=true;g.add(m);return m;};
 part(0,hostile?1.05:.8,0,hostile?.55:.8,hostile?.7:.6,hostile?.35:1.1,tint);part(0,hostile?1.65:1.15,.46,.5,.5,.5,tint);
 for(const x of [-.16,.16]){part(x,hostile?1.7:1.2,.719,.09,.08,.015,'#161e18');}
 if(hostile){for(const x of [-.38,.38])part(x,1.1,.2,.18,.6,.2,tint);for(const x of [-.17,.17])legs.push(part(x,.35,0,.22,.7,.25,'#344557'));}
 else for(const x of [-.25,.25])for(const z of [-.36,.36])legs.push(part(x,.3,z,.19,.6,.19,tint));
 const angle=i*2.4,dist=10+i*2;g.position.set(pos.x+Math.sin(angle)*dist,0,pos.z+Math.cos(angle)*dist);g.position.y=world.ground(g.position.x,g.position.z);if(restored)g.position.fromArray(restored.p);scene.add(g);mobs.push({id:i,group:g,legs,hostile,hp:restored?.hp??(hostile?12:6),angle:restored?.angle??angle,timer:0,hit:0,panic:0,flash:0,burn:0,knock:new T.Vector3(),kind,awake:restored?.awake??false});}}
function removeMob(m:Mob,loot=true){if(loot){drop(m.hostile?'coal':'food',2,m.group.position.x,m.group.position.y,m.group.position.z);if(m.kind==='sheep')drop('wool',2,m.group.position.x,m.group.position.y,m.group.position.z);}scene.remove(m.group);m.group.traverse(o=>{if(o instanceof T.Mesh)(o.material as T.Material).dispose();});mobs.splice(mobs.indexOf(m),1);}
function updateMobs(dt:number,night:boolean){for(const m of [...mobs]){if(night)m.awake=true;m.group.visible=!m.hostile||m.awake;if(!m.group.visible)continue;m.hit=Math.max(0,m.hit-dt);m.panic=Math.max(0,m.panic-dt);m.flash=Math.max(0,m.flash-dt);m.timer-=dt;const d=m.group.position.distanceTo(pos);
 if(d>90){m.group.position.set(pos.x+Math.sin(m.angle)*30,0,pos.z+Math.cos(m.angle)*30);m.group.position.y=world.ground(m.group.position.x,m.group.position.z);}
 if(m.hostile&&!night&&world.skyVisible(m.group.position.x,m.group.position.y+2,m.group.position.z)){m.burn+=dt;if(m.burn>1){m.hp-=2;m.burn=0;particles.burst(m.group.position.x,m.group.position.y+1,m.group.position.z,'#efab4c',5);if(m.hp<=0){removeMob(m);continue;}}}
 if(m.hostile&&d<22)m.angle=Math.atan2(pos.x-m.group.position.x,pos.z-m.group.position.z);
 else if(!m.hostile&&bar[selected]==='wheat'&&(inventory.wheat||mode==='creative')&&d<9&&m.panic===0)m.angle=Math.atan2(pos.x-m.group.position.x,pos.z-m.group.position.z);
 else if(m.timer<0){m.angle+=Math.random()*2-1;m.timer=2+Math.random()*4;}
 const speed=m.panic>0?2.4:m.hostile?1.5:.5,nx=m.group.position.x+Math.sin(m.angle)*dt*speed+m.knock.x*dt,nz=m.group.position.z+Math.cos(m.angle)*dt*speed+m.knock.z*dt,gy=world.ground(nx,nz);
 m.knock.multiplyScalar(Math.exp(-8*dt));if(Math.abs(gy-m.group.position.y)<=1.1&&gy>SEA){m.group.position.set(nx,gy,nz);}else m.angle+=2;
 m.group.rotation.y=m.angle;m.legs.forEach((leg,i)=>leg.rotation.x=Math.sin(performance.now()*.006*speed+i*Math.PI)*.3);
 m.group.traverse(o=>{if(o instanceof T.Mesh)(o.material as T.MeshLambertMaterial).emissive.set(m.flash>0?'#9b2920':'#000000');});
 if(m.hostile&&d<1.4&&m.hit===0){hurt(2);m.hit=1.2;}
 }}
function attack(){camera.getWorldDirection(direction);const ray=new T.Raycaster(camera.position,direction,0,3.3);const hits=ray.intersectObjects(mobs.filter(m=>m.group.visible).map(m=>m.group),true);if(!hits.length)return false;
 if(attackCooldown>.52)return true;const mob=mobs.find(m=>m.group.children.includes(hits[0].object))!;
 if(target&&solid(target.b)&&target.distance<hits[0].distance)return false;
 const sword=bar[selected]==='sword'&&(inventory.sword>0||mode==='creative'),axe=bar[selected]==='axe'&&(inventory.axe>0||mode==='creative');
 const hit=combatHit(sword?6:axe?7:2,1-attackCooldown/.625,{vy,grounded,water:world.get(pos.x,pos.y+1,pos.z)===B.Water,flying:fly,sprinting:keys.has('ShiftLeft')&&keys.has('KeyW')&&canSprint(hunger,mode==='creative')});
 lastCombat={damage:hit.damage,critical:hit.critical};mob.hp-=hit.damage;mob.knock.copy(direction).setY(0).multiplyScalar(hit.knockback*8);mob.flash=.25;mob.panic=3;mob.angle=Math.atan2(mob.group.position.x-pos.x,mob.group.position.z-pos.z);mob.timer=2;
 particles.burst(mob.group.position.x,mob.group.position.y+1,mob.group.position.z,hit.critical?'#fff1a6':'#e3b294',hit.critical?26:8,hit.critical);
 if(hit.critical){toast('Critical hit!');sound('critical');}else sound('hurt');exhaustion+=.1;wear(bar[selected],sword?1:2);attackCooldown=.625;attackSwing=.3;keys.delete('ShiftLeft');resetMining();if(mob.hp<=0)removeMob(mob);return true;}
renderer.domElement.addEventListener('click',()=>{if(started&&!panel&&!document.pointerLockElement)lock();});
addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('mousedown',e=>{if(!started||panel||!document.pointerLockElement)return;if(e.button===0){if(!attack())holding=true;}if(e.button===2){rightHeld=true;place();}});
addEventListener('mouseup',e=>{if(e.button===0){holding=false;resetMining();}if(e.button===2){rightHeld=false;eatTime=0;}});
addEventListener('mousemove',e=>{if(!document.pointerLockElement||panel)return;yaw-=e.movementX*.0023;pitch=Math.max(-1.54,Math.min(1.54,pitch-e.movementY*.0023));});
addEventListener('keydown',e=>{if(['Space','Tab','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();if(e.repeat)return;if(e.code==='Escape'){if(panel==='inventory')lock();else if(!panel)pause();return;}if(e.code==='KeyE'&&started){if(panel==='inventory')lock();else if(!panel)openInventory();return;}if(/^Digit[1-9]$/.test(e.code)){selected=Number(e.code.slice(5))-1;resetMining();eatTime=0;hud();if(panel==='inventory')openInventory();}if(panel)return;keys.add(e.code);if(e.code==='KeyF'&&mode==='creative'){fly=!fly;vy=0;toast(fly?'Flight enabled · Space up / Q down':'Flight disabled');}});
addEventListener('keyup',e=>keys.delete(e.code));addEventListener('wheel',e=>{if(started&&!panel){selected=(selected+(e.deltaY>0?1:8))%9;resetMining();eatTime=0;hud();}},{passive:true});
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&started&&!panel)pause();});
addEventListener('blur',()=>{keys.clear();holding=false;if(started&&!panel)pause();});
addEventListener('beforeunload',()=>save());document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
let last=performance.now(),streamClock=0,stepClock=0,frame=0;
function tick(now:number){requestAnimationFrame(tick);const dt=Math.min(.05,(now-last)/1000);last=now;frame++;
 if(started&&!panel){
  const oldTime=time;time=(time+dt/720)%1;if(time<oldTime)dayCount++;damageCooldown=Math.max(0,damageCooldown-dt);attackSwing=Math.max(0,attackSwing-dt);attackCooldown=Math.max(0,attackCooldown-dt);const water=world.get(pos.x,pos.y+1,pos.z)===B.Water;
  let forward=Number(keys.has('KeyW'))-Number(keys.has('KeyS')),side=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));const length=Math.hypot(forward,side)||1;forward/=length;side/=length;
  const sneak=keys.has('KeyC'),sprint=keys.has('ShiftLeft')&&forward>0&&!sneak&&eatTime===0&&canSprint(hunger,mode==='creative'),speed=fly?10:water?2.4:sneak?1.3:eatTime>0?1.5:sprint?6:4.2;
  const dx=(side*Math.cos(yaw)-forward*Math.sin(yaw))*speed*dt,dz=(-forward*Math.cos(yaw)-side*Math.sin(yaw))*speed*dt;
  if(fly){pos.x+=dx;pos.z+=dz;pos.y+=(Number(keys.has('Space'))-Number(keys.has('KeyQ')))*speed*dt;}
  else {
   const safeEdge=()=>{const test=pos.clone();test.y-=.5;return collide(test);};
   pos.x+=dx;if(collide(pos)||sneak&&grounded&&!safeEdge())pos.x-=dx;pos.z+=dz;if(collide(pos)||sneak&&grounded&&!safeEdge())pos.z-=dz;
   if(keys.has('Space')&&(grounded||water)){vy=water?3.5:8;exhaustion+=sprint?.2:.05;fallStart=pos.y;grounded=false;}vy-=dt*(water?5:24);vy=Math.max(water?-3:-35,vy);const fall=vy*dt;pos.y+=fall;
   if(collide(pos)){pos.y-=fall;if(vy<0){const damage=fallDamage(fallStart-pos.y,water||world.get(pos.x,pos.y,pos.z)===B.Water);if(damage>0)hurt(damage);fallStart=pos.y;grounded=true;}vy=0;}else {grounded=false;if(vy<=0){const foot=pos.clone();foot.y-=.035;if(collide(foot)){const damage=fallDamage(fallStart-pos.y,water||world.get(pos.x,pos.y,pos.z)===B.Water);if(damage>0)hurt(damage);grounded=true;vy=0;fallStart=pos.y;}}}
   if(vy>=0||water)fallStart=pos.y;
  }
  if((dx||dz)&&grounded){stepClock+=dt;if(stepClock>.42){sound('step',world.get(pos.x,pos.y-.2,pos.z));if(sprint)particles.burst(pos.x,pos.y+.05,pos.z,colors[world.get(pos.x,pos.y-.2,pos.z)],3);stepClock=0;}}
  const eye=sneak?1.4:1.62;camera.position.copy(pos).add(new T.Vector3(0,eye,0));const desiredFov=sprint?82:75;camera.fov+=(desiredFov-camera.fov)*Math.min(1,dt*8);camera.updateProjectionMatrix();camera.rotation.set(pitch,yaw,0);camera.getWorldDirection(direction);target=world.ray(camera.position,direction);
  outline.visible=!!target;if(target){outline.position.set(target.x+.5,target.y+.5,target.z+.5);$('target').textContent=names[target.b];}else $('target').textContent='';mine(dt);
  updateMobs(dt,time>.73||time<.17);updateDrops(dt);particles.update(dt);simulationClock+=dt;
  const underwater=world.get(pos.x,pos.y+eye,pos.z)===B.Water;
  $('vignette').classList.toggle('underwater',underwater);breath=underwater?Math.max(0,breath-dt/1.5):Math.min(10,breath+dt*6);
  $('breath').textContent=underwater?'○'.repeat(Math.ceil(breath)):'';breathClock+=dt;if(underwater&&breath===0&&breathClock>1){hurt(2);breathClock=0;}
  if(eatTime>0){if(!rightHeld||bar[selected]!==eating)eatTime=0;else{eatTime-=dt;if(eatTime<=0){if(mode!=='creative')inventory[eating]--;hunger=Math.min(20,hunger+(eating==='bread'?5:4));saturation=Math.min(hunger,saturation+(eating==='bread'?6:2.4));sound('craft');hud();eatTime=0;}}}
  if(mode==='survival'){if(solid(world.get(pos.x,pos.y+eye,pos.z)))hurt(1);if(sprint)exhaustion+=Math.hypot(dx,dz)*.1;else if(water)exhaustion+=Math.hypot(dx,dz)*.01;const food=spendExhaustion(hunger,saturation,exhaustion);hunger=food.hunger;saturation=food.saturation;exhaustion=food.exhaustion;
   survivalClock+=dt;if(survivalClock>4){survivalClock=0;if(hunger>=18&&health<20){health=Math.min(20,health+1);exhaustion+=6;}if(hunger===0&&health>1)hurt(1);hud();}
   if(world.get(pos.x+.32,pos.y,pos.z)===B.Cactus||world.get(pos.x-.32,pos.y,pos.z)===B.Cactus||world.get(pos.x,pos.y,pos.z+.32)===B.Cactus||world.get(pos.x,pos.y,pos.z-.32)===B.Cactus)hurt(1);
  }
  $('attack-meter').style.opacity=attackCooldown>0?'1':'0';($('attack-meter').firstElementChild as HTMLElement).style.width=`${Math.max(0,1-attackCooldown/.625)*100}%`;
  if(simulationClock>.12){world.simulate(simulationClock,pos);
   for(const [key,age]of leafDecay){const next=age-simulationClock;if(next>0){leafDecay.set(key,next);continue;}leafDecay.delete(key);const [x,y,z]=key.split(',').map(Number);if(world.get(x,y,z)!==B.Leaves)continue;let supported=false;for(let dx=-3;dx<=3&&!supported;dx++)for(let dy=-3;dy<=3&&!supported;dy++)for(let dz=-3;dz<=3;dz++)if(logs.has(world.get(x+dx,y+dy,z+dz)))supported=true;if(!supported){world.set(x,y,z,B.Air);if(Math.random()<.2)drop(String(B.Sapling),1,x,y,z);}}
   simulationClock=0;
  }
  saveClock+=dt;if(saveClock>15){saveClock=0;save();}toastClock-=dt;if(toastClock<=0)$('toast').textContent='';
  if(frame%15===0)$('location').innerHTML=`<b>BLOCKHOLLOW</b><span>${world.biome(pos.x,pos.z)} <i> / </i> Day ${dayCount+1} ${time<.73&&time>.17?'☀':'☾'}</span><small>${Math.floor(pos.x)} / ${Math.floor(pos.y)} / ${Math.floor(pos.z)}</small>`;
 } else if(!started){const a=now*.000018;camera.position.set(32+Math.sin(a)*25,36,32+Math.cos(a)*25);camera.lookAt(16,22,16);outline.visible=false;}
 if(started&&(!panel||panel==='station'))for(const [key,st] of Object.entries(stations))if(st.remaining>0){st.remaining=Math.max(0,st.remaining-dt);const current=panel==='station'&&activeStation&&key===`${activeStation.x},${activeStation.y},${activeStation.z}`;
  if(st.remaining===0){st.items[st.output]=(st.items[st.output]||0)+st.count;st.count=0;if(current&&activeStation)openStation(activeStation.x,activeStation.y,activeStation.z,activeStation.b);}
  else if(current&&$('furnace-status'))$('furnace-status').textContent=`Smelting: ${Math.ceil(st.remaining)}s remaining`;
 }
 streamClock+=dt;if(streamClock>.035){world.stream(started?pos.x:24,started?pos.z:24,QUALITY[quality].radius);streamClock=0;}
 const day=Math.max(.12,Math.min(1,Math.sin((time-.02)*Math.PI*2)*1.5+.18));const bio=BIOMES[world.biome(camera.position.x,camera.position.z)],raining=started&&Math.sin((dayCount+time)*9+world.seed%100)> .45&&bio.weather!=='dry';const sky=new T.Color(raining?'#8a9ca6':'#91c5dd').multiplyScalar(day);(scene.background as T.Color).copy(sky);(scene.fog as T.Fog).color.copy(sky);ambient.intensity=.17+day*1.4;sunLight.intensity=day*(raining?.5:2.3);scene.environmentIntensity=.08+day*.22;(scene.fog as T.Fog).near=QUALITY[quality].radius*10;(scene.fog as T.Fog).far=QUALITY[quality].radius*16+10;
 weather.update(panel?0:dt,camera.position,world,bio.weather,raining&&quality!=='fast');
 const a=(time-.25)*Math.PI*2;sun.position.set(camera.position.x+Math.sin(a)*65,Math.cos(a)*65,camera.position.z-45);moon.position.set(camera.position.x-Math.sin(a)*65,-Math.cos(a)*65,camera.position.z-45);sun.lookAt(camera.position);moon.lookAt(camera.position);sunLight.position.copy(camera.position).add(new T.Vector3(Math.sin(a)*45,Math.max(12,Math.cos(a)*65),-30));sunLight.target.position.copy(camera.position);
 glowClock+=dt;if(glowClock>.5){glowClock=0;const nearby=Object.entries(world.edits).filter(([,b])=>b===B.Torch).map(([key])=>new T.Vector3(...key.split(',').map(Number) as [number,number,number])).filter(p=>p.distanceTo(camera.position)<14).sort((a,b)=>a.distanceToSquared(camera.position)-b.distanceToSquared(camera.position));glowLights.forEach((light,i)=>{light.intensity=nearby[i]?12:0;if(nearby[i])light.position.copy(nearby[i]).addScalar(.5);});}cloudGroup.position.x=Math.floor(camera.position.x/100)*100+Math.sin(now*.00001)*8;cloudGroup.position.z=Math.floor(camera.position.z/100)*100;
 handGroup.visible=started;handGroup.rotation.x=.15+(holding?Math.sin(now*.023)*.2:attackSwing>0?Math.sin(attackSwing/.3*Math.PI)*.7:eatTime>0?Math.sin(now*.025)*.25:0);handGroup.position.y=-.4+(started&&!panel&&(keys.has('KeyW')||keys.has('KeyS'))?Math.sin(now*.009)*.018:0);
 renderer.render(scene,camera);
}
// Read-only diagnostics for smoke tests and browser troubleshooting.
Object.assign(window,{__blockhollow:{get state(){return {started,panel,mode,position:pos.toArray(),health,hunger,inventory:{...inventory},chunks:world.chunks.size,edits:Object.keys(world.edits).length,mobs:mobs.length,seed:world.seedText,generation:world.generation,biome:world.biome(pos.x,pos.z),look:[yaw,pitch],target:target?{x:target.x,y:target.y,z:target.z,b:target.b}:null,miningStage:cracks.stage,cracksVisible:cracks.mesh.visible,vy,grounded,lastCombat,breath,durability:{...durability},drops:drops.map(d=>({id:d.id,n:d.n})),quality,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,stations:JSON.parse(JSON.stringify(stations)),creatures:mobs.map(m=>({position:m.group.position.toArray(),hp:m.hp,kind:m.kind}))};}}});
menu();requestAnimationFrame(tick);
