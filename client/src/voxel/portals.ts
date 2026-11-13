/** Bounded portal validation shared by interaction, travel and regression checks. */
import { B, mk } from './blocks';
import type { World } from './world';
export type PortalRect = { x:number; y:number; z:number; width:number; height:number; axis:number };
const empty = (id:number):boolean => id===0 || id===B.fire || id===B.nether_portal;
export function netherFrame(w:World,x:number,y:number,z:number,axis:number):PortalRect|null {
 const dx=axis?0:1,dz=axis?1:0;
 if(!empty(w.id(x,y,z)))return null;
 let down=0;while(down<21&&y>1&&empty(w.id(x,y-1,z))){y--;down++;}
 let left=0;while(left<21&&empty(w.id(x-dx,y,z-dz))){x-=dx;z-=dz;left++;}
 if(w.id(x-dx,y,z-dz)!==B.obsidian)return null;
 let width=0;while(width<22&&empty(w.id(x+width*dx,y,z+width*dz)))width++;
 if(width<2||width>21||w.id(x+width*dx,y,z+width*dz)!==B.obsidian)return null;
 for(let k=0;k<width;k++)if(w.id(x+k*dx,y-1,z+k*dz)!==B.obsidian)return null;
 let height=0;
 for(;height<=21;height++){
  if(w.id(x-dx,y+height,z-dz)!==B.obsidian||w.id(x+width*dx,y+height,z+width*dz)!==B.obsidian)break;
  let roof=true;for(let k=0;k<width;k++)if(w.id(x+k*dx,y+height,z+k*dz)!==B.obsidian)roof=false;
  if(roof){if(height<3)return null;return {x,y,z,width,height,axis};}
  for(let k=0;k<width;k++)if(!empty(w.id(x+k*dx,y+height,z+k*dz)))return null;
 }
 return null;
}
export function ignitePortal(w:World,x:number,y:number,z:number):boolean{
 if(w.dim==='end')return false;
 for(let axis=0;axis<2;axis++){const r=netherFrame(w,x,y,z,axis);if(!r)continue;for(let h=0;h<r.height;h++)for(let k=0;k<r.width;k++)w.set(r.x+(axis?0:k),r.y+h,r.z+(axis?k:0),mk(B.nether_portal,axis));return true;}return false;
}
/** Build the minimal ten-obsidian frame (corners optional). */
export function buildPortal(w:World,x:number,y:number,z:number,axis=0):void{
 for(let h=-1;h<=3;h++)for(let k=-1;k<=2;k++){const edge=k===-1||k===2||h===-1||h===3;w.set(x+(axis?0:k),y+h,z+(axis?k:0),edge?mk(B.obsidian):0);}
 ignitePortal(w,x,y,z);
}
export function activateEndPortal(w:World,x:number,y:number,z:number):boolean{
 for(let cz=z-2;cz<=z+2;cz++)for(let cx=x-2;cx<=x+2;cx++){
  let valid=true;
  for(let k=-1;k<=1;k++)for(const [dx,dz,face] of [[-2,k,3],[2,k,1],[k,-2,0],[k,2,2]]){const v=w.get(cx+dx,y,cz+dz);if(v>>4!==B.end_portal_frame||!(v&4)||(v&3)!==face)valid=false;}
  if(valid){for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)w.set(cx+dx,y,cz+dz,mk(B.end_portal));return true;}
 }return false;
}
