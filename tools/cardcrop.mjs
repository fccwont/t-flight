// node tools/cardcrop.mjs (from the project root), after tools/loadart.mjs
// aircraft cards: tight 16:9 crops of the in-game photos (assets/ui/load/<id>.jpg); centre / width in 1/400 of the image width
import {createRequire} from 'module';const s=createRequire(new URL('./gltf/x.js', import.meta.url))('sharp');
const C={a320:[183,106,215],a380:[186,104,230],a400:[225,102,205],an225:[190,108,215],b2:[222,114,250],b737:[196,100,220],b744:[190,102,205],b779:[193,106,215],b77f:[192,106,215],c17:[222,106,205],c172:[180,120,330],concorde:[242,110,195],f117:[192,118,185],f22:[172,108,265],lj35:[205,113,225],sr71:[198,108,195]};
for(const [k,[x,y,w]] of Object.entries(C)){const f=`assets/ui/load/${k}.jpg`,W=(await s(f).metadata()).width,q=W/400,cw=Math.round(w*q),ch=Math.round(cw*9/16),H=Math.round(W*9/16);
const l=Math.max(0,Math.min(W-cw,Math.round(x*q-cw/2))),t=Math.max(0,Math.min(H-ch,Math.round(y*q-ch/2)));
await s(f).extract({left:l,top:t,width:cw,height:ch}).resize(640,360).jpeg({quality:84,mozjpeg:true}).toFile(`assets/ui/cards/${k}.jpg`);}
