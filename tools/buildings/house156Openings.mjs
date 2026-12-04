import { elevationUV } from './house156Elevations.mjs';

const outward = [0, -1, 0];
const painted = ([x, y]) => elevationUV('front', x, y);
const doorPoint = ([x, y], depth) =>
  [(x - 262) * 1.25 / 64, .024 - depth, (447 - y) * 2.25 / 140];
const rectangle = (x0, y0, x1, y1) => [[x0,y0], [x1,y0], [x1,y1], [x0,y1]];

// Fold a narrow strip of the iron surface over each bevel and return.
function block(mesh, outline, depth, bevel, project) {
  const centre = outline.reduce(([a,b], [x,y]) =>
    [a+x/outline.length, b+y/outline.length], [0,0]);
  const inner = outline.map(([x,y]) => {
    const dx = centre[0]-x, dy = centre[1]-y;
    return [x+Math.sign(dx)*Math.min(bevel,Math.abs(dx)), y+Math.sign(dy)*Math.min(bevel,Math.abs(dy))];
  });
  const face = (ring, z) => ring.map(p => project(p, z));
  const back = face(outline, -.016), shoulder = face(outline, depth-.020), front = face(inner, depth);
  mesh.face(front, outward, inner.map(painted));
  for (let i=0; i<outline.length; i++) {
    const j = (i+1)%outline.length;
    const normal = [(outline[i][0]+outline[j][0])/2-centre[0],0,
      centre[1]-(outline[i][1]+outline[j][1])/2];
    const edge = [inner[i],inner[j],outline[j],outline[i]].map(painted);
    mesh.face([front[i],front[j],shoulder[j],shoulder[i]], [normal[0],-1,normal[2]],edge);
    mesh.face([shoulder[i],shoulder[j],back[j],back[i]], normal, edge);
  }
}

function doorIron(mesh) {
  for (const [top,bottom] of [[317.4,324.0],[424.1,431.8]]) {
    const strap=[[268.5,top],[314.9,top],[316.8,top+2.7],[316.8,bottom-1.6],
      [315.3,bottom],[268.4,bottom]];
    block(mesh,strap,.041,.5,doorPoint);
    for(const x of [271.8,280.6,294.5,308.1]) {
      const y=top+2.9;
      const circle=Array.from({length:8},(_,k)=>[x+1.05*Math.cos(k*Math.PI/4),y+1.04*Math.sin(k*Math.PI/4)]);
      block(mesh,circle,.057,.27,doorPoint);
    }
  }
  // The moving iron ring clears the door. Restore the grain under its drawn
  // outline from the same planks, then wrap the photograph around the torus.
  const patch=rectangle(308,361.0,324.6,385.4);
  mesh.face(patch.map(p=>doorPoint(p,.001)),outward,patch.map(([x,y])=>painted([x,y-28])));
  const cx=316.2, cy=375.3, rx=6.18, ry=6.25, rad=1.12;
  const point=(a,b)=>{
    const p=[cx+(rx+rad*Math.cos(b))*Math.cos(a),cy+(ry+rad*Math.cos(b))*Math.sin(a)];
    return {p:doorPoint(p,.061+.019*Math.sin(b)+.026*(1+Math.sin(a))),uv:painted(p)};
  };
  for(let i=0;i<24;i++)for(let j=0;j<8;j++){
    const a=i*Math.PI/12, b=j*Math.PI/4, am=a+Math.PI/24, bm=b+Math.PI/8;
    const q=[point(a,b),point(a+Math.PI/12,b),point(a+Math.PI/12,b+Math.PI/4),point(a,b+Math.PI/4)];
    mesh.face(q.map(v=>v.p),[Math.cos(am)*Math.cos(bm),-Math.sin(bm),-Math.sin(am)*Math.cos(bm)],q.map(v=>v.uv));
  }
  block(mesh,[[312.6,369.7],[313.8,365.3],[316.8,362.5],[319.2,365.8],
    [319.3,368.9],[316.7,371.8]],.105,.64,doorPoint);
}

export function buildEntryDetails(mesh) {
  doorIron(mesh);
}
