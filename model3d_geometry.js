(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.FloxModel3DGeometry=api
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const TAU=Math.PI*2;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const MAX_OBJ_BYTES=5*1024*1024,MAX_MESH_VERTICES=20000,MAX_MESH_TRIANGLES=40000;
  const normalizedMeshCache=new WeakMap();
  function cubeFaces(){
    const v=(x,y,z)=>[x,y,z];
    return [
      [v(-1,-1,1),v(1,-1,1),v(1,1,1),v(-1,1,1)],
      [v(1,-1,-1),v(-1,-1,-1),v(-1,1,-1),v(1,1,-1)],
      [v(-1,1,1),v(1,1,1),v(1,1,-1),v(-1,1,-1)],
      [v(-1,-1,-1),v(1,-1,-1),v(1,-1,1),v(-1,-1,1)],
      [v(1,-1,1),v(1,-1,-1),v(1,1,-1),v(1,1,1)],
      [v(-1,-1,-1),v(-1,-1,1),v(-1,1,1),v(-1,1,-1)]
    ]
  }
  function meshFaces(type){
    if(type==='sphere'){
      const faces=[],latitudeSteps=10,longitudeSteps=20;
      const point=(latitude,longitude)=>[Math.cos(latitude)*Math.cos(longitude),Math.sin(latitude),Math.cos(latitude)*Math.sin(longitude)];
      for(let lat=0;lat<latitudeSteps;lat++){
        const low=-Math.PI/2+Math.PI*lat/latitudeSteps,high=-Math.PI/2+Math.PI*(lat+1)/latitudeSteps;
        for(let lon=0;lon<longitudeSteps;lon++){
          const left=TAU*lon/longitudeSteps,right=TAU*(lon+1)/longitudeSteps;
          faces.push([point(low,left),point(low,right),point(high,right),point(high,left)])
        }
      }
      return faces
    }
    if(type==='pyramid'){
      const base=[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]],top=[0,1,0];
      return [[...base].reverse(),...base.map((point,index)=>[point,base[(index+1)%base.length],top])]
    }
    if(type==='cylinder'){
      const sides=20,faces=[],bottom=[],top=[];
      for(let index=0;index<sides;index++){
        const angle=TAU*index/sides;
        bottom.push([Math.cos(angle),-1,Math.sin(angle)]);
        top.push([Math.cos(angle),1,Math.sin(angle)])
      }
      faces.push([...bottom].reverse(),top);
      for(let index=0;index<sides;index++)faces.push([bottom[index],bottom[(index+1)%sides],top[(index+1)%sides],top[index]]);
      return faces
    }
    return cubeFaces()
  }
  function validateMeshData(mesh){
    if(!mesh||!Array.isArray(mesh.vertices)||!Array.isArray(mesh.faces)
      ||mesh.vertices.length<3||mesh.vertices.length>MAX_MESH_VERTICES
      ||mesh.faces.length<1||mesh.faces.length>MAX_MESH_TRIANGLES){
      throw new Error('OBJ-модель должна содержать от 3 до 20000 вершин и от 1 до 40000 треугольников')
    }
    for(let index=0;index<mesh.vertices.length;index++){
      const vertex=mesh.vertices[index];
      if(!Array.isArray(vertex)||vertex.length!==3||vertex.some(value=>!Number.isFinite(value)||Math.abs(value)>1e9)){
        throw new Error(`Некорректная вершина OBJ №${index+1}`)
      }
    }
    for(let index=0;index<mesh.faces.length;index++){
      const face=mesh.faces[index];
      if(!Array.isArray(face)||face.length!==3||face.some(vertex=>!Number.isInteger(vertex)||vertex<0||vertex>=mesh.vertices.length)){
        throw new Error(`Некорректный треугольник OBJ №${index+1}`)
      }
    }
    return mesh
  }
  function triangulatePolygon(indices,vertices,lineNumber){
    const normal=[0,0,0];
    for(let index=0;index<indices.length;index++){
      const current=vertices[indices[index]],next=vertices[indices[(index+1)%indices.length]];
      normal[0]+=(current[1]-next[1])*(current[2]+next[2]);
      normal[1]+=(current[2]-next[2])*(current[0]+next[0]);
      normal[2]+=(current[0]-next[0])*(current[1]+next[1])
    }
    const axis=normal.reduce((best,value,index)=>Math.abs(value)>Math.abs(normal[best])?index:best,0);
    const coordinates=indices.map(index=>axis===0?[vertices[index][1],vertices[index][2]]:axis===1?[vertices[index][0],vertices[index][2]]:[vertices[index][0],vertices[index][1]]);
    const minX=Math.min(...coordinates.map(point=>point[0])),maxX=Math.max(...coordinates.map(point=>point[0]));
    const minY=Math.min(...coordinates.map(point=>point[1])),maxY=Math.max(...coordinates.map(point=>point[1]));
    const epsilon=1e-12*Math.max(1,(maxX-minX)*(maxY-minY)),cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    let area=0;
    for(let index=0;index<coordinates.length;index++){
      const current=coordinates[index],next=coordinates[(index+1)%coordinates.length];
      area+=current[0]*next[1]-next[0]*current[1]
    }
    if(Math.abs(area)<=epsilon)throw new Error(`Вырожденная грань OBJ, строка ${lineNumber}`);
    const winding=Math.sign(area),remaining=indices.map((_,index)=>index),triangles=[];
    while(remaining.length>3){
      let clipped=false;
      for(let index=0;index<remaining.length;index++){
        const previous=remaining[(index+remaining.length-1)%remaining.length],current=remaining[index],next=remaining[(index+1)%remaining.length];
        const a=coordinates[previous],b=coordinates[current],c=coordinates[next];
        if(cross(a,b,c)*winding<=epsilon)continue;
        let containsVertex=false;
        for(const candidate of remaining){
          if(candidate===previous||candidate===current||candidate===next)continue;
          const point=coordinates[candidate];
          if(cross(a,b,point)*winding>=-epsilon&&cross(b,c,point)*winding>=-epsilon&&cross(c,a,point)*winding>=-epsilon){
            containsVertex=true;break
          }
        }
        if(containsVertex)continue;
        triangles.push([indices[previous],indices[current],indices[next]]);
        remaining.splice(index,1);clipped=true;break
      }
      if(!clipped)throw new Error(`Грань OBJ нельзя триангулировать, строка ${lineNumber}`)
    }
    const finalFace=remaining.map(index=>coordinates[index]);
    if(cross(finalFace[0],finalFace[1],finalFace[2])*winding<=epsilon){
      throw new Error(`Вырожденная грань OBJ, строка ${lineNumber}`)
    }
    triangles.push(remaining.map(index=>indices[index]));
    return triangles
  }
  function parseOBJ(source){
    if(typeof source!=='string'||source.length===0||source.length>MAX_OBJ_BYTES){
      throw new Error('OBJ-файл пуст или превышает ограничение 5 МиБ')
    }
    const vertices=[],faces=[],lines=source.split(/\r?\n/);
    for(let lineIndex=0;lineIndex<lines.length;lineIndex++){
      const line=lines[lineIndex].split('#',1)[0].trim();
      if(!line)continue;
      const parts=line.split(/\s+/),record=parts[0];
      if(record==='v'){
        const coordinates=parts.slice(1,4).map(Number);
        if(coordinates.length!==3||coordinates.some(value=>!Number.isFinite(value)||Math.abs(value)>1e9)){
          throw new Error(`Некорректная вершина OBJ, строка ${lineIndex+1}`)
        }
        vertices.push(coordinates);
        if(vertices.length>MAX_MESH_VERTICES)throw new Error('OBJ-модель превышает лимит 20000 вершин')
      }else if(record==='f'){
        const tokens=parts.slice(1);
        if(tokens.length<3||tokens.length>256)throw new Error(`Некорректная грань OBJ, строка ${lineIndex+1}`);
        const polygon=tokens.map(token=>{
          const value=token.split('/')[0];
          if(!/^[+-]?\d+$/.test(value))throw new Error(`Некорректный индекс OBJ, строка ${lineIndex+1}`);
          const index=Number(value),resolved=index>0?index-1:vertices.length+index;
          if(index===0||resolved<0||resolved>=vertices.length)throw new Error(`Индекс OBJ вне диапазона, строка ${lineIndex+1}`);
          return resolved
        });
        for(const triangle of triangulatePolygon(polygon,vertices,lineIndex+1)){
          faces.push(triangle);
          if(faces.length>MAX_MESH_TRIANGLES)throw new Error('OBJ-модель превышает лимит 40000 треугольников')
        }
      }
    }
    return validateMeshData({vertices,faces})
  }
  function primitiveMeshData(type){
    const vertices=[],faces=[],indices=new Map();
    for(const face of meshFaces(type)){
      const indicesForFace=face.map(point=>{
        const key=point.join(',');
        if(!indices.has(key)){indices.set(key,vertices.length);vertices.push(point)}
        return indices.get(key)
      });
      for(let index=1;index<indicesForFace.length-1;index++)faces.push([indicesForFace[0],indicesForFace[index],indicesForFace[index+1]])
    }
    return {vertices,faces}
  }
  function meshDataFor(type,customMesh){
    return type==='custom'?validateMeshData(customMesh):primitiveMeshData(type)
  }
  function serializeOBJ(mesh,options={}){
    validateMeshData(mesh);
    const vertices=mesh.vertices.map(vertex=>rotate(vertex,options.rotation||{},options.depth));
    return [
      '# FloxZert OBJ mesh',
      ...vertices.map(vertex=>`v ${vertex.x} ${vertex.y} ${vertex.z}`),
      ...mesh.faces.map(face=>`f ${face[0]+1} ${face[1]+1} ${face[2]+1}`),
      ''
    ].join('\n')
  }
  function rotate(point,angles,depth){
    const [x0,y0,z0]=point;
    const ax=(Number(angles?.x)||0)*Math.PI/180,ay=(Number(angles?.y)||0)*Math.PI/180,az=(Number(angles?.z)||0)*Math.PI/180;
    const cosX=Math.cos(ax),sinX=Math.sin(ax),cosY=Math.cos(ay),sinY=Math.sin(ay),cosZ=Math.cos(az),sinZ=Math.sin(az);
    const x1=x0*cosY+z0*sinY,z1=-x0*sinY+z0*cosY;
    const y2=y0*cosX-z1*sinX,z2=y0*sinX+z1*cosX;
    return {x:x1*cosZ-y2*sinZ,y:x1*sinZ+y2*cosZ,z:z2*clamp(Number(depth)||1,.2,2)}
  }
  function faceNormal(points){
    const a=points[1].map((value,index)=>value-points[0][index]),b=points[2].map((value,index)=>value-points[0][index]);
    const normal=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const length=Math.hypot(...normal)||1;
    return normal.map(value=>value/length)
  }
  function project(type,options={}){
    let faces;
    if(type==='custom'){
      const mesh=validateMeshData(options.meshData);
      let normalized=normalizedMeshCache.get(mesh);
      if(!normalized){
        const xs=mesh.vertices.map(vertex=>vertex[0]),ys=mesh.vertices.map(vertex=>vertex[1]),zs=mesh.vertices.map(vertex=>vertex[2]);
        const min=[Math.min(...xs),Math.min(...ys),Math.min(...zs)],max=[Math.max(...xs),Math.max(...ys),Math.max(...zs)];
        const center=min.map((value,index)=>(value+max[index])/2),scale=Math.max(...min.map((value,index)=>max[index]-value),1e-9)/2;
        const vertices=mesh.vertices.map(vertex=>vertex.map((value,index)=>(value-center[index])/scale));
        normalized=mesh.faces.map(face=>face.map(index=>vertices[index]));normalizedMeshCache.set(mesh,normalized)
      }
      faces=normalized
    }else{
      faces=meshFaces(['cube','sphere','pyramid','cylinder'].includes(type)?type:'cube')
    }
    const camera=4,transformed=faces.map(vertices=>{
      const points=vertices.map(vertex=>rotate(vertex,options.rotation||{},options.depth));
      const projected=points.map(point=>({x:point.x*camera/(camera-point.z),y:point.y*camera/(camera-point.z),z:point.z}));
      const normal=faceNormal(points.map(({x,y,z})=>[x,y,z])),light=Math.max(.16,Math.min(1,.32+.68*Math.max(0,normal[0]*.35-normal[1]*.45+normal[2]*.82)));
      return {points:projected,depth:projected.reduce((sum,point)=>sum+point.z,0)/projected.length,light}
    });
    const flat=transformed.flatMap(face=>face.points),minX=Math.min(...flat.map(point=>point.x)),maxX=Math.max(...flat.map(point=>point.x)),minY=Math.min(...flat.map(point=>point.y)),maxY=Math.max(...flat.map(point=>point.y));
    const scale=Math.max(1e-6,Math.max(maxX-minX,maxY-minY)/2),centerX=(minX+maxX)/2,centerY=(minY+maxY)/2;
    return transformed.map(face=>({...face,points:face.points.map(point=>({x:(point.x-centerX)/scale,y:(point.y-centerY)/scale}))})).sort((a,b)=>a.depth-b.depth)
  }
  return {meshDataFor,parseOBJ,project,serializeOBJ,validateMeshData}
});
