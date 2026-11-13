/** Chest regressions: node --import tsx tools/bh-chest-test.ts */
import assert from 'node:assert/strict';
import { World } from '../client/src/voxel/world';
import { B, mk, defs, boxesOf, texOf } from '../client/src/voxel/blocks';
import { chestPlacement, joinChest, chestHalves, chestPartner, chestPartnerOffset, CHEST_LEFT, CHEST_RIGHT } from '../client/src/voxel/chests';
import { newChest, doubleChest, insert } from '../client/src/voxel/inventory';
import { renderTiles, L } from '../client/src/voxel/textures';
import { meshSingle } from '../client/src/voxel/mesher';

const w = new World('chest-regression');w.ensure(0, 0, 1);
const y = 115;
for(let facing=0;facing<4;facing++){
 const x=4+facing*2,z=4;const [dx,dz]=chestPartnerOffset(facing|CHEST_LEFT);
 w.set(x,y,z,mk(B.chest,facing));
 const plan=chestPlacement(w,x+dx,y,z+dz,(facing+1)&3)!;
 assert.equal(plan.facing,facing,'neighbour placement adopts existing facing');
 joinChest(w,x+dx,y,z+dz,plan);
 assert.equal(w.get(x,y,z)&15,facing|CHEST_LEFT);
 assert.equal(w.get(x+dx,y,z+dz)&15,facing|CHEST_RIGHT);
 assert.deepEqual(chestHalves(w,x,y,z),chestHalves(w,x+dx,y,z+dz),'both halves have the same left-first order');
 assert.equal(chestPlacement(w,x+dx*2,y,z+dz*2,facing),null,'no triple chests');
 const restored=new World('chest-regression');restored.importEdits(w.exportEdits());restored.ensure(0,0,1);
 assert(chestPartner(restored,x,y,z),'pair survives save edits');
 w.set(x+dx,y,z+dz,0);
 assert.equal(w.get(x,y,z)&15,facing,'breaking one half restores a single chest');
 w.set(x,y,z,0);
}
// A pair crossing a chunk boundary must dirty both chunks and split correctly.
w.set(15,y,8,mk(B.chest,0));joinChest(w,16,y,8,chestPlacement(w,16,y,8,0)!);
assert.equal(chestHalves(w,16,y,8).length,2);
w.set(15,y,8,0);assert.equal(w.get(16,y,8)&15,0);

const left=newChest(),right=newChest(),view=doubleChest(left,right);
assert.equal(view.slots.length,54);
view.slots[0]={id:'diamond',n:3};view.slots[53]={id:'coal',n:12};
assert.deepEqual(left.slots[0],{id:'diamond',n:3});assert.deepEqual(right.slots[26],{id:'coal',n:12});
left.slots[1]={id:'iron_ingot',n:2};assert.equal(view.slots[1]?.id,'iron_ingot');
view.slots[0]=null;assert.equal(left.slots[0],null,'taking a slot writes through');
for(let i=0;i<27;i++)left.slots[i]={id:'cobblestone',n:64};
assert.equal(insert(view.slots,{id:'oak_log',n:64}),0);assert.equal(right.slots[0]?.id,'oak_log','quick move reaches second half');
const saved=JSON.parse(JSON.stringify([left,right]));assert.equal(saved[0].slots.length,27);assert.equal(saved[1].slots.length,27);
assert.equal(saved[1].slots[26].n,12,'ordinary per-block storage remains serializable');

const tiles=renderTiles();
for(const half of ['left','right'])for(const face of ['front','back','top']){
 const tile=tiles[L(`chest_${half}_${face}`)],seam=half==='left'?(face==='back'?0:15):(face==='back'?15:0);
 for(let yy=face==='top'?1:2;yy<(face==='top'?15:16);yy++)assert.equal(tile.a(seam,yy),255,'joined edge has no transparent gap');
}
assert.equal(defs[B.chest].fullFaces,undefined,'inset chest uses matching cropped UVs');
const single=meshSingle(mk(B.chest))!,half=meshSingle(mk(B.chest,CHEST_LEFT))!;
assert.equal(single.pos.length/3,24);assert.equal(half.pos.length/3,20,'hidden internal face is omitted');
assert.equal(boxesOf(defs[B.chest],CHEST_LEFT,0)[0][3],16,'joined geometry reaches cell boundary');
assert.equal(texOf(defs[B.chest],CHEST_LEFT,4),L('chest_left_front'));
assert.equal(texOf(defs[B.chest],CHEST_RIGHT|1,1),L('chest_right_front'));
console.log('Chest checks passed: four orientations, cross-chunk pairs, split/save, 54 live slots, transfers, continuous skins, and shared-face culling.');
