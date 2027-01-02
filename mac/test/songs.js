// Made-up songs whose every chord and beat is known, for the cloud Macs to play out loud. Nobody's music.
//   node songs.js OUT NAME SEED BARS [SEED BARS ...]   -> OUT/NAME.wav (the songs one after another, no pause) and OUT/NAME.json (what is in it)
"use strict";
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}}
const PROG=[["I","V","vi","IV"],["vi","IV","I","V"],["i","VI","III","VII"],["i","iv","VII","III"],["I","vi","IV","V"],["ii","V","I","I"],["i","i","iv","i"],["i","VII","VI","V"],["I","IV","I","V"],["I","iii","IV","V"],["i","VI"],["vi","vi","IV","V"],["i","v","VI","iv"],["I","I","IV","IV","I","I","V","IV"]];
const DEG={I:[0,0],ii:[2,1],iii:[4,1],IV:[5,0],V:[7,0],vi:[9,1],i:[0,1],III:[3,0],iv:[5,1],v:[7,1],VI:[8,0],VII:[10,0]};
function song(seed,o={}){const R=rng(seed),pr=PROG[Math.floor(R()*PROG.length)],key=Math.floor(R()*12),bpm=70+Math.floor(R()*80),M=o.M||(R()<0.12?3:4),bars=o.bars||16,spb=60/bpm,minor=/^[iv]+$/.test(pr[0])&&pr[0]==="i";
 const ev=[],truth=[];const lead=R()*1.5+0.2;const style=Math.floor(R()*4),sev=R()<0.3,mel=R()<0.6;let last=67+Math.floor(R()*8);const scale=(minor?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(x=>(x+key)%12);
 for(let b=0;b<bars;b++){const d=DEG[pr[b%pr.length]],r=(key+d[0])%12,q=d[1],c=r+12*q,t0=b*M;const tri=[r,(r+(q?3:4))%12,(r+7)%12];if(sev)tri.push((r+10)%12);
  for(let k=0;k<M;k++)truth.push(c);
  const notes=tri.map(p=>{let n=48+((p-48)%12+12)%12;if(R()<0.5)n+=12;return n;});
  const hits=style===0?[[0,M]]:style===1?Array.from({length:M},(_,k)=>[k,0.9]):style===2?[[0,1.4],[1.5,1],[2.5,Math.max(.4,M-2.6)]].filter(h=>h[0]<M):Array.from({length:2*M},(_,k)=>[k/2,0.55]);
  hits.forEach(([a,d2],hi)=>{(style===3?[notes[hi%notes.length]]:notes).forEach(n=>ev.push({t:t0+a+(R()-.5)*.02,d:d2,n,v:.55+R()*.2,inst:"chord"}));});
  const bass=36+((r-36)%12+12)%12-(r>7?12:0);(R()<.5?[[0,M*.9]]:M===4?[[0,1.4],[1.5,.4],[2,1.8]]:[[0,.9],[1,.9],[2,.9]]).forEach(([a,d2])=>ev.push({t:t0+a,d:d2,n:bass,v:.8,inst:"bass"}));
  for(let k=0;k<M;k++){if(k%(M===4?2:3)===0)ev.push({t:t0+k,p:0,v:.9});else ev.push({t:t0+k,p:1,v:.7});ev.push({t:t0+k,p:2,v:.4});ev.push({t:t0+k+.5,p:2,v:.3});}
  if(mel)for(let k=0;k<M;k+=R()<.4?.5:1){if(R()<.25)continue;let n=last+Math.floor(R()*5)-2;for(let g=0;g<12&&!(scale.includes(n%12));g++)n++;if(R()<.5&&k%2===0){let best=n;for(let j=-3;j<=3;j++)if(tri.includes(((n+j)%12+12)%12)&&Math.abs(j)<Math.abs(best-n||9))best=n+j;n=best;}n=Math.max(60,Math.min(84,n));last=n;ev.push({t:t0+k,d:.8,n,v:.7,inst:"lead"});}
 }
 return{seed,pr,key:key+(minor?12:0),bpm,M,spb,lead,ev,truth,bars,detune:(R()-.5)*.5,noise:R()*.02,style,sev,mel};}
const SR=22050;
function rich(s){const n=Math.ceil((s.lead+s.bars*s.M*s.spb+1)*SR),x=new Float32Array(n);const R=rng(s.seed+99);
 for(const e of s.ev){const at=Math.round((s.lead+e.t*s.spb)*SR);if(e.p!==undefined){const L=e.p===0?.25:e.p===1?.2:.05;let y=0;for(let i=0;i<L*SR&&at+i<n;i++){const t=i/SR;if(e.p===0)x[at+i]+=e.v*.5*Math.sin(2*Math.PI*(50*t+4*(1-Math.exp(-t/.03))))*Math.exp(-t/.09);else{const w=R()*2-1;y=e.p===1?y*.3+w*.7:w-y*.5;x[at+i]+=e.v*(e.p===1?.25:.1)*y*Math.exp(-t/(e.p===1?.06:.02));}}continue;}
  const f=440*Math.pow(2,(e.n+s.detune-69)/12),d=e.d*s.spb,amp=e.inst==="bass"?.28:e.inst==="lead"?.16:.09,H=e.inst==="bass"?6:12,roll=e.inst==="lead"?.72:e.inst==="bass"?.55:.66;const L=Math.min(n-at,Math.round((d+.15)*SR));
  for(let h=1;h<=H&&f*h<SR/2.2;h++){const a=amp*e.v*Math.pow(roll,h-1),w=2*Math.PI*f*h/SR,ph=R()*6.28;for(let i=0;i<L;i++){const t=i/SR;const env=Math.min(1,t/.008)*(t<d?Math.exp(-t*(e.inst==="chord"?1.4:.6)*(1+h*.15)):Math.exp(-d*1.4*(1+h*.15))*Math.exp(-(t-d)/.04));x[at+i]+=a*env*Math.sin(w*i+ph+(e.inst==="lead"?.25*h*Math.sin(2*Math.PI*5.2*t):0));}}}
 let m=0;for(let i=0;i<n;i++){x[i]+=s.noise*(R()*2-1);m=Math.max(m,Math.abs(x[i]));}for(let i=0;i<n;i++)x[i]*=.8/m;return{x,sr:SR};}
/** From 22 to 48 thousand samples a second. */
function up(x) { const r = SR / 48000, y = new Float32Array(Math.floor(x.length / r)); for (let i = 0; i < y.length; i++) { const p = i * r, k = Math.floor(p); y[i] = x[k] + ((x[k + 1] || 0) - x[k]) * (p - k); } return y; }
if (require.main === module) {
  const fs = require("fs"), [out, name, ...rest] = process.argv.slice(2), parts = [], about = []; let at = 0;
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === "noise") { const n = 48000 * rest[i + 1], x = new Float32Array(n); let f = 0; const R = rng(7); for (let k = 0; k < n; k++) { f = f * 0.98 + 0.02 * (R() * 2 - 1); x[k] = 3 * f * (0.6 + 0.4 * Math.sin(k / 78000) * Math.sin(k / 130000)); } parts.push(x); about.push({ from: at, noise: true }); at += n / 48000; continue; }
    const s = song(+rest[i], { bars: +rest[i + 1], M: 4 }), x = up(rich(s).x); parts.push(x); about.push({ from: at, lead: s.lead, spb: s.spb, bpm: s.bpm, truth: s.truth }); at += x.length / 48000;
  }
  const n = parts.reduce((s, x) => s + x.length, 0), b = Buffer.alloc(44 + 2 * n); b.write("RIFF", 0); b.writeUInt32LE(36 + 2 * n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(2 * n, 40);
  let p = 44; parts.forEach(x => x.forEach(v => { b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 30000))), p); p += 2; })); fs.writeFileSync(`${out}/${name}.wav`, b); fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(about)); console.log(name, at.toFixed(1), "s", about.map(a => a.bpm || "noise").join(" "));
}
module.exports = { song, rich, up, rng };
