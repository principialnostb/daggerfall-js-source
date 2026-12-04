import {skinBatch} from '/src/formats/morrowind/mwSkin.js';
import {affineApply,AFFINE_IDENTITY} from '/src/formats/morrowind/mwAffine.js';
export async function renderer(canvas,rig){
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:true});
 if(!gl)throw Error('Браузеру нужен WebGL 2');
 function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
 const program=gl.createProgram();
 gl.attachShader(program,shader(gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec3 pos;layout(location=1) in vec2 uv; uniform mat4 camera;out vec2 texUV;out vec3 site;
 void main(){site=pos;texUV=uv;gl_Position=camera*vec4(pos,1.);}`));
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;in vec2 texUV;in vec3 site;uniform sampler2D picture;uniform vec3 tint;out vec4 color;
 void main(){vec4 c=texture(picture,texUV);if(c.a<0.3)discard;vec3 n=normalize(cross(dFdx(site),dFdy(site)));float light=.68+.32*max(0.,dot(n,normalize(vec3(-.4,.55,.8))));color=vec4(c.rgb*tint*light,1.);}`));
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 gl.enable(gl.DEPTH_TEST);gl.clearColor(.13,.15,.17,1);
 const camera=gl.getUniformLocation(program,'camera'),tint=gl.getUniformLocation(program,'tint');
 function texture(img){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  if(img)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
  gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);return t;}
 const white=texture(null),textures=new Map(await Promise.all(Object.entries(rig.textures).map(async([name,url])=>{const img=new Image();img.src=url;await img.decode();return [name,texture(img)];})));
 const rows=rig.pieces.map(p=>{
  const src=p.batch?.positions??p.source,positions=new Float32Array(src.length);
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);
  const vbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferData(gl.ARRAY_BUFFER,positions.byteLength,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
  const uv=gl.createBuffer(),indices=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,uv);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(p.uvs??src.length/3*2),gl.STATIC_DRAW);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(p.indices),gl.STATIC_DRAW);
  return {p,positions,vbo,vao,uv,indices,tex:textures.get(p.texture)??white};
 });
 function pose(skeleton,local,mats,weapon){
  for(const {p,positions,vbo} of rows){
   if(p.kind==='skinned')skinBatch(p.batch,skeleton,local,mats,positions,null);
   else{
    let a=p.slot==='weapon'?weapon:(mats.get(p.attachRef)??AFFINE_IDENTITY);
    if(p.hang){const h=p.hang,s=h.size>0?h.size:1,axis=Array.from(h.rot,v=>v*s),hook=affineApply(a,...(h.hookLocal??[0,0,0])),anchor=affineApply({a:axis,t:[0,0,0]},...(h.anchor??[0,0,0]));a={a:axis,t:hook.map((v,i)=>v-anchor[i])};}
    const offset=p.boneOffset??[0,0,0],src=p.source;
    for(let i=0;i<src.length;i+=3){const x=(p.mirrored?-src[i]:src[i])+offset[0],y=src[i+1]+offset[1],z=src[i+2]+offset[2];for(let j=0;j<3;j++)positions[i+j]=a.t[j]+a.a[3*j]*x+a.a[3*j+1]*y+a.a[3*j+2]*z;}
   }
   gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,positions);
  }
 }
 function draw(matrix){gl.useProgram(program);gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(camera,false,matrix);
  for(const {p,tex,vao} of rows){gl.bindTexture(gl.TEXTURE_2D,tex);gl.bindVertexArray(vao);gl.uniform3fv(tint,p.material?.diffuse?.slice(0,3)??[1,1,1]);gl.drawElements(gl.TRIANGLES,p.indices.length,gl.UNSIGNED_INT,0);}
 }
 function dispose(){
  for(const row of rows){gl.deleteVertexArray(row.vao);for(const buffer of [row.vbo,row.uv,row.indices])gl.deleteBuffer(buffer);}
  for(const texture of [white,...textures.values()])gl.deleteTexture(texture);
  for(const shader of gl.getAttachedShaders(program)??[])gl.deleteShader(shader);
  gl.deleteProgram(program);
 }
 return {pose,draw,dispose};
}
