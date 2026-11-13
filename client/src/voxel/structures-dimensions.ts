/** Nether bridges, bastions, End cities and the central dragon arena. */
import { B,mk } from './blocks';
import { BI,type Gen } from './gen-common';
import { register } from './structures';
import { hash01 } from './noise';
const v=(key:string,m=0)=>mk(B[key],m);
export type Spike={x:number;z:number;top:number;radius:number;caged:boolean};
export function endSpikes(seed:number):Spike[]{return Array.from({length:10},(_,i)=>{const a=i*Math.PI*2/10;return {x:Math.round(Math.cos(a)*42),z:Math.round(Math.sin(a)*42),top:76+Math.floor(hash01(i,8,1,seed)*24),radius:2+i%3,caged:i===1||i===6};});}
register({id:'nether_fortress',dim:'nether',region:20,sep:7,chance:.85,radius:56,fit:()=>58,build:()=>[{b:[-44,-30,-44,44,19,44],build:c=>{
 const brick=v('nether_bricks');
 for(const q of [-24,0,24]){
  c.fill(-42,0,q-3,42,2,q+3,brick);c.fill(q-3,0,-42,q+3,2,42,brick);c.fill(-42,3,q-2,42,6,q+2,0);c.fill(q-2,3,-42,q+2,6,42,0);
  for(const side of [-3,3]){c.fill(-42,3,q+side,42,3,q+side,v('nether_brick_fence'));c.fill(q+side,3,-42,q+side,3,42,v('nether_brick_fence'));}
  for(let k=-40;k<=40;k+=16){c.fill(k-1,-28,q-2,k+1,0,q+2,brick);c.fill(q-2,-28,k-1,q+2,0,k+1,brick);}
 }
 c.shell(-10,2,-10,10,12,10,brick);c.fill(-8,3,-8,8,10,8,0);c.fill(-2,3,-10,2,6,10,0);c.fill(-10,3,-2,10,6,2,0);
 c.fill(-7,3,-7,-3,3,7,v('soul_sand'));for(let x=-7;x<=-3;x++)for(let z=-7;z<=7;z++)c.set(x,4,z,v('nether_wart',3));
 c.chest(5,3,-6,0,'nether_bridge');c.chest(5,3,6,2,'nether_bridge');
 for(const q of [-24,24]){c.fill(q-5,3,-5,q+5,3,5,brick);c.fill(q-4,4,-4,q+4,9,4,0);c.spawner(q,4,0,'blaze');c.fill(q-5,4,-5,q+5,4,-5,v('nether_brick_fence'));c.mob(q,4,3,'blaze');}
 c.mob(0,3,12,'wither_skeleton');c.mob(12,3,0,'wither_skeleton');
}}]});
register({id:'bastion_remnant',dim:'nether',region:24,sep:9,chance:.65,radius:32,fit:(g,x,z)=>g.column(x,z).biome!==BI.BASALT_DELTAS?48:null,build:()=>[{b:[-22,-18,-22,22,30,22],build:c=>{
 const stone=()=>v(c.rng()<.06?'gilded_blackstone':'blackstone');c.fill(-22,-12,-22,22,0,22,stone);c.shell(-22,1,-22,22,25,22,stone);c.fill(-18,1,-18,18,24,18,0);
 for(const y of [2,9,16,23]){c.fill(-21,y,-21,21,y,-15,v('polished_blackstone_bricks'));c.fill(-21,y,15,21,y,21,v('polished_blackstone_bricks'));c.fill(-21,y,-14,-15,y,14,v('polished_blackstone_bricks'));c.fill(15,y,-14,21,y,14,v('polished_blackstone_bricks'));c.chest(-18,y+1,-18,0,y===2?'bastion_treasure':'bastion_other');c.mob(18,y+1,18,'piglin');}
 c.fill(-7,0,-7,7,1,7,v('lava'));c.fill(-2,2,-2,2,3,2,v('gold_block'));c.chest(0,4,0,0,'bastion_treasure');
 for(let y=0;y<25;y++){const x=-14+(y%7);c.fill(x,y,-19,x+2,y,-17,v('blackstone_stairs',3));}
 for(let i=0;i<25;i++)c.fill(Math.floor(c.rng()*40)-20,20,Math.floor(c.rng()*40)-20,Math.floor(c.rng()*40)-20,27,Math.floor(c.rng()*40)-20,0);
}}]});
register({id:'nether_fossil',dim:'nether',region:10,sep:4,chance:.8,radius:10,fit:(g,x,z)=>g.column(x,z).biome===BI.SOUL_SAND_VALLEY?g.column(x,z).h+1:null,build:()=>[{b:[-6,0,-8,6,6,8],build:c=>{for(let z=-7;z<=7;z++)c.set(0,2,z,v('bone_block'));for(let z=-6;z<=6;z+=3)for(const side of [-1,1]){c.fill(side*3,0,z,side*3,3,z,v('bone_block'));c.fill(side,4,z,side*2,4,z,v('bone_block'));}}}]});
register({id:'end_city',dim:'end',region:20,sep:8,chance:.75,radius:42,fit:(g,x,z)=>Math.hypot(x,z)>1000&&g.column(x,z).biome===BI.END_HIGHLANDS?g.column(x,z).h:null,build:()=>[{b:[-16,-3,-16,38,42,24],build:c=>{
 const tower=(x:number,y:number,z:number,width:number,height:number)=>{c.fill(x-width,y,z-width,x+width,y+height,z+width,v('end_stone_bricks'));c.fill(x-width+1,y+1,z-width+1,x+width-1,y+height-1,z+width-1,0);for(const yy of [y+height,y+Math.floor(height/2)]){c.fill(x-width-1,yy,z-width-1,x+width+1,yy,z+width+1,v('purpur_block'));for(let a=-width+1;a<width;a++){c.set(x+a,yy-2,z-width,v('glass_pane'));c.set(x-width,yy-2,z+a,v('glass_pane'));}}for(const dx of [-width,width])for(const dz of [-width,width])c.fill(x+dx,y,z+dz,x+dx,y+height,z+dz,v('purpur_pillar'));c.chest(x,y+1,z,0,'end_city');c.mob(x,y+1,z+1,'shulker');};
 tower(0,0,0,5,12);tower(0,12,0,4,16);tower(-12,20,0,3,12);tower(14,24,8,3,13);c.fill(-12,20,-1,0,20,1,v('purpur_slab'));c.fill(0,24,7,14,24,9,v('purpur_slab'));
 c.fill(-1,1,5,1,3,5,0);for(let y=1;y<27;y++)c.set(2,y,2,v('ladder',1));for(const x of [-5,5])c.set(x,13,0,v('end_rod'));
 // Floating ship with a loot cabin and an elytra chest.
 c.fill(22,27,5,36,29,11,v('purpur_block'));c.fill(23,30,6,35,31,10,v('purpur_block'));c.fill(24,30,7,34,31,9,0);c.fill(29,32,8,29,40,8,v('purpur_pillar'));c.fill(25,38,8,33,38,8,v('end_rod'));c.chest(33,30,8,1,'end_ship');c.mob(24,30,8,'shulker');
}}]});
register({id:'end_spikes',dim:'end',region:1,sep:0,chance:1,radius:7,fixed:seed=>endSpikes(seed).map(s=>[s.x,s.z]),fit:()=>0,build:(g,x,_y,z)=>{
 const s=endSpikes(g.seed).find(s=>s.x===x&&s.z===z)!;return [{b:[-s.radius,0,-s.radius,s.radius,s.top+5,s.radius],build:c=>{
  for(let yy=38;yy<s.top;yy++)for(let dz=-s.radius;dz<=s.radius;dz++)for(let dx=-s.radius;dx<=s.radius;dx++)if(dx*dx+dz*dz<=s.radius*s.radius+1)c.set(dx,yy,dz,v('obsidian'));
  c.set(0,s.top,0,v('bedrock'));c.set(0,s.top+1,0,v('end_crystal_block'));
  if(s.caged){for(let yy=s.top+1;yy<=s.top+4;yy++)for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++)if(yy===s.top+4||Math.abs(dx)===2||Math.abs(dz)===2)c.set(dx,yy,dz,v('iron_bars'));}
 }}];}});
register({id:'exit_fountain',dim:'end',region:1,sep:0,chance:1,radius:6,fixed:()=>[[0,0]],fit:()=>60,build:()=>[{b:[-4,-1,-4,4,6,4],build:c=>{
 c.fill(-5,1,-5,5,16,5,0);
 for(let z=-4;z<=4;z++)for(let x=-4;x<=4;x++)if(x*x+z*z<=16){c.set(x,0,z,v('bedrock'));if(x*x+z*z>=9)c.set(x,1,z,v('bedrock'));else c.set(x,1,z,0);}
 c.fill(0,1,0,0,4,0,v('bedrock'));for(const [x,z]of [[1,0],[-1,0],[0,1],[0,-1]])c.set(x,3,z,v('torch'));
}}]});
export function islandLanding(g:Gen,x:number,z:number):[number,number,number]{let best:[number,number,number]=[x,60,z];for(let d=0;d<512;d+=16)for(let a=0;a<16;a++){const xx=x+Math.round(Math.cos(a*Math.PI/8)*d),zz=z+Math.round(Math.sin(a*Math.PI/8)*d),c=g.column(xx,zz);if(c.h>45){best=[xx+.5,c.h+1,zz+.5];return best;}}return best;}
