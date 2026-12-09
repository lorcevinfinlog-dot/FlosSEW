(function(root,factory){
  const clipping=root.polygonClipping||(typeof require==='function'?require('polygon-clipping'):null);
  const geometry=factory(clipping);
  if(typeof module!=='undefined'&&module.exports)module.exports=geometry;
  root.FloxVectorGeometry=geometry
})(typeof globalThis!=='undefined'?globalThis:this,function(clipping){
  'use strict';
  const EPSILON=1e-8;
  const FLATTEN_TOLERANCE=.25;
  const MAX_FLATTEN_DEPTH=10;
  const MAX_FLATTENED_POINTS=65536;
  function cleanRing(points){
    if(!Array.isArray(points))return [];
    const ring=[];
    points.forEach(point=>{
      if(!point||!Number.isFinite(Number(point.x))||!Number.isFinite(Number(point.y)))return;
      const current={x:Number(point.x),y:Number(point.y)},previous=ring[ring.length-1];
      for(const key of ['inHandle','outHandle']){
        const handle=point[key];
        if(handle&&Number.isFinite(Number(handle.x))&&Number.isFinite(Number(handle.y)))current[key]={x:Number(handle.x),y:Number(handle.y)}
      }
      if(!previous||Math.hypot(current.x-previous.x,current.y-previous.y)>EPSILON)ring.push(current)
    });
    if(ring.length>1&&Math.hypot(ring[0].x-ring[ring.length-1].x,ring[0].y-ring[ring.length-1].y)<=EPSILON)ring.pop();
    return ring
  }
  function polygonRings(object){
    if(Array.isArray(object?.rings))return object.rings.map(cleanRing).filter(ring=>ring.length>=3);
    if(Array.isArray(object?.points)){
      const ring=cleanRing(object.points);
      return ring.length>=3?[ring]:[]
    }
    return []
  }
  function signedArea(ring){
    let area=0;
    for(let i=0;i<ring.length;i++){
      const current=ring[i],next=ring[(i+1)%ring.length];
      area+=current.x*next.y-next.x*current.y
    }
    return area/2
  }
  function boundsOf(points){
    if(!points.length)return {x:0,y:0,x2:0,y2:0};
    const expanded=points.flatMap(point=>[
      point,
      ...(point.inHandle?[{x:point.x+point.inHandle.x,y:point.y+point.inHandle.y}]:[]),
      ...(point.outHandle?[{x:point.x+point.outHandle.x,y:point.y+point.outHandle.y}]:[])
    ]),xs=expanded.map(point=>point.x),ys=expanded.map(point=>point.y);
    return {x:Math.min(...xs),y:Math.min(...ys),x2:Math.max(...xs),y2:Math.max(...ys)}
  }
  function rotateRings(rings,rotation,bounds){
    if(!rotation)return rings;
    const angle=rotation*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle),cx=(bounds.x+bounds.x2)/2,cy=(bounds.y+bounds.y2)/2;
    return rings.map(ring=>ring.map(point=>{
      const rotated={x:cx+(point.x-cx)*cos-(point.y-cy)*sin,y:cy+(point.x-cx)*sin+(point.y-cy)*cos};
      for(const key of ['inHandle','outHandle']){
        const handle=point[key];
        if(handle)rotated[key]={x:handle.x*cos-handle.y*sin,y:handle.x*sin+handle.y*cos}
      }
      return rotated
    }))
  }
  function cubicPoint(start,control1,control2,end,t){
    const inverse=1-t,a=inverse*inverse*inverse,b=3*inverse*inverse*t,c=3*inverse*t*t,d=t*t*t;
    return {x:a*start.x+b*control1.x+c*control2.x+d*end.x,y:a*start.y+b*control1.y+c*control2.y+d*end.y}
  }
  function segmentControls(start,end){
    return {
      control1:{x:start.x+(start.outHandle?.x||0),y:start.y+(start.outHandle?.y||0)},
      control2:{x:end.x+(end.inHandle?.x||0),y:end.y+(end.inHandle?.y||0)}
    }
  }
  function pointSegmentDistance(point,start,end){
    const dx=end.x-start.x,dy=end.y-start.y,lengthSquared=dx*dx+dy*dy;
    if(lengthSquared<=EPSILON)return Math.hypot(point.x-start.x,point.y-start.y);
    const amount=Math.max(0,Math.min(1,((point.x-start.x)*dx+(point.y-start.y)*dy)/lengthSquared));
    return Math.hypot(point.x-(start.x+amount*dx),point.y-(start.y+amount*dy))
  }
  function midpoint(first,second){return {x:(first.x+second.x)/2,y:(first.y+second.y)/2}}
  function flattenCubic(start,control1,control2,end,output,depth=0){
    const flatness=Math.max(pointSegmentDistance(control1,start,end),pointSegmentDistance(control2,start,end));
    if(flatness<=FLATTEN_TOLERANCE||depth>=MAX_FLATTEN_DEPTH){
      if(output.length>=MAX_FLATTENED_POINTS)throw new RangeError('Vector contour exceeds the safe flattening limit');
      output.push(end);
      return
    }
    const first=midpoint(start,control1),middleControl=midpoint(control1,control2),last=midpoint(control2,end);
    const leftControl=midpoint(first,middleControl),rightControl=midpoint(middleControl,last),center=midpoint(leftControl,rightControl);
    flattenCubic(start,first,leftControl,center,output,depth+1);
    flattenCubic(center,rightControl,last,end,output,depth+1)
  }
  function cubicDerivative(start,control1,control2,end,amount){
    const inverse=1-amount;
    return {
      x:3*inverse*inverse*(control1.x-start.x)+6*inverse*amount*(control2.x-control1.x)+3*amount*amount*(end.x-control2.x),
      y:3*inverse*inverse*(control1.y-start.y)+6*inverse*amount*(control2.y-control1.y)+3*amount*amount*(end.y-control2.y)
    }
  }
  function flattenRing(points,steps){
    const ring=cleanRing(points);
    if(ring.length<3)return ring;
    const count=steps===undefined?1:Math.max(2,Math.min(128,Math.floor(Number(steps)||24))),flattened=[];
    for(let index=0;index<ring.length;index++){
      const start=ring[index],end=ring[(index+1)%ring.length];
      flattened.push({x:start.x,y:start.y});
      const curved=start.outHandle||end.inHandle;
      if(!curved)continue;
      const {control1,control2}=segmentControls(start,end);
      for(let step=1;step<=count;step++){
        const from=(step-1)/count,to=step/count,span=to-from;
        const segmentStart=cubicPoint(start,control1,control2,end,from),segmentEnd=cubicPoint(start,control1,control2,end,to);
        const startTangent=cubicDerivative(start,control1,control2,end,from),endTangent=cubicDerivative(start,control1,control2,end,to);
        const segmentControl1={x:segmentStart.x+startTangent.x*span/3,y:segmentStart.y+startTangent.y*span/3};
        const segmentControl2={x:segmentEnd.x-endTangent.x*span/3,y:segmentEnd.y-endTangent.y*span/3};
        flattenCubic(segmentStart,segmentControl1,segmentControl2,segmentEnd,flattened)
      }
    }
    return cleanRing(flattened)
  }
  function closestPointOnRing(points,point,steps=48){
    const ring=cleanRing(points);
    if(ring.length<2)return null;
    const count=Math.max(4,Math.min(256,Math.floor(Number(steps)||48)));
    let closest=null;
    for(let index=0;index<ring.length;index++){
      const start=ring[index],end=ring[(index+1)%ring.length],{control1,control2}=segmentControls(start,end);
      for(let step=0;step<=count;step++){
        const amount=step/count,sample=start.outHandle||end.inHandle?cubicPoint(start,control1,control2,end,amount):{x:start.x+(end.x-start.x)*amount,y:start.y+(end.y-start.y)*amount};
        const distance=(sample.x-point.x)**2+(sample.y-point.y)**2;
        if(!closest||distance<closest.distance)closest={index,t:amount,point:sample,distance}
      }
    }
    return closest
  }
  function splitRingSegment(points,index,amount){
    const ring=cleanRing(points);
    if(!Number.isInteger(index)||index<0||index>=ring.length)throw new RangeError('Polygon segment index is outside the ring');
    const t=Number(amount);
    if(!Number.isFinite(t)||t<=0||t>=1)throw new RangeError('Bezier split position must be between 0 and 1');
    const nextIndex=(index+1)%ring.length,start=ring[index],end=ring[nextIndex];
    const {control1,control2}=segmentControls(start,end),mix=(a,b)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
    const first=mix(start,control1),second=mix(control1,control2),third=mix(control2,end);
    const left=mix(first,second),right=mix(second,third),middle=mix(left,right);
    const result=ring.map(point=>{
      const copy={x:point.x,y:point.y};
      if(point.inHandle)copy.inHandle={...point.inHandle};
      if(point.outHandle)copy.outHandle={...point.outHandle};
      return copy
    });
    result[index].outHandle={x:first.x-start.x,y:first.y-start.y};
    result[nextIndex].inHandle={x:third.x-end.x,y:third.y-end.y};
    const inserted={x:middle.x,y:middle.y,inHandle:{x:left.x-middle.x,y:left.y-middle.y},outHandle:{x:right.x-middle.x,y:right.y-middle.y}};
    result.splice(index+1,0,inserted);
    return {ring:result,index:index+1}
  }
  function setSmoothNode(points,index,enabled=true){
    const ring=cleanRing(points);
    if(!Number.isInteger(index)||index<0||index>=ring.length)throw new RangeError('Polygon node index is outside the ring');
    const node=ring[index];
    if(!enabled){delete node.inHandle;delete node.outHandle;return ring}
    const previous=ring[(index-1+ring.length)%ring.length],next=ring[(index+1)%ring.length];
    const dx=next.x-previous.x,dy=next.y-previous.y,length=Math.hypot(dx,dy);
    const handleLength=Math.min(Math.hypot(node.x-previous.x,node.y-previous.y),Math.hypot(next.x-node.x,next.y-node.y))/3;
    if(length<EPSILON||handleLength<EPSILON){delete node.inHandle;delete node.outHandle;return ring}
    const hx=dx/length*handleLength,hy=dy/length*handleLength;
    node.inHandle={x:-hx,y:-hy};node.outHandle={x:hx,y:hy};
    return ring
  }
  function roundedRectangle(x,y,w,h,radius){
    const r=Math.max(0,Math.min(radius,w/2,h/2)),points=[];
    if(!r)return [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
    const corners=[
      {cx:x+w-r,cy:y+r,start:-Math.PI/2},
      {cx:x+w-r,cy:y+h-r,start:0},
      {cx:x+r,cy:y+h-r,start:Math.PI/2},
      {cx:x+r,cy:y+r,start:Math.PI}
    ];
    corners.forEach(corner=>{
      for(let step=0;step<=6;step++){
        const angle=corner.start+step*Math.PI/12;
        points.push({x:corner.cx+Math.cos(angle)*r,y:corner.cy+Math.sin(angle)*r})
      }
    });
    return points
  }
  function shapeRings(object){
    const savedRings=polygonRings(object);
    if(object?.type==='polygon'&&savedRings.length)return rotateRings(savedRings,Number(object.rotation)||0,boundsOf(savedRings.flat()));
    const x1=Number(object?.x)||0,y1=Number(object?.y)||0,x2=Number(object?.x2)||0,y2=Number(object?.y2)||0;
    const left=Math.min(x1,x2),top=Math.min(y1,y2),width=Math.abs(x2-x1),height=Math.abs(y2-y1);
    let ring=[];
    if(object?.type==='rect'||object?.type==='roundrect'){
      ring=roundedRectangle(left,top,width,height,object.type==='roundrect'?Number(object.cornerRadius??18):Number(object.cornerRadius)||0)
    }else if(object?.type==='ellipse'){
      const cx=(left+x2)/2,cy=(top+y2)/2,rx=width/2,ry=height/2;
      ring=Array.from({length:96},(_,index)=>{const angle=index*Math.PI*2/96;return {x:cx+Math.cos(angle)*rx,y:cy+Math.sin(angle)*ry}})
    }else if(['triangle','polygon','star'].includes(object?.type)){
      const sides=object.type==='triangle'?3:object.type==='star'?10:6,cx=(left+x2)/2,cy=(top+y2)/2;
      ring=Array.from({length:sides},(_,index)=>{
        const angle=-Math.PI/2+index*Math.PI*2/sides,radius=object.type==='star'&&index%2===1?.43:1;
        return {x:cx+Math.cos(angle)*width/2*radius,y:cy+Math.sin(angle)*height/2*radius}
      })
    }else{
      throw new Error('Булевы операции поддерживают только замкнутые векторные фигуры')
    }
    return ring.length>=3?rotateRings([ring],Number(object.rotation)||0,boundsOf(ring)):[]
  }
  function toMultiPolygon(object){
    const rings=shapeRings(object).map(ring=>flattenRing(ring));
    if(!rings.length)throw new Error('У фигуры нет замкнутого контура');
    return [rings.map(ring=>{
      const coordinates=ring.map(point=>[point.x,point.y]);
      const first=coordinates[0],last=coordinates[coordinates.length-1];
      if(first[0]!==last[0]||first[1]!==last[1])coordinates.push([...first]);
      return coordinates
    })]
  }
  function booleanOperation(operation,objects){
    const operationName=operation==='subtract'?'difference':operation==='intersect'?'intersection':operation;
    if(!['union','difference','intersection'].includes(operationName))throw new Error('Неизвестная булева операция');
    if(!clipping||typeof clipping[operationName]!=='function')throw new Error('Модуль булевых операций не загружен');
    if(!Array.isArray(objects)||objects.length<2)throw new Error('Для булевой операции нужны минимум две фигуры');
    const result=clipping[operationName](...objects.map(toMultiPolygon));
    return (result||[]).flatMap(polygon=>{
      const rings=polygon.map(coordinates=>cleanRing(coordinates.map(([x,y])=>({x,y})))).filter(ring=>ring.length>=3);
      if(!rings.length)return [];
      const bounds=boundsOf(rings.flat());
      return [{type:'polygon',rings,x:bounds.x,y:bounds.y,x2:bounds.x2,y2:bounds.y2}]
    })
  }
  function pointSegmentDistanceSq(point,start,end){
    const dx=end.x-start.x,dy=end.y-start.y,denominator=dx*dx+dy*dy;
    if(denominator<EPSILON)return (point.x-start.x)**2+(point.y-start.y)**2;
    const amount=Math.max(0,Math.min(1,((point.x-start.x)*dx+(point.y-start.y)*dy)/denominator));
    return (point.x-(start.x+amount*dx))**2+(point.y-(start.y+amount*dy))**2
  }
  function ringsIntersect(ring){
    const orientation=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const intersects=(a,b,c,d)=>{
      const abC=orientation(a,b,c),abD=orientation(a,b,d),cdA=orientation(c,d,a),cdB=orientation(c,d,b);
      return abC*abD<-EPSILON&&cdA*cdB<-EPSILON
    };
    for(let i=0;i<ring.length;i++)for(let j=i+1;j<ring.length;j++){
      if(j===i||j===(i+1)%ring.length||i===(j+1)%ring.length)continue;
      if(intersects(ring[i],ring[(i+1)%ring.length],ring[j],ring[(j+1)%ring.length]))return true
    }
    return false
  }
  function simplifyOpen(points,tolerance){
    if(points.length<=2)return points.map(point=>({...point}));
    const keep=new Uint8Array(points.length),pending=[[0,points.length-1]];
    keep[0]=1;keep[points.length-1]=1;
    while(pending.length){
      const [start,end]=pending.pop();
      let index=-1,maxDistance=tolerance*tolerance;
      for(let i=start+1;i<end;i++){
        const distance=pointSegmentDistanceSq(points[i],points[start],points[end]);
        if(distance>maxDistance){index=i;maxDistance=distance}
      }
      if(index>=0){keep[index]=1;pending.push([start,index],[index,end])}
    }
    return points.filter((_,index)=>keep[index])
  }
  function simplifyClosedRing(points,tolerance){
    const ring=cleanRing(points),threshold=Math.max(0,Number(tolerance)||0);
    if(ring.length<=3||threshold===0)return ring;
    let first=0,second=0,maxDistance=-1;
    for(let index=0;index<ring.length;index++){
      const distance=(ring[index].x-ring[first].x)**2+(ring[index].y-ring[first].y)**2;
      if(distance>maxDistance){second=index;maxDistance=distance}
    }
    first=second;maxDistance=-1;
    for(let index=0;index<ring.length;index++){
      const distance=(ring[index].x-ring[first].x)**2+(ring[index].y-ring[first].y)**2;
      if(distance>maxDistance){second=index;maxDistance=distance}
    }
    if(first===second)return ring;
    const forward=[],backward=[];
    for(let index=first;;index=(index+1)%ring.length){forward.push(ring[index]);if(index===second)break}
    for(let index=second;;index=(index+1)%ring.length){backward.push(ring[index]);if(index===first)break}
    const simplified=[...simplifyOpen(forward,threshold).slice(0,-1),...simplifyOpen(backward,threshold).slice(0,-1)];
    if(simplified.length<3||Math.abs(signedArea(simplified))<EPSILON||Math.sign(signedArea(simplified))!==Math.sign(signedArea(ring))||ringsIntersect(simplified))return ring;
    return simplified
  }
  function simplifyRings(rings,tolerance){
    return rings.map(ring=>simplifyClosedRing(flattenRing(ring),tolerance)).filter(ring=>ring.length>=3)
  }
  function offsetRing(points,distance){
    const ring=cleanRing(points),area=signedArea(ring);
    if(ring.length<3||Math.abs(area)<EPSILON||distance===0)return ring;
    const orientation=area>0?1:-1;
    return ring.map((point,index)=>{
      const previous=ring[(index-1+ring.length)%ring.length],next=ring[(index+1)%ring.length];
      const previousEdge={x:point.x-previous.x,y:point.y-previous.y},nextEdge={x:next.x-point.x,y:next.y-point.y};
      const previousLength=Math.hypot(previousEdge.x,previousEdge.y),nextLength=Math.hypot(nextEdge.x,nextEdge.y);
      if(previousLength<EPSILON||nextLength<EPSILON)return {...point};
      const previousNormal={x:orientation*previousEdge.y/previousLength,y:-orientation*previousEdge.x/previousLength};
      const nextNormal={x:orientation*nextEdge.y/nextLength,y:-orientation*nextEdge.x/nextLength};
      const previousStart={x:point.x+previousNormal.x*distance,y:point.y+previousNormal.y*distance};
      const nextStart={x:point.x+nextNormal.x*distance,y:point.y+nextNormal.y*distance};
      const cross=previousEdge.x*nextEdge.y-previousEdge.y*nextEdge.x;
      if(Math.abs(cross)<EPSILON){
        const mx=previousNormal.x+nextNormal.x,my=previousNormal.y+nextNormal.y,length=Math.hypot(mx,my);
        return length<EPSILON?{...point}:{x:point.x+mx/length*distance,y:point.y+my/length*distance}
      }
      const offsetX=nextStart.x-previousStart.x,offsetY=nextStart.y-previousStart.y;
      const along=(offsetX*nextEdge.y-offsetY*nextEdge.x)/cross;
      let result={x:previousStart.x+along*previousEdge.x,y:previousStart.y+along*previousEdge.y};
      const maxMiter=Math.max(2,Math.abs(distance)*20);
      const miter=Math.hypot(result.x-point.x,result.y-point.y);
      if(!Number.isFinite(miter)||miter>maxMiter){
        const mx=previousNormal.x+nextNormal.x,my=previousNormal.y+nextNormal.y,length=Math.hypot(mx,my);
        result=length<EPSILON?{...point}:{x:point.x+mx/length*Math.min(maxMiter,Math.abs(distance)),y:point.y+my/length*Math.min(maxMiter,Math.abs(distance))}
      }
      return result
    })
  }
  function offsetRings(rings,distance){
    const amount=Number(distance);
    if(!Number.isFinite(amount))throw new Error('Offset должен быть конечным числом');
    if(amount===0)return rings.map(cleanRing);
    const source=rings.map(flattenRing),output=source.map((ring,index)=>offsetRing(ring,index===0?amount:-amount));
    if(output.some((ring,index)=>ring.length<3||Math.abs(signedArea(ring))<EPSILON||Math.sign(signedArea(ring))!==Math.sign(signedArea(rings[index]))||ringsIntersect(ring)))throw new Error('Offset приведёт к схлопыванию или самопересечению контура');
    const insufficientClearance=output.some((ring,index)=>ring.some(point=>{
      let nearest=Infinity;
      for(let edge=0;edge<source[index].length;edge++)nearest=Math.min(nearest,Math.sqrt(pointSegmentDistanceSq(point,source[index][edge],source[index][(edge+1)%source[index].length])));
      return nearest+EPSILON<Math.abs(amount)
    }));
    if(insufficientClearance)throw new Error('Offset превышает размер контура');
    return output
  }
  return {booleanOperation,boundsOf,cleanRing,closestPointOnRing,cubicPoint,flattenRing,offsetRings,polygonRings,setSmoothNode,shapeRings,signedArea,simplifyRings,splitRingSegment}
});
