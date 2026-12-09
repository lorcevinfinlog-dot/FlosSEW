(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.FloxMediaAudio=api
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MAX_FRAMES=5000;
  function finiteNumber(value,label){
    if(typeof value!=='number'||!Number.isFinite(value))throw new TypeError(`${label} must be a finite number`);
    return value
  }
  function integerInRange(value,min,max,label){
    if(!Number.isInteger(value)||value<min||value>max)throw new RangeError(`${label} is outside the supported range`);
    return value
  }
  function readEnvelope(object){
    if(!object||typeof object!=='object')throw new TypeError('Expected a media clip');
    const start=integerInRange(object.frame,1,MAX_FRAMES,'Clip frame');
    const duration=integerInRange(object.durationFrames??1,1,MAX_FRAMES,'Clip duration');
    const end=start+duration-1;
    if(end>MAX_FRAMES)throw new RangeError('Clip extends beyond the supported timeline');
    const base=finiteNumber(object.audioVolume??100,'Clip volume');
    if(base<0||base>100)throw new RangeError('Clip volume must be between 0 and 100');
    const fadeInFrames=integerInRange(object.audioFadeInFrames??0,0,duration,'Fade-in duration');
    const fadeOutFrames=integerInRange(object.audioFadeOutFrames??0,0,duration,'Fade-out duration');
    const keyframes=object.audioVolumeKeyframes??[];
    if(!Array.isArray(keyframes)||keyframes.length>MAX_FRAMES)throw new TypeError('Volume automation must be a list of keyframes');
    let previousFrame=start-1;
    const points=keyframes.map((keyframe,index)=>{
      if(!keyframe||typeof keyframe!=='object')throw new TypeError(`Volume keyframe ${index+1} must be an object`);
      const frame=integerInRange(keyframe.frame,start,end,`Volume keyframe ${index+1} frame`);
      const volume=finiteNumber(keyframe.volume,`Volume keyframe ${index+1} volume`);
      if(volume<0||volume>100)throw new RangeError(`Volume keyframe ${index+1} must be between 0 and 100`);
      if(frame<=previousFrame)throw new RangeError('Volume keyframes must be sorted and unique');
      previousFrame=frame;
      return {frame,volume}
    });
    return {start,end,duration,base,fadeInFrames,fadeOutFrames,points}
  }
  function interpolatedVolume(envelope,current){
    if(current<envelope.start)return envelope.base;
    let previousFrame=envelope.start,previousVolume=envelope.base;
    for(const point of envelope.points){
      if(current===point.frame)return point.volume;
      if(current<point.frame){
        if(point.frame===previousFrame)return previousVolume;
        const progress=(current-previousFrame)/(point.frame-previousFrame);
        return previousVolume+(point.volume-previousVolume)*progress
      }
      previousFrame=point.frame;previousVolume=point.volume
    }
    return previousVolume
  }
  function volumeAtFrame(object,frame){
    const envelope=readEnvelope(object),current=integerInRange(frame,1,MAX_FRAMES,'Playback frame');
    return interpolatedVolume(envelope,current)
  }
  function effectiveVolumeAtFrame(object,frame){
    const envelope=readEnvelope(object),current=integerInRange(frame,1,MAX_FRAMES,'Playback frame');
    const volume=interpolatedVolume(envelope,current);
    if(current<envelope.start||current>envelope.end)return volume;
    const offset=current-envelope.start;
    const fadeIn=envelope.fadeInFrames>1?Math.min(1,offset/(envelope.fadeInFrames-1)):1;
    const fadeOut=envelope.fadeOutFrames>1?Math.min(1,(envelope.duration-1-offset)/(envelope.fadeOutFrames-1)):1;
    return volume*Math.min(fadeIn,fadeOut)
  }
  function setVolumeKeyframe(object,frame,volume){
    const envelope=readEnvelope(object),keyFrame=integerInRange(frame,envelope.start,envelope.end,'Volume keyframe frame'),value=finiteNumber(volume,'Keyframe volume');
    if(value<0||value>100)throw new RangeError('Keyframe volume must be between 0 and 100');
    const points=envelope.points.filter(point=>point.frame!==keyFrame);
    points.push({frame:keyFrame,volume:value});
    return points.sort((a,b)=>a.frame-b.frame)
  }
  function removeVolumeKeyframe(object,frame){
    const envelope=readEnvelope(object),keyFrame=integerInRange(frame,envelope.start,envelope.end,'Volume keyframe frame');
    return envelope.points.filter(point=>point.frame!==keyFrame)
  }
  function fitVolumeKeyframes(object,newStart,newDuration,moveWithClip=true){
    const envelope=readEnvelope(object),start=integerInRange(newStart,1,MAX_FRAMES,'Clip frame'),duration=integerInRange(newDuration,1,MAX_FRAMES,'Clip duration'),end=start+duration-1;
    if(end>MAX_FRAMES)throw new RangeError('Clip extends beyond the supported timeline');
    const shift=moveWithClip?start-envelope.start:0;
    return envelope.points
      .map(point=>({frame:point.frame+shift,volume:point.volume}))
      .filter(point=>point.frame>=start&&point.frame<=end)
  }
  function encodeWav(audioBuffer){
    if(!audioBuffer||typeof audioBuffer.getChannelData!=='function')throw new TypeError('Expected an AudioBuffer');
    const channels=audioBuffer.numberOfChannels,sampleRate=audioBuffer.sampleRate,length=audioBuffer.length;
    if(!Number.isInteger(channels)||channels<1||channels>2)throw new RangeError('WAV export supports one or two channels');
    if(!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000)throw new RangeError('Audio sample rate is outside the supported range');
    if(!Number.isInteger(length)||length<1)throw new RangeError('Audio buffer must contain samples');
    const dataLength=length*channels*2;
    if(dataLength>0xffffffff-36)throw new RangeError('Audio buffer is too large for a WAV file');
    const output=new ArrayBuffer(44+dataLength),view=new DataView(output);
    const writeText=(offset,text)=>{for(let index=0;index<text.length;index++)view.setUint8(offset+index,text.charCodeAt(index))};
    writeText(0,'RIFF');view.setUint32(4,36+dataLength,true);writeText(8,'WAVE');
    writeText(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);
    view.setUint16(22,channels,true);view.setUint32(24,sampleRate,true);
    view.setUint32(28,sampleRate*channels*2,true);view.setUint16(32,channels*2,true);
    view.setUint16(34,16,true);writeText(36,'data');view.setUint32(40,dataLength,true);
    const channelData=Array.from({length:channels},(_,channel)=>audioBuffer.getChannelData(channel));
    for(let frame=0;frame<length;frame++)for(let channel=0;channel<channels;channel++){
      const sample=channelData[channel][frame];
      if(typeof sample!=='number'||!Number.isFinite(sample))throw new TypeError('Audio samples must be finite numbers');
      const clamped=Math.max(-1,Math.min(1,sample)),pcm=clamped<0?Math.round(clamped*32768):Math.round(clamped*32767);
      view.setInt16(44+(frame*channels+channel)*2,pcm,true)
    }
    return output
  }
  return {effectiveVolumeAtFrame,encodeWav,fitVolumeKeyframes,removeVolumeKeyframe,setVolumeKeyframe,volumeAtFrame}
});
