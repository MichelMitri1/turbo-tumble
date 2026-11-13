/** Original articulated creature meshes for dimension progression and generated structures. */
import type { PartSpec } from './models';
const box=(name:string,size:PartSpec['size'],at:PartSpec['at'],pal:number[],pivot?:PartSpec['pivot']):PartSpec=>({name,size,at,pal,pivot});
const face:PartSpec['paint']=(f,w,h,set)=>{if(f==='front'){for(const x of [1,w-3]){set(x,Math.floor(h*.4),0xd5c1b4);set(x+1,Math.floor(h*.4),0x21171e);}for(let x=2;x<w-2;x++)set(x,h-2,0x302329);}};
const humanoid=(skin:number[],robe:number[],tall=0):PartSpec[]=>[
 {...box('head',[8,8,8],[-4,24+tall,-4],skin,[0,28+tall,0]),paint:face},box('body',[8,12,4],[-4,12+tall,-2],robe),
 box('armL',[4,12+tall,4],[-8,12,-2],robe,[-6,24+tall,0]),box('armR',[4,12+tall,4],[4,12,-2],robe,[6,24+tall,0]),
 box('leg0',[4,12+tall,4],[-4,0,-2],robe,[-2,12+tall,0]),box('leg1',[4,12+tall,4],[0,0,-2],robe,[2,12+tall,0])];
const skin=[0xb18b70,0xa87e66,0xc09a7a],gray=[0x777a70,0x686e64,0x85877e],dark=[0x222024,0x18171c,0x302b33];
export const MORE_MODELS:Record<string,PartSpec[]>={
 villager:[...humanoid(skin,[0x73523b,0x654631]),box('head/nose',[2,4,3],[-1,25,4],skin,[0,28,0])],
 witch:[...humanoid([0xa78f79,0x96816b],[0x56325f,0x38263f]),box('hat',[14,2,14],[-7,32,-7],dark),box('hatTip',[6,10,6],[-3,34,-3],dark)],
 pillager:humanoid(gray,[0x644435,0x514036]),vindicator:humanoid(gray,[0x45484d,0x373b40]),evoker:humanoid(gray,[0x282932,0x37383e]),
 piglin:[...humanoid([0xcda58c,0xb98d76],[0x644733,0x775138]),box('head/snout',[6,3,2],[-3,25,4],[0xc4917e],[0,28,0]),box('head/earL',[3,5,1],[-7,29,0],skin,[0,28,0]),box('head/earR',[3,5,1],[4,29,0],skin,[0,28,0])],
 zombified_piglin:humanoid([0x809b65,0x9a8971,0xb68b7c],[0x70533c,0x594832]),
 wither_skeleton:humanoid([0x333236,0x414044],[0x29282d,0x35343a],6),
 enderman:[{...box('head',[8,8,8],[-4,40,-4],dark),paint:(f,_w,_h,set)=>{if(f==='front')for(const x of [0,1,2,5,6,7]){set(x,4,0xbe71e6);set(x,5,0x8039aa);}}},box('body',[8,12,4],[-4,28,-2],dark),box('armL',[2,30,2],[-7,10,-1],dark,[-6,40,0]),box('armR',[2,30,2],[5,10,-1],dark,[6,40,0]),box('leg0',[2,28,2],[-3,0,-1],dark,[-2,28,0]),box('leg1',[2,28,2],[1,0,-1],dark,[2,28,0])],
 blaze:[{...box('head',[8,8,8],[-4,12,-4],[0xd9a927,0xf2c63c,0xc38b18]),paint:face},...Array.from({length:12},(_,i)=>{const a=i*Math.PI/2;return box(`rod${i}`,[2,8,2],[Math.round(Math.sin(a)*(5+i%3)),Math.floor(i/4)*8,Math.round(Math.cos(a)*(5+i%3))],[0xe0ac23,0xf1ce4b]);})],
 silverfish:[box('body',[6,4,12],[-3,0,-6],[0x73756b,0x92948a]),...[-1,1].map((s,i)=>box(`leg${i}`,[4,1,10],[s<0?-7:3,1,-5],[0x575d51]))],
 cave_spider:[],magma_cube:[box('body',[16,16,16],[-8,0,-8],[0x48281d,0x633621,0xbd6a25]),{...box('head',[16,8,1],[-8,4,8],[0x613521]),paint:(f,w,_h,set)=>{if(f==='front')for(let x=2;x<w-2;x++)if(x<6||x>9)set(x,3,0xffb72d);}}],
 guardian:[box('body',[12,12,12],[-6,1,-6],[0x668d86,0x557a73]),{...box('head',[6,6,2],[-3,4,6],[0xbdc3a6]),paint:(f,_w,_h,set)=>{if(f==='front'){for(let y=1;y<5;y++)set(3,y,0xa32d25);}}},box('tail',[4,4,12],[-2,5,-18],[0x789d90])],
 shulker:[box('body',[16,8,16],[-8,0,-8],[0x85618b,0x73517b]),box('head',[14,7,14],[-7,8,-7],[0x9b78a1,0x8b6994])],
 ender_dragon:[box('body',[24,24,56],[-12,20,-28],dark),box('neck',[14,14,24],[-7,27,28],dark),{...box('head',[20,16,24],[-10,26,48],dark,[0,34,50]),paint:(f,w,h,set)=>{if(f==='front')for(let y=3;y<6;y++)for(let x=1;x<w-1;x++)if(x<6||x>w-7)set(x,y,0xbf72e8);if(f==='left'||f==='right')for(let x=2;x<w-2;x+=3)set(x,h-2,0xb0a5b8);}},box('jaw',[18,5,24],[-9,21,48],dark),
 box('wingL',[72,1,44],[-84,37,-24],[0x3c3546,0x4e4358],[-12,37,0]),box('wingR',[72,1,44],[12,37,-24],[0x3c3546,0x4e4358],[12,37,0]),
 ...Array.from({length:4},(_,i)=>box(`leg${i}`,[8,20,8],[i%2?-20:12,0,i<2?14:-22],dark)),...Array.from({length:4},(_,i)=>box(`tail${i}`,[12-i*2,12-i*2,24],[-6+i,25,-48-i*20],dark))],
};
export const MORE_SIZES:Record<string,[number,number]>={villager:[.6,1.95],witch:[.6,1.95],pillager:[.6,1.95],vindicator:[.6,1.95],evoker:[.6,1.95],piglin:[.6,1.95],zombified_piglin:[.6,1.95],wither_skeleton:[.7,2.4],enderman:[.6,2.9],blaze:[.6,1.8],silverfish:[.4,.3],cave_spider:[.7,.5],magma_cube:[1,1],guardian:[.85,.85],shulker:[1,1],ender_dragon:[6,4]};
