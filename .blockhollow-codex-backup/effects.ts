import * as T from 'three';
import { rng } from './noise';
import { crackStage } from './mechanics';
import type { World } from './world';

/** One reusable overlay and ten cached textures, rather than rebuilding the chunk per mining tick. */
export class BreakOverlay {
 readonly mesh:T.Mesh<T.BoxGeometry,T.MeshBasicMaterial>;
 readonly textures:T.CanvasTexture[]=[];stage=-1;
 constructor(scene:T.Scene){
  const r=rng(829),segments:number[][]=[];for(let branch=0;branch<9;branch++){let x=16,y=16;const angle=branch*Math.PI*2/9;for(let i=0;i<7;i++){const nx=x+Math.cos(angle)*2.5+(r()-.5)*3,ny=y+Math.sin(angle)*2.5+(r()-.5)*3;segments.push([x,y,nx,ny,i+branch*.25]);x=nx;y=ny;}}
  for(let stage=0;stage<10;stage++){const c=document.createElement('canvas');c.width=c.height=32;const ctx=c.getContext('2d')!;ctx.lineWidth=stage>6?2:1;ctx.strokeStyle='#080807';for(const [x,y,nx,ny,order] of segments)if(order<(stage+1)*.95){ctx.beginPath();ctx.moveTo(Math.round(x),Math.round(y));ctx.lineTo(Math.round(nx),Math.round(ny));ctx.stroke();}const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;t.minFilter=T.NearestFilter;this.textures.push(t);}
  this.mesh=new T.Mesh(new T.BoxGeometry(1.004,1.004,1.004),new T.MeshBasicMaterial({map:this.textures[0],transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,toneMapped:false}));this.mesh.renderOrder=3;this.mesh.visible=false;scene.add(this.mesh);
 }
 show(x:number,y:number,z:number,progress:number){this.stage=crackStage(progress);this.mesh.material.map=this.textures[this.stage];this.mesh.position.set(x+.5,y+.5,z+.5);this.mesh.visible=true;}
 hide(){this.mesh.visible=false;this.stage=-1;}
}
type Particle={p:T.Vector3;v:T.Vector3;life:number;max:number;size:number;color:T.Color;};
export class Particles {
 readonly pool:Particle[]=Array.from({length:256},()=>({p:new T.Vector3(),v:new T.Vector3(),life:0,max:1,size:.05,color:new T.Color()}));
 readonly mesh:T.InstancedMesh;private cursor=0;private dummy=new T.Object3D();
 constructor(scene:T.Scene){this.mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial(),this.pool.length);this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);this.mesh.frustumCulled=false;scene.add(this.mesh);this.update(0);}
 burst(x:number,y:number,z:number,color:string,count=14,critical=false){for(let i=0;i<count;i++){const p=this.pool[this.cursor++%this.pool.length];p.p.set(x+(Math.random()-.5)*.6,y+(Math.random()-.5)*.6,z+(Math.random()-.5)*.6);p.v.set((Math.random()-.5)*3,Math.random()*3,(Math.random()-.5)*3);p.life=p.max=critical?.55:.7;p.size=critical?.065:.035+Math.random()*.05;p.color.set(color);}}
 update(dt:number){let active=0;for(let i=0;i<this.pool.length;i++){const p=this.pool[i];p.life=Math.max(0,p.life-dt);if(p.life>0){active++;p.v.y-=dt*8;p.p.addScaledVector(p.v,dt);this.dummy.position.copy(p.p);this.dummy.scale.setScalar(p.size*Math.min(1,p.life*5));this.mesh.setColorAt(i,p.color);}else this.dummy.scale.setScalar(0);this.dummy.updateMatrix();this.mesh.setMatrixAt(i,this.dummy.matrix);}this.mesh.visible=active>0;this.mesh.instanceMatrix.needsUpdate=true;if(this.mesh.instanceColor)this.mesh.instanceColor.needsUpdate=true;}
 clear(){for(const p of this.pool)p.life=0;this.update(0);}
}
export class Weather {
 readonly points:T.Points;private positions=new Float32Array(420*3);private seed=rng(85);private columns=new Map<string,boolean>();private clock=0;
 constructor(scene:T.Scene){const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(this.positions,3));this.points=new T.Points(g,new T.PointsMaterial({color:'#bcd5e6',size:.055,transparent:true,opacity:.65,depthWrite:false}));this.points.frustumCulled=false;scene.add(this.points);for(let i=0;i<this.positions.length;i++)this.positions[i]=(this.seed()-.5)*30;}
 update(dt:number,position:T.Vector3,world:World,kind:'rain'|'snow'|'dry',enabled:boolean){this.points.visible=enabled&&kind!=='dry';if(!this.points.visible)return;this.clock+=dt;if(this.clock>.4){this.clock=0;this.columns.clear();}const mat=this.points.material as T.PointsMaterial;mat.size=kind==='snow'?.09:.04;mat.color.set(kind==='snow'?'#f0f4f5':'#b1c5d9');
  this.points.position.set(position.x,position.y,position.z);for(let i=0;i<this.positions.length;i+=3){this.positions[i+1]-=dt*(kind==='snow'?1.7:15);if(this.positions[i+1]<-10)this.positions[i+1]=14;const x=Math.floor(position.x+this.positions[i]),z=Math.floor(position.z+this.positions[i+2]),key=`${x},${z}`;let sky=this.columns.get(key);if(sky===undefined){sky=world.skyVisible(x,position.y+this.positions[i+1],z);this.columns.set(key,sky);}if(!sky)this.positions[i+1]=-11;}
  this.points.geometry.getAttribute('position').needsUpdate=true;
 }
}
