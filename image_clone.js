(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.FloxImageClone=api
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MAX_BRUSH_SIZE=256,MAX_STROKE_POINTS=8192,MAX_STAMPS=50000,MAX_PATCH_PIXELS=4000000;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const finitePoint=(point,label)=>{
    if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))throw new TypeError(`${label} must contain finite coordinates`);
    return {x:point.x,y:point.y}
  };

  function createStrokePlan({points,sourcePoint,imageWidth,imageHeight,brushSize}){
    if(!Array.isArray(points)||points.length<1||points.length>MAX_STROKE_POINTS)throw new RangeError('Clone stroke must contain between 1 and 8192 points');
    if(!Number.isInteger(imageWidth)||!Number.isInteger(imageHeight)||imageWidth<1||imageHeight<1)throw new RangeError('Clone image dimensions are invalid');
    if(!Number.isFinite(brushSize)||brushSize<1||brushSize>MAX_BRUSH_SIZE)throw new RangeError(`Clone brush size must be between 1 and ${MAX_BRUSH_SIZE}`);
    const targetPoints=points.map((point,index)=>{
      const value=finitePoint(point,`points[${index}]`);
      return {x:clamp(value.x,0,imageWidth),y:clamp(value.y,0,imageHeight)}
    });
    const source=finitePoint(sourcePoint,'sourcePoint');
    const diameter=brushSize,radius=diameter/2,first=targetPoints[0];
    let minX=first.x,maxX=first.x,minY=first.y,maxY=first.y;
    for(const point of targetPoints){minX=Math.min(minX,point.x);maxX=Math.max(maxX,point.x);minY=Math.min(minY,point.y);maxY=Math.max(maxY,point.y)}
    const x=Math.max(0,Math.floor(minX-radius)),y=Math.max(0,Math.floor(minY-radius));
    const right=Math.min(imageWidth,Math.ceil(maxX+radius)),bottom=Math.min(imageHeight,Math.ceil(maxY+radius));
    const width=right-x,height=bottom-y;
    if(width<1||height<1||width*height>MAX_PATCH_PIXELS)throw new RangeError('Clone stroke patch exceeds the 4-megapixel limit');
    const spacing=Math.max(1,diameter*.2),stamps=[{x:first.x,y:first.y,sourceX:source.x,sourceY:source.y}];
    for(let index=1;index<targetPoints.length;index++){
      const start=targetPoints[index-1],end=targetPoints[index],distance=Math.hypot(end.x-start.x,end.y-start.y);
      const count=Math.ceil(distance/spacing);
      if(stamps.length+count>MAX_STAMPS)throw new RangeError('Clone stroke exceeds the 50000-stamp limit');
      for(let step=1;step<=count;step++){
        const ratio=step/count,px=start.x+(end.x-start.x)*ratio,py=start.y+(end.y-start.y)*ratio;
        stamps.push({x:px,y:py,sourceX:source.x+px-first.x,sourceY:source.y+py-first.y})
      }
    }
    return {x,y,width,height,imageWidth,imageHeight,brushSize:diameter,stamps}
  }

  function renderStrokePatch(sourceCanvas,plan,documentRef=globalThis.document){
    if(!sourceCanvas||sourceCanvas.width!==plan.imageWidth||sourceCanvas.height!==plan.imageHeight)throw new RangeError('Clone source surface must match the planned image dimensions');
    if(!documentRef?.createElement)throw new TypeError('Canvas document is unavailable');
    const patch=documentRef.createElement('canvas');patch.width=plan.width;patch.height=plan.height;
    const context=patch.getContext('2d');
    const stamp=documentRef.createElement('canvas'),stampSize=Math.max(1,Math.ceil(plan.brushSize));
    stamp.width=stampSize;stamp.height=stampSize;
    const stampContext=stamp.getContext('2d'),radius=plan.brushSize/2;
    for(const point of plan.stamps){
      stampContext.clearRect(0,0,stamp.width,stamp.height);
      stampContext.drawImage(sourceCanvas,point.sourceX-radius,point.sourceY-radius,plan.brushSize,plan.brushSize,0,0,stamp.width,stamp.height);
      stampContext.globalCompositeOperation='destination-in';
      const gradient=stampContext.createRadialGradient(stampSize/2,stampSize/2,stampSize*.38,stampSize/2,stampSize/2,stampSize/2);
      gradient.addColorStop(0,'rgba(255,255,255,1)');gradient.addColorStop(.82,'rgba(255,255,255,1)');gradient.addColorStop(1,'rgba(255,255,255,0)');
      stampContext.fillStyle=gradient;stampContext.fillRect(0,0,stamp.width,stamp.height);
      stampContext.globalCompositeOperation='source-over';
      context.drawImage(stamp,point.x-plan.x-radius,point.y-plan.y-radius,stamp.width,stamp.height)
    }
    return patch
  }

  return {createStrokePlan,renderStrokePatch}
});
