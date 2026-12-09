(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.FloxMediaWaveform=api
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  function peaksFromChannels(channels,bins=128){
    if(!Array.isArray(channels)||channels.length<1||channels.length>32)throw new TypeError('Expected between 1 and 32 audio channels');
    if(!Number.isInteger(bins)||bins<1||bins>8192)throw new RangeError('Waveform bin count is outside the supported range');
    const length=channels[0]?.length;
    if(!Number.isInteger(length)||length<1)throw new TypeError('Audio channels must contain samples');
    if(channels.some(channel=>!channel||channel.length!==length))throw new RangeError('Audio channels must have matching sample counts');
    const peaks=new Array(bins);
    for(let bin=0;bin<bins;bin++){
      const start=Math.floor(bin*length/bins),end=Math.max(start+1,Math.floor((bin+1)*length/bins));
      let peak=0;
      for(const channel of channels)for(let sample=start;sample<end;sample++){
        const value=channel[sample];
        if(typeof value!=='number'||!Number.isFinite(value))throw new TypeError('Audio samples must be finite numbers');
        peak=Math.max(peak,Math.abs(value))
      }
      peaks[bin]=Math.min(1,peak)
    }
    return peaks
  }

  return {peaksFromChannels}
});
