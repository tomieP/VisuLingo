/** Validate and resize an avatar before sending it to the profile API. */
export async function prepareAvatar(file: File): Promise<string> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.');
  if (file.size > 5*1024*1024) throw new Error('Ảnh đại diện tối đa 5MB.');
  const url=URL.createObjectURL(file);
  try {
    const image=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Không đọc được ảnh.'));img.src=url;
    });
    const scale=Math.min(1,320/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');if(!context)throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
    context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',0.85);
  } finally { URL.revokeObjectURL(url); }
}
