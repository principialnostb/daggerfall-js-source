export default async function installPose(){    const {parseNif}=await import('/src/formats/morrowind/mwNifFile.js');
    const {extractTracks,normalizeTextKeys,collectTextKeys,resetClip,sampleTrack}=await import('/src/formats/morrowind/mwAnim.js');
    const {mat33ToQuat}=await import('/src/combat/heldPose.js'); const {FIST}=await import('/src/characters/bodyMotion/handFingers.js'); const {nlerpQuat}=await import('/src/combat/leftArmLayer.js'); const {quatToMat33,accumRootRef,GRAPH_ROOT}=await import('/src/formats/morrowind/mwSkin.js');
    const {rotationPart,handFrame,rotFromTo,rotAxisAngle,rotFraction}=await import('/src/combat/climbRig.js');
    const {bodyOf,algebra,apply,mul}=await import('/src/characters/bodyMotion/bodyKit.js');
    const {gripRequest,solveBody,weaponFrame}=await import('/src/characters/bodyMotion/bodySolve.js');
    const {add,sub,dot,scale,norm,cross}=algebra;
    const A=window.__stockAxeAssembly, sk=A.skeleton,sm=A.fns.skelMats,B=bodyOf(sk,GRAPH_ROOT,sm);
    if(!A.pieces.some(p=>p.slot==='betterBodies') || !A.pieces.some(p=>/pauldron/.test(p.slot)))throw Error('kit');
    const nif=parseNif(new Uint8Array(await(await fetch('/__art-study.kf')).arrayBuffer()));
    const tracks=extractTracks(nif), keys=normalizeTextKeys(collectTextKeys(nif)), c=resetClip(keys,'idle2w',{loopFallback:true});
    const native=A.fns.poseSkeleton(sk,tracks,sampleTrack,0.5*(c.startTime+c.stopTime),{accumRoot:accumRootRef(sk,tracks)});
    const gm=sm(sk,native,GRAPH_ROOT), fr=weaponFrame(gm,B.wb), L=handFrame(gm,B.bones.L,'L'), R=handFrame(gm,B.bones.R,'R');
    const pole=s=>norm(sub(gm.get(B.bones[s].fore).t,gm.get(B.bones[s].upper).t));
    const supportPoint=add(fr.grip,scale(fr.blade,dot(sub(L.wrist,fr.grip),fr.blade)));
    const gap=dot(sub(fr.grip,supportPoint),fr.blade);
    const wp=A.pieces.find(p=>p.slot==='weapon');
    const radians=n=>n*Math.PI/180;
    window.editAxe = cfg => {
      const blade=norm([Math.cos(radians(cfg.yaw)),Math.sin(radians(cfg.yaw)),Math.tan(radians(cfg.pitch))*Math.cos(radians(cfg.yaw))]);
      const aim=rotFromTo(fr.blade,blade);
      const turnR=mul(rotAxisAngle(blade,radians(cfg.rightRoll)),aim);
      const turnL=mul(rotAxisAngle(blade,radians(cfg.leftRoll)),aim);
      const pivot=add(supportPoint,[cfg.x,cfg.depth,cfg.z]);
      const grip=add(pivot,scale(blade,gap+cfg.right));
      const leftGrip=add(pivot,scale(blade,cfg.left));
      const delta=scale(blade,cfg.slide-cfg.right+1.2);
      const bend=(s,out,down)=>norm(add(pole(s),[(s==='R'?1:-1)*out,0,-down]));
      window.__mwPoseAssemblyEdit=(a,p)=>{
        if(a!==A)return;
        for(const [ref,t] of native)p.set(ref,t);
        solveBody(sk,p,GRAPH_ROOT,sm,{w:1,hold:1,haft:true,kind:'male',armTwist:{L:{},R:{}},
          trunk:{pitch:radians(cfg.lean),yaw:radians(cfg.torso)},arms:({mats})=>({
            R:gripRequest(mats,B,'R',B.wb,{grip,blade,edge:apply(turnR,fr.edge),pole:bend('R',cfg.erOut,cfg.erDown)}),
            L:{at:add(leftGrip,apply(turnL,sub(L.wrist,supportPoint))),palm:apply(turnL,L.palm),fingers:apply(turnL,L.fingers),pole:bend('L',cfg.elOut,cfg.elDown),w:1}
          })});
        if(cfg.headYaw || cfg.headTilt){
          const ref=B.bones.head, t=p.get(ref)??sk.nodes.get(ref);
          p.set(ref,{...t,rotation:mul(t.rotation,mul(rotAxisAngle([0,0,1],radians(cfg.headYaw)),rotAxisAngle([1,0,0],radians(cfg.headTilt))))});
        }
        const mounted=sm(sk,p,GRAPH_ROOT,[B.wb]).get(B.wb).t;
        const rollMesh=rotAxisAngle(blade,radians(cfg.face-cfg.rightRoll));
        wp.labFit={a:rollMesh,t:add(delta,sub(mounted,apply(rollMesh,mounted)))};
        for(const [name,fist] of Object.entries(FIST)){
          const ref=sk.byName.get(name),prev=p.get(ref); if(!prev)continue;
          const k=name.includes('finger0')?(name.includes(' r ')?cfg.rThumb:cfg.lThumb)??cfg.thumb:name.includes(' r ')?cfg.rightCurl:cfg.leftCurl;
          p.set(ref,{...prev,rotation:quatToMat33(nlerpQuat(mat33ToQuat(prev.rotation),fist,k))});
        }
      };
    };
    return true;}
