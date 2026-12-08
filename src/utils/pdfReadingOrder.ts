type PdfRun={str:string;hasEOL:boolean;transform:number[];width:number;dir:string};
const arabic=/\p{Script=Arabic}/u, strongLeft=/[\p{Script=Latin}\p{N}]/u;
const read=(s:string)=>s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/g,x=>x.normalize('NFKC')).replace(/[\u202a-\u202e\u200e\u200f]/g,'');
export function pdfReadingOrder(items:PdfRun[]){
 const groups:PdfRun[][]=[];let last:PdfRun|undefined,current:PdfRun[]=[];
 function push(){if(current.length)groups.push(current);current=[];last=undefined;}
 for(const x of items){
  const em=Math.max(1,Math.abs(x.transform[3]));
  if(last&&(Math.abs(x.transform[5]-last.transform[5])>Math.max(2,em*.44)
    || Math.abs(x.transform[4]-last.transform[4])>Math.max(em*5,60)+last.width
    && Math.abs(last.transform[4]-x.transform[4])>Math.max(em*5,60)+x.width))push();
  if(x.str)current.push(x);
  last=x;
  if(x.hasEOL)push();
 }
 push();
 return groups.map(parts=>{
   const phrase=parts.map(x=>x.str).join('');
   const cols=parts.filter(p=>p.str.trim()).map(p=>p.transform[4]);
   const increasing=cols.length>1&&cols.at(-1)!>cols[0]+1&&cols.slice(1).every((x,i)=>x>=cols[i]-1);
   const nArabic=Array.from(phrase.matchAll(new RegExp(arabic.source,'gu'))).length;
   const nLatin=Array.from(phrase.matchAll(/\p{Script=Latin}/gu)).length;
   // PDF.js already normalizes each text run. Some PDF generators serialize whole
   // Arabic lines in physical left-to-right order, as separate glyph runs.
   let runs=parts;
   if(increasing&&nArabic>0&&nArabic>=nLatin){
    const spans:PdfRun[][]=[];
    for(let i=0;i<parts.length;i++){
      const p=parts[i];
      if(!arabic.test(p.str)&&strongLeft.test(p.str)){
        const span=[p];
        while(i+2<parts.length&&!parts[i+1].str.trim()&&strongLeft.test(parts[i+2].str)&&!arabic.test(parts[i+2].str)){
          span.push(parts[++i],parts[++i]);
        }
        spans.push(span);
      }else spans.push([p]);
    }
    runs=spans.reverse().flat();
   }
   let out='';let prev:PdfRun|undefined;
   for(const run of runs){
    if(prev&&prev.str.trim()&&run.str.trim()){
      const a=prev.transform[4],b=run.transform[4],gap=b>=a?b-(a+prev.width):a-(b+run.width);
      if(gap>Math.max(2,Math.abs(run.transform[3])*.24))out+=' ';
    }
    out+=read(run.str);prev=run;
   }
   return out.replace(/[ \t]+([،؛؟.!])/g,'$1').replace(/[ \t]+/g,' ').trim();
 }).filter(Boolean).join('\n');
}
