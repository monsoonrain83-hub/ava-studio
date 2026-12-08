import { AudioSample, AudioSampleSource, BufferTarget, canEncodeAudio, Mp4OutputFormat, Mp3OutputFormat, OggOutputFormat, Output } from 'mediabunny';
import type { ExportOptions } from '../types/studio';

let mp3Setup:Promise<void>|undefined, aacSetup:Promise<void>|undefined;
export async function compressedAudio(samples:Float32Array,o:ExportOptions):Promise<Blob>{
  const {format,sampleRate,channels}=o;
  if (!['mp3','m4a','ogg'].includes(format)||!samples.length||![1,2].includes(channels)
      ||![16000,22050,24000,44100,48000].includes(sampleRate)) throw Error('تنظیمات خروجی صدا معتبر نیست.');
  const codec=format==='mp3'?'mp3':format==='m4a'?'aac':'opus';
  const bitrate=format==='mp3'?1000*o.mp3BitrateKbps:format==='m4a'?128000:96000;
  if (format==='mp3' && (![128,192,256,320].includes(o.mp3BitrateKbps)||sampleRate<=24000&&bitrate>160000))
    throw Error('برای نرخ بیت بالاتر MP3، نرخ نمونه‌برداری ۴۴٫۱ یا ۴۸ کیلوهرتز را انتخاب کنید.');
  if (format==='ogg' && sampleRate!==48000) throw Error('خروجی Opus در ۴۸ کیلوهرتز ساخته می‌شود.');
  const capabilities={sampleRate,numberOfChannels:channels,bitrate};
  if (!await canEncodeAudio(codec,capabilities)) {
    if(codec==='mp3') await (mp3Setup??=import('@mediabunny/mp3-encoder').then(x=>x.registerMp3Encoder()));
    if(codec==='aac') await (aacSetup??=import('@mediabunny/aac-encoder').then(x=>x.registerAacEncoder()));
  }
  if (!await canEncodeAudio(codec,capabilities)) throw Error('مرورگر از رمزگذاری این فرمت پشتیبانی نمی‌کند. WAV یا FLAC را انتخاب کنید.');
  const target=new BufferTarget();
  const output=new Output({target,format:format==='mp3'?new Mp3OutputFormat():format==='m4a'?new Mp4OutputFormat():new OggOutputFormat()});
  const source=new AudioSampleSource({codec,bitrate});
  output.addAudioTrack(source);
  output.setMetadataTags({title:o.titleMeta,artist:o.artistMeta});
  try {
    await output.start();
    // Bound work/memory per input block, including when duplicating mono for stereo.
    for(let offset=0;offset<samples.length;offset+=sampleRate){
      const part=samples.subarray(offset,offset+sampleRate);
      let data=part;
      if(channels===2){
        data=new Float32Array(part.length*2);
        for(let i=0;i<part.length;i++) data[2*i]=data[2*i+1]=part[i];
      }
      const sample=new AudioSample({data,format:'f32',numberOfChannels:channels,sampleRate,timestamp:offset/sampleRate});
      try {await source.add(sample);} finally {sample.close();}
    }
    source.close();
    await output.finalize();
    if(!target.buffer?.byteLength) throw Error('فایل صوتی خالی است.');
    return new Blob([target.buffer],{type:format==='mp3'?'audio/mpeg':format==='m4a'?'audio/mp4':'audio/ogg'});
  } catch(e) {
    if(output.state!=='finalized'&&output.state!=='canceled') await output.cancel().catch(()=>{});
    throw e;
  }
}
