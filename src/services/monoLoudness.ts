// BS.1770, Annex 1. Mono, digital sample-space (not a true-peak meter).
function prefilter(hz:number) {
  const k=Math.tan(Math.PI*1681.974450955533/hz), q=0.7071752369554196;
  const v=10**(3.999843853973347/20), u=v**0.4996667741545416, a=1+k/q+k*k;
  return [(v+u*k/q+k*k)/a,2*(k*k-v)/a,(v-u*k/q+k*k)/a,2*(k*k-1)/a,(1-k/q+k*k)/a];
}
function rlb(hz:number) {
  const k=Math.tan(Math.PI*38.13547087602444/hz), q=0.5003270373238773, a=1+k/q+k*k;
  return [1,-2,1,2*(k*k-1)/a,(1-k/q+k*k)/a];
}
export function integratedMonoLufs(pcm:Float32Array,hz:number):number|null{
  const hop=Math.round(hz*.1), block=hop*4;
  if(pcm.length<block)return null;
  const [s0,s1,s2,s3,s4]=prefilter(hz),[h0,h1,h2,h3,h4]=rlb(hz);
  let sz1=0,sz2=0,hz1=0,hz2=0, sum=0,step=0,energy=0;
  const ring=new Float64Array(4),blocks:number[]=[];
  const floor=10**((-70+.691)/10);
  for(let i=0;i<pcm.length;i++){
    const x=pcm[i], y=x*s0+sz1;
    sz1=x*s1-y*s3+sz2;sz2=x*s2-y*s4;
    const z=y*h0+hz1;hz1=y*h1-z*h3+hz2;hz2=y*h2-z*h4;
    sum+=z*z;
    if((i+1)%hop===0){
      energy += sum-ring[step%4];ring[step%4]=sum;step++;sum=0;
      if(step>=4&&energy/block>=floor)blocks.push(energy/block);
    }
  }
  if(!blocks.length)return null;
  const gate=blocks.reduce((x,y)=>x+y,0)/blocks.length/10;
  let total=0,count=0;
  for(const z of blocks)if(z>=gate){total+=z;count++;}
  return count?-0.691+10*Math.log10(total/count):null;
}
