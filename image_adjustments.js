(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.FloxImageAdjustments=api
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const defaults={exposure:0,contrast:0,saturation:0,vibrance:0,hue:0,temperature:0,tint:0,shadows:0,highlights:0,blackPoint:0,whitePoint:255,gamma:1,sharpen:0};
  const ranges={exposure:[-4,4],contrast:[-100,100],saturation:[-100,100],vibrance:[-100,100],hue:[-180,180],temperature:[-100,100],tint:[-100,100],shadows:[-100,100],highlights:[-100,100],blackPoint:[0,100],whitePoint:[155,255],gamma:[.25,4],sharpen:[0,100]};
  const max1DLutSize=65536;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const lutOffset=(size,red,green,blue)=>((red*size+green)*size+blue)*3;
  function valueOf(adjustments,key){
    const raw=Number(adjustments?.[key]);
    return clamp(Number.isFinite(raw)?raw:defaults[key],...ranges[key])
  }
  function rgbToHsl(r,g,b){
    const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min,l=(max+min)/2;
    if(delta===0)return {h:0,s:0,l};
    const s=delta/(1-Math.abs(2*l-1));
    let h=max===r?((g-b)/delta)%6:max===g?(b-r)/delta+2:(r-g)/delta+4;
    return {h:(h*60+360)%360,s,l}
  }
  function hslToRgb(h,s,l){
    const chroma=(1-Math.abs(2*l-1))*s,segment=h/60,x=chroma*(1-Math.abs(segment%2-1));
    const [r,g,b]=segment<1?[chroma,x,0]:segment<2?[x,chroma,0]:segment<3?[0,chroma,x]:segment<4?[0,x,chroma]:segment<5?[x,0,chroma]:[chroma,0,x];
    const match=l-chroma/2;
    return [(r+match)*255,(g+match)*255,(b+match)*255]
  }
  function hasAdjustments(adjustments){
    return Object.keys(defaults).some(key=>valueOf(adjustments,key)!==defaults[key])
  }
  function validateAdjustments(adjustments){
    if(!adjustments||typeof adjustments!=='object'||Array.isArray(adjustments))throw new TypeError('Expected an image adjustment object');
    const validated={};
    for(const [key,value] of Object.entries(adjustments)){
      const bounds=ranges[key];
      if(!bounds)throw new RangeError(`Unsupported image adjustment: ${key}`);
      if(typeof value!=='number'||!Number.isFinite(value)||value<bounds[0]||value>bounds[1])throw new RangeError(`${key} is outside the supported range`);
      validated[key]=value
    }
    return validated
  }
  function validateLut(lut){
    if(!lut||typeof lut!=='object'||Array.isArray(lut))throw new TypeError('Expected a 1D or 3D LUT object');
    const allowedKeys=new Set(['title','size','data','size1D','data1D','domainMin','domainMax']);
    if(Object.keys(lut).some(key=>!allowedKeys.has(key)))throw new TypeError('3D LUT contains an unsupported field');
    const has1D='size1D' in lut||'data1D' in lut,has3D='size' in lut||'data' in lut;
    if(!has1D&&!has3D)throw new TypeError('LUT must contain a 1D table, a 3D table, or both');
    if(has1D&&(!Number.isInteger(lut.size1D)||lut.size1D<2||lut.size1D>max1DLutSize)){
      throw new RangeError(`1D LUT size must be an integer from 2 to ${max1DLutSize}`)
    }
    if(has3D&&(!Number.isInteger(lut.size)||lut.size<2||lut.size>33)){
      throw new RangeError('3D LUT size must be an integer from 2 to 33')
    }
    const {domainMin,domainMax}=lut;
    if(!Array.isArray(domainMin)||!Array.isArray(domainMax)||domainMin.length!==3||domainMax.length!==3){
      throw new RangeError('LUT domain must contain three increasing finite ranges')
    }
    for(let index=0;index<3;index++){
      if(typeof domainMin[index]!=='number'||!Number.isFinite(domainMin[index])
        ||typeof domainMax[index]!=='number'||!Number.isFinite(domainMax[index])
        ||domainMax[index]<=domainMin[index]||!Number.isFinite(domainMax[index]-domainMin[index])){
        throw new RangeError('LUT domain must contain three increasing finite ranges')
      }
    }
    if(has1D&&(!Array.isArray(lut.data1D)||lut.data1D.length!==lut.size1D*3)){
      throw new RangeError('1D LUT must contain exactly size×3 RGB entries')
    }
    if(has3D&&(!Array.isArray(lut.data)||lut.data.length!==lut.size**3*3)){
      throw new RangeError('3D LUT must contain exactly size³ RGB entries')
    }
    for(const table of [has1D?lut.data1D:null,has3D?lut.data:null]){
      if(table&&table.some(value=>typeof value!=='number'||!Number.isFinite(value)||value< -8||value>8)){
        throw new RangeError('LUT values must be finite numbers from -8 to 8')
      }
    }
    if(lut.title!==undefined&&(typeof lut.title!=='string'||lut.title.length>160)){
      throw new TypeError('LUT title must be a string of at most 160 characters')
    }
    return lut
  }
  function parseCube(text){
    if(typeof text!=='string')throw new TypeError('Expected .cube text');
    if(text.length>2*1024*1024)throw new RangeError('.cube file must not exceed 2 MiB');
    let title='',hasTitle=false,size1D=null,size3D=null,domainMin=[0,0,0],domainMax=[1,1,1],hasDomainMin=false,hasDomainMax=false;
    const data1D=[],data3D=[],numberPattern=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
    const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
    for(let index=0;index<lines.length;index++){
      const line=lines[index].split('#',1)[0].trim();
      if(!line)continue;
      const parts=line.split(/\s+/),directive=parts[0];
      if(directive==='TITLE'){
        if(hasTitle)throw new SyntaxError(`Duplicate TITLE on line ${index+1}`);
        title=line.slice(directive.length).trim().replace(/^"(.*)"$/,'$1').slice(0,160);
        hasTitle=true;
        continue
      }
      if(directive==='LUT_1D_SIZE'){
        if(data1D.length||data3D.length||size1D!==null||parts.length!==2||!/^\d+$/.test(parts[1])){
          throw new SyntaxError(`Invalid LUT_1D_SIZE on line ${index+1}`)
        }
        size1D=Number(parts[1]);
        if(!Number.isInteger(size1D)||size1D<2||size1D>max1DLutSize){
          throw new RangeError(`LUT_1D_SIZE must be from 2 to ${max1DLutSize}`)
        }
        continue
      }
      if(directive==='LUT_3D_SIZE'){
        if(data1D.length||data3D.length||size3D!==null||parts.length!==2||!/^\d+$/.test(parts[1])){
          throw new SyntaxError(`Invalid LUT_3D_SIZE on line ${index+1}`)
        }
        size3D=Number(parts[1]);
        if(!Number.isInteger(size3D)||size3D<2||size3D>33)throw new RangeError('LUT_3D_SIZE must be from 2 to 33');
        continue
      }
      if(directive==='DOMAIN_MIN'||directive==='DOMAIN_MAX'){
        if(data1D.length||data3D.length)throw new SyntaxError(`${directive} must precede RGB data`);
        const values=parts.slice(1);
        if(values.length!==3||values.some(value=>!numberPattern.test(value)))throw new SyntaxError(`Invalid ${directive} on line ${index+1}`);
        const parsed=values.map(Number);
        if(parsed.some(value=>!Number.isFinite(value)))throw new SyntaxError(`Invalid ${directive} on line ${index+1}`);
        if(directive==='DOMAIN_MIN'){
          if(hasDomainMin)throw new SyntaxError(`Duplicate DOMAIN_MIN on line ${index+1}`);
          domainMin=parsed;hasDomainMin=true
        }else{
          if(hasDomainMax)throw new SyntaxError(`Duplicate DOMAIN_MAX on line ${index+1}`);
          domainMax=parsed;hasDomainMax=true
        }
        continue
      }
      if(size1D===null&&size3D===null){
        throw new SyntaxError(`LUT_1D_SIZE or LUT_3D_SIZE must precede data on line ${index+1}`)
      }
      if(parts.length!==3||parts.some(value=>!numberPattern.test(value))){
        throw new SyntaxError(`Invalid RGB data on line ${index+1}`)
      }
      const rgb=parts.map(Number);
      if(rgb.some(value=>!Number.isFinite(value)||value< -8||value>8)){
        throw new RangeError(`RGB values on line ${index+1} must be finite numbers from -8 to 8`)
      }
      if(size1D!==null&&data1D.length<size1D*3)data1D.push(...rgb);
      else if(size3D!==null&&data3D.length<size3D**3*3)data3D.push(...rgb);
      else throw new SyntaxError('LUT contains more RGB entries than declared')
    }
    if(size1D===null&&size3D===null)throw new SyntaxError('Missing LUT_1D_SIZE or LUT_3D_SIZE');
    if(size1D!==null&&data1D.length!==size1D*3){
      throw new SyntaxError(`1D LUT requires exactly ${size1D} RGB entries`)
    }
    if(size3D!==null&&data3D.length!==size3D**3*3){
      throw new SyntaxError(`3D LUT requires exactly ${size3D**3} RGB entries`)
    }
    const lut={title,domainMin,domainMax};
    if(size1D!==null){lut.size1D=size1D;lut.data1D=data1D}
    if(size3D!==null){lut.size=size3D;lut.data=data3D}
    return validateLut(lut)
  }
  function sample1DLut(lut,r,g,b,result){
    const size=lut.size1D,table=lut.data1D;
    const red=clamp((r-lut.domainMin[0])/(lut.domainMax[0]-lut.domainMin[0]),0,1)*(size-1);
    const green=clamp((g-lut.domainMin[1])/(lut.domainMax[1]-lut.domainMin[1]),0,1)*(size-1);
    const blue=clamp((b-lut.domainMin[2])/(lut.domainMax[2]-lut.domainMin[2]),0,1)*(size-1);
    const red0=Math.floor(red),green0=Math.floor(green),blue0=Math.floor(blue);
    const red1=Math.min(size-1,red0+1),green1=Math.min(size-1,green0+1),blue1=Math.min(size-1,blue0+1);
    const redFraction=red-red0,greenFraction=green-green0,blueFraction=blue-blue0;
    result[0]=(table[red0*3]*(1-redFraction)+table[red1*3]*redFraction)*255;
    result[1]=(table[green0*3+1]*(1-greenFraction)+table[green1*3+1]*greenFraction)*255;
    result[2]=(table[blue0*3+2]*(1-blueFraction)+table[blue1*3+2]*blueFraction)*255
  }
  function sampleLut(lut,r,g,b,result){
    const size=lut.size;
    const red=clamp((r-lut.domainMin[0])/(lut.domainMax[0]-lut.domainMin[0]),0,1)*(size-1);
    const green=clamp((g-lut.domainMin[1])/(lut.domainMax[1]-lut.domainMin[1]),0,1)*(size-1);
    const blue=clamp((b-lut.domainMin[2])/(lut.domainMax[2]-lut.domainMin[2]),0,1)*(size-1);
    const red0=Math.floor(red),green0=Math.floor(green),blue0=Math.floor(blue);
    const red1=Math.min(size-1,red0+1),green1=Math.min(size-1,green0+1),blue1=Math.min(size-1,blue0+1);
    const fr=red-red0,fg=green-green0,fb=blue-blue0;
    const i000=lutOffset(size,red0,green0,blue0),i001=lutOffset(size,red0,green0,blue1);
    const i010=lutOffset(size,red0,green1,blue0),i011=lutOffset(size,red0,green1,blue1);
    const i100=lutOffset(size,red1,green0,blue0),i101=lutOffset(size,red1,green0,blue1);
    const i110=lutOffset(size,red1,green1,blue0),i111=lutOffset(size,red1,green1,blue1),table=lut.data;
    for(let channel=0;channel<3;channel++){
      const c00=table[i000+channel]*(1-fb)+table[i001+channel]*fb;
      const c01=table[i010+channel]*(1-fb)+table[i011+channel]*fb;
      const c10=table[i100+channel]*(1-fb)+table[i101+channel]*fb;
      const c11=table[i110+channel]*(1-fb)+table[i111+channel]*fb;
      const c0=c00*(1-fg)+c01*fg,c1=c10*(1-fg)+c11*fg;
      result[channel]=clamp((c0*(1-fr)+c1*fr)*255,0,255)
    }
  }
  function apply(data,adjustments={},width,height,lut){
    if(!data||typeof data.length!=='number'||data.length%4!==0)throw new TypeError('Expected RGBA pixel data');
    if(lut)lut=validateLut(lut);
    const lutOutput=lut?[0,0,0]:null;
    const exposure=2**valueOf(adjustments,'exposure'),contrast=(100+valueOf(adjustments,'contrast'))/100;
    const saturation=1+valueOf(adjustments,'saturation')/100,vibrance=valueOf(adjustments,'vibrance')/100;
    const hue=valueOf(adjustments,'hue'),temperature=valueOf(adjustments,'temperature')/100,tint=valueOf(adjustments,'tint')/100;
    const shadows=valueOf(adjustments,'shadows')/100,highlights=valueOf(adjustments,'highlights')/100;
    const black=valueOf(adjustments,'blackPoint')/255,white=valueOf(adjustments,'whitePoint')/255,gamma=1/valueOf(adjustments,'gamma');
    const levelRange=Math.max(1/255,white-black);
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]===0)continue;
      let r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255;
      r=clamp((r-black)/levelRange,0,1);g=clamp((g-black)/levelRange,0,1);b=clamp((b-black)/levelRange,0,1);
      r=r**gamma;g=g**gamma;b=b**gamma;
      r=clamp(((r-.5)*contrast+.5)*exposure+temperature*.22+tint*.12,0,1);
      g=clamp(((g-.5)*contrast+.5)*exposure-tint*.18,0,1);
      b=clamp(((b-.5)*contrast+.5)*exposure-temperature*.22+tint*.12,0,1);
      let hsl=rgbToHsl(r,g,b);
      const luminance=hsl.l;
      const tonalShift=shadows*(1-luminance)**2*.35+highlights*luminance**2*.35;
      hsl.l=clamp(luminance+tonalShift,0,1);
      hsl.s=clamp(hsl.s*saturation+(vibrance>=0?vibrance*(1-hsl.s)**2:vibrance*hsl.s**2),0,1);
      [r,g,b]=hslToRgb((hsl.h+hue+360)%360,hsl.s,hsl.l);
      if(lut?.size1D){
        sample1DLut(lut,r/255,g/255,b/255,lutOutput);r=lutOutput[0];g=lutOutput[1];b=lutOutput[2]
      }
      if(lut?.size){
        sampleLut(lut,r/255,g/255,b/255,lutOutput);r=lutOutput[0];g=lutOutput[1];b=lutOutput[2]
      }
      data[i]=Math.round(r);data[i+1]=Math.round(g);data[i+2]=Math.round(b)
    }
    const sharpen=valueOf(adjustments,'sharpen');
    if(sharpen){
      if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||data.length!==width*height*4)throw new RangeError('Sharpen requires matching image dimensions');
      const source=new Uint8ClampedArray(data),amount=sharpen/100*1.5,neighbors=[[-1,0],[1,0],[0,-1],[0,1]];
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const offset=(y*width+x)*4;
        if(source[offset+3]===0)continue;
        for(let channel=0;channel<3;channel++){
          let sum=source[offset+channel]*4,weight=4;
          for(const [dx,dy] of neighbors){
            const nx=x+dx,ny=y+dy;
            if(nx<0||nx>=width||ny<0||ny>=height)continue;
            const neighbor=(ny*width+nx)*4;
            if(source[neighbor+3]===0)continue;
            sum+=source[neighbor+channel];weight++
          }
          const blurred=sum/weight;
          data[offset+channel]=clamp(source[offset+channel]+(source[offset+channel]-blurred)*amount,0,255)
        }
      }
    }
    return data
  }
  return {apply,defaults:{...defaults},hasAdjustments,parseCube,validateAdjustments,validateLut,valueOf}
});
