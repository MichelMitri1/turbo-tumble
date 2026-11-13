export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 90000);
  await sleep(2500);
  const r = await ev(() => {
    const g = window.__cz;
    const v = g.player.v;
    const s = v.spec;
    const f = v.frame;
    const loc = (i) => { const dx = v.pos[i*3]-f.ox, dy = v.pos[i*3+1]-f.oy, dz = v.pos[i*3+2]-f.oz; return [dx*f.rx+dy*f.ry+dz*f.rz, dx*f.ux+dy*f.uy+dz*f.uz, -(dx*f.fx+dy*f.fy+dz*f.fz)].map(x=>+x.toFixed(3)); };
    const out = { spec: { fa: s.frontAxle, ra: s.rearAxle, track: s.track, R: s.wheelR }, frame: [f.fx, f.fy, f.fz, f.uy].map(x=>+x.toFixed(3)) };
    out.hubs = v.wheels.map(w => ({ rest: [v.rest[w.hub*3], v.rest[w.hub*3+1], v.rest[w.hub*3+2]].map(x=>+x.toFixed(3)), now: loc(w.hub), load: Math.round(w.load), spring: (() => { const a=v.ba[w.spring], b=v.bb[w.spring]; const L=Math.hypot(v.pos[a*3]-v.pos[b*3],v.pos[a*3+1]-v.pos[b*3+1],v.pos[a*3+2]-v.pos[b*3+2]); return [+L.toFixed(3), +v.bL0[w.spring].toFixed(3), +v.bMin[w.spring].toFixed(3), +v.bMax[w.spring].toFixed(3)]; })() }));
    let ymin = 1e9; for (let i=0;i<v.n;i++) if(!v.hubFlag[i]) ymin = Math.min(ymin, v.pos[i*3+1]);
    out.groundY = g.map.hf.height(f.ox, f.oz); out.minNodeY = ymin;
    out.nodes = v.st.nodes.filter(n=>!n.hub).length;
    out.zrange = [Math.min(...v.st.nodes.map(n=>n.z)), Math.max(...v.st.nodes.map(n=>n.z))];
    out.restFloorY = Math.min(...v.st.nodes.filter(n=>!n.hub).map(n=>n.y));
    const b = new (g.player.view.root.children.find(c=>c.isSkinnedMesh).geometry.boundingBox?.constructor ?? Object)();
    const meshes = g.player.view.root.children.filter(c=>c.isSkinnedMesh);
    let bb = [1e9,1e9,1e9,-1e9,-1e9,-1e9];
    for (const m of meshes) { const p = m.geometry.attributes.position; for (let i=0;i<p.count;i+=7){ const x=p.getX(i),y=p.getY(i),z=p.getZ(i); bb=[Math.min(bb[0],x),Math.min(bb[1],y),Math.min(bb[2],z),Math.max(bb[3],x),Math.max(bb[4],y),Math.max(bb[5],z)]; } }
    out.bodyBox = bb.map(x=>+x.toFixed(2));
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
};
