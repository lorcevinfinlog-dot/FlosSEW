(function(root){
  'use strict';

  const MAX_ENTRIES=5000;
  const MAX_TOTAL_BYTES=512*1024*1024;
  const encoder=new TextEncoder();
  const crcTable=new Uint32Array(256);
  for(let index=0;index<256;index++){
    let value=index;
    for(let bit=0;bit<8;bit++)value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);
    crcTable[index]=value>>>0
  }

  function crc32(bytes){
    let crc=0xffffffff;
    for(const byte of bytes)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);
    return (crc^0xffffffff)>>>0
  }

  function toBytes(data){
    if(data instanceof Uint8Array)return data;
    if(data instanceof ArrayBuffer)return new Uint8Array(data);
    throw new TypeError('ZIP entries must contain Uint8Array or ArrayBuffer data')
  }

  function createStoredZip(entries){
    if(!Array.isArray(entries)||entries.length<1||entries.length>MAX_ENTRIES)throw new RangeError(`ZIP entry count must be between 1 and ${MAX_ENTRIES}`);
    const prepared=[],names=new Set();
    let totalBytes=0;
    for(const entry of entries){
      if(!entry||typeof entry.name!=='string'||!entry.name||entry.name.includes('/')||entry.name.includes('\\'))throw new TypeError('ZIP entry names must be non-empty file names without path separators');
      const nameBytes=encoder.encode(entry.name);
      if(nameBytes.length>240)throw new RangeError('ZIP entry name is too long');
      if(names.has(entry.name))throw new Error(`Duplicate ZIP entry name: ${entry.name}`);
      names.add(entry.name);
      const data=toBytes(entry.data);
      totalBytes+=data.byteLength;
      if(totalBytes>MAX_TOTAL_BYTES)throw new RangeError('ZIP data exceeds the 512 MiB archive limit');
      prepared.push({nameBytes,data,crc:crc32(data)})
    }

    const localSize=prepared.reduce((size,item)=>size+30+item.nameBytes.length+item.data.byteLength,0);
    const centralSize=prepared.reduce((size,item)=>size+46+item.nameBytes.length,0);
    const totalSize=localSize+centralSize+22;
    if(totalSize>0xffffffff)throw new RangeError('ZIP archive exceeds the classic ZIP format limit');
    const output=new Uint8Array(totalSize),view=new DataView(output.buffer);
    let offset=0;
    const write16=(position,value)=>view.setUint16(position,value,true);
    const write32=(position,value)=>view.setUint32(position,value>>>0,true);

    for(const item of prepared){
      item.localOffset=offset;
      write32(offset,0x04034b50);write16(offset+4,20);write16(offset+6,0x0800);write16(offset+8,0);
      write16(offset+10,0);write16(offset+12,0x21);write32(offset+14,item.crc);
      write32(offset+18,item.data.byteLength);write32(offset+22,item.data.byteLength);
      write16(offset+26,item.nameBytes.length);write16(offset+28,0);
      output.set(item.nameBytes,offset+30);output.set(item.data,offset+30+item.nameBytes.length);
      offset+=30+item.nameBytes.length+item.data.byteLength
    }

    const centralOffset=offset;
    for(const item of prepared){
      write32(offset,0x02014b50);write16(offset+4,20);write16(offset+6,20);
      write16(offset+8,0x0800);write16(offset+10,0);write16(offset+12,0);write16(offset+14,0x21);
      write32(offset+16,item.crc);write32(offset+20,item.data.byteLength);write32(offset+24,item.data.byteLength);
      write16(offset+28,item.nameBytes.length);write16(offset+30,0);write16(offset+32,0);
      write16(offset+34,0);write16(offset+36,0);write32(offset+38,0);write32(offset+42,item.localOffset);
      output.set(item.nameBytes,offset+46);
      offset+=46+item.nameBytes.length
    }

    write32(offset,0x06054b50);write16(offset+4,0);write16(offset+6,0);
    write16(offset+8,prepared.length);write16(offset+10,prepared.length);
    write32(offset+12,centralSize);write32(offset+16,centralOffset);write16(offset+20,0);
    return output
  }

  root.FloxZipArchive={createStoredZip}
})(typeof globalThis!=='undefined'?globalThis:this);
