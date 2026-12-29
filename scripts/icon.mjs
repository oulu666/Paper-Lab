import fs from 'node:fs'
import {loadImage, createCanvas} from '@napi-rs/canvas'
const svg=fs.readFileSync('public/mark.svg','utf8')
const sizes=[16,24,32,48,64,96,128,256]
const data=[]
for (const size of sizes){
 const cv=createCanvas(size,size)
 const img=await loadImage(Buffer.from(svg.replace('<svg ',`<svg width="${size}" height="${size}" `)))
 cv.getContext('2d').drawImage(img,0,0)
 data.push(cv.toBuffer('image/png'))
}
const ico=Buffer.alloc(6+16*data.length)
ico.writeUInt16LE(1,2)
ico.writeUInt16LE(data.length,4)
let offset=ico.length
data.forEach((d,i)=>{
 const at=6+16*i
 ico[at]=ico[at+1]=sizes[i]%256
 ico.writeUInt16LE(1,at+4)
 ico.writeUInt16LE(32,at+6)
 ico.writeUInt32LE(d.length,at+8)
 ico.writeUInt32LE(offset,at+12)
 offset+=d.length
})
fs.mkdirSync('.work',{recursive:true})
fs.writeFileSync('.work/PaperLab.ico',Buffer.concat([ico,...data]))
fs.writeFileSync('public/icon.png',data.at(-1))
const wordmark=await loadImage(Buffer.from(fs.readFileSync('public/wordmark.svg','utf8').replace('<svg ','<svg width="510" height="108" ')))
const full=createCanvas(680,140),ctx=full.getContext('2d')
ctx.drawImage(await loadImage(data.at(-1)),0,2,136,136)
ctx.drawImage(wordmark,166,21,510,108)
fs.writeFileSync('.work/PaperLab.png',full.toBuffer('image/png'))
if(fs.existsSync('dist'))fs.writeFileSync('dist/icon.png',data.at(-1))
