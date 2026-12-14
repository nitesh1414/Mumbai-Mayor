import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import multer from 'multer';
import sharp from 'sharp';

const root=path.resolve(process.env.UPLOAD_DIR || fileURLToPath(new URL('./uploads',import.meta.url)));
fs.mkdirSync(root,{recursive:true});
export const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:5}}).array('images',5);
export async function storeImages(files,kind) {
  if(!files?.length) throw Object.assign(new Error('Select at least one image.'),{status:400});
  const images=[];
  // Validate all files before writing any; trust signatures, not client-provided names or MIME types.
  for(const f of files){
    const b=f.buffer;
    const jpeg=b.length>3 && b[0]===0xff && b[1]===0xd8 && b[2]===0xff;
    const png=b.length>8 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    if(!jpeg && !png) throw Object.assign(new Error('Only JPEG and PNG images are supported.'),{status:400});
    let buffer;try{const image=sharp(b,{limitInputPixels:20_000_000,failOn:'error'}).rotate();buffer=await (jpeg?image.jpeg({quality:85}):image.png()).toBuffer()}catch{throw Object.assign(new Error('Image is invalid or too large.'),{status:400})};images.push({id:crypto.randomBytes(16).toString('hex'),kind,mime:jpeg?'image/jpeg':'image/png',extension:jpeg?'jpg':'png',buffer});
  }
  const written=[];
  try {for(const image of images){const filePath=path.join(root,`${image.id}.${image.extension}`);fs.writeFileSync(filePath,image.buffer,{flag:'wx',mode:0o600});written.push(filePath);delete image.buffer;}}
  catch(e){for(const filePath of written)fs.rmSync(filePath,{force:true});throw e}
  return images;
}
export function imagePath(image){return path.join(root,`${image.id}.${image.extension}`)}
