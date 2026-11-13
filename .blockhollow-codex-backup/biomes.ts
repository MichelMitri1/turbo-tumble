import { Noise } from './noise';
export type BiomeName='Meadow'|'Forest'|'Birch forest'|'Taiga'|'Snowfields'|'Desert'|'Savanna'|'Swamp'|'Badlands'|'Mountains'|'Ocean'|'River'|'Beach';
export type Biome={trees:number;tree:'oak'|'birch'|'spruce'|'acacia';grass:[number,number,number];water:[number,number,number];weather:'rain'|'snow'|'dry'};
const common:Biome={trees:.006,tree:'oak',grass:[1,1,1],water:[1,1,1],weather:'rain'};
export const BIOMES:Record<BiomeName,Biome>={
 Meadow:{...common},Forest:{...common,trees:.028,grass:[.85,1,.78]},'Birch forest':{...common,trees:.022,tree:'birch',grass:[.96,1,.8]},
 Taiga:{...common,trees:.022,tree:'spruce',grass:[.68,.9,.83]},Snowfields:{...common,trees:.008,tree:'spruce',weather:'snow',water:[.7,.9,1.2]},
 Desert:{...common,trees:0,weather:'dry'},Savanna:{...common,trees:.008,tree:'acacia',grass:[1.3,1,.6],weather:'dry'},
 Swamp:{...common,trees:.012,grass:[.65,.8,.5],water:[.55,.73,.48]},Badlands:{...common,trees:0,weather:'dry'},
 Mountains:{...common,trees:.002,tree:'spruce',weather:'snow'},Ocean:{...common,trees:0},River:{...common,trees:0},Beach:{...common,trees:0},
};
export function terrain(noise:Noise,x:number,z:number){
 const temp=noise.n2(x*.003+80,z*.003-40),wet=noise.n2(x*.004-120,z*.004+50),continental=noise.fbm2(x*.008,z*.008,4);
 const ridge=Math.max(0,noise.n2(x*.007+320,z*.007+80)-.18);
 const river=Math.abs(noise.n2(x*.005+700,z*.005-100));
 let height=23+continental*23+noise.n2(x*.035,z*.035)*2+ridge*34;
 if(river<.035&&height>18&&ridge<.2)height+=(18-height)*(1-river/.035);
 height=Math.max(6,Math.min(49,Math.floor(height)));
 let biome:BiomeName=height<18?'Ocean':height<=20?'River':height===21?'Beach':height>36?'Mountains':temp<-.23?'Snowfields':temp<-.1?'Taiga':temp>.24?(wet<-.13?'Badlands':wet<.14?'Desert':'Savanna'):wet>.25&&height<26?'Swamp':wet>.1?'Forest':wet<-.18?'Birch forest':'Meadow';
 if(biome==='Swamp')height=Math.min(height,22);
 return {height,biome,temp,wet};
}
