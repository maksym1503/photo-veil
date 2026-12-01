"""Editable Club Run reconstruction. Pillow + numpy. Run python3 source/render.py."""
from pathlib import Path
import json, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageCms, ImageFilter, ImageChops, ImageOps
S=Path(__file__).resolve().parent; R=S.parent
L=Image.Resampling.LANCZOS
ICC=ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
NAMES=["01-blur-the-face","02-hide-the-plate","03-add-a-watermark","04-remove-location-data","05-review-then-share"]
def save(im,p): im.convert("RGB").save(p,icc_profile=ICC,compress_level=6)
def font(size,weight=760,italic=True):
 f=ImageFont.truetype(str(S/("Archivo-Italic.ttf" if italic else "Archivo.ttf")),size);f.set_variation_by_axes([weight,95]);return f
def title(im,lines,x,y,width):
 for text,size,col in lines:
  f=font(size)
  while f.getlength(text)>width: size-=1;f=font(size)
  box=f.getbbox(text); tile=Image.new("RGBA",(width+150,size*2));d=ImageDraw.Draw(tile)
  d.text((30-box[0],20-box[1]),text,font=f,fill=(0,0,0,150),stroke_width=5)
  shadow=tile.filter(ImageFilter.GaussianBlur(13));im.alpha_composite(shadow,(x-30,y-14))
  tile=Image.new("RGBA",tile.size);ImageDraw.Draw(tile).text((30-box[0],20-box[1]),text,font=f,fill=col)
  im.alpha_composite(tile,(x-30,y-20));y+=round(size*.94)
def device(name,width):
 prepared=S/"phones"/(name+".png")
 if prepared.exists(): return Image.open(prepared).convert("RGBA").resize((width,round(width*2760/1350)),L)
 hw=Image.open(S/"iphone-17-pro-silver.png").convert("RGBA");sc=Image.open(R/"captures"/(name+".png")).convert("RGB")
 assert sc.size==(1206,2622),sc.size
 closed=hw.getchannel("A").point(lambda x:255 if x>=64 else 0);ImageDraw.floodfill(closed,(0,0),100)
 inside=closed.point(lambda x:0 if x==100 else 255)
 bg=Image.new("RGBA",hw.size);bg.paste(sc,(72,69));bg.putalpha(ImageChops.multiply(bg.getchannel("A"),inside));bg.alpha_composite(hw)
 return bg.resize((width,round(width*2760/1350)),L)
def render():
 layout=json.loads((S/"layout.json").read_text());scene=Image.open(S/"environment-4x.png").convert("RGB");master=ImageOps.fit(scene,(6600,2868),method=L).convert("RGBA")
 # A genuine native edited photo is registered back over the source crop for the hero.
 assert (S/"hero-native.png").exists(), "A genuine native face render is required"
 if (S/"hero-native.png").exists():
  patch=Image.open(S/"hero-native.png").convert("RGBA");xy=layout["hero_patch"];patch=patch.resize((xy[2]-xy[0],xy[3]-xy[1]),L)
  master.alpha_composite(patch,(xy[0],xy[1]))
 # Broad optical exposure falloff behind headlines: no independent strips or boxes.
 for x,y,rx,ry,opacity in [(590,230,850,500,.48),(1970,240,780,500,.52),(3300,2490,850,430,.62),(4620,2490,850,430,.62),(5950,240,800,520,.55)]:
  x0=max(0,x-rx);x1=min(6600,x+rx);y0=max(0,y-ry);y1=min(2868,y+ry)
  yy,xx=np.ogrid[y0:y1,x0:x1];v=np.clip(1-((xx-x)/rx)**2-((yy-y)/ry)**2,0,1);v=v*v*(3-2*v)
  layer=Image.new("RGBA",(x1-x0,y1-y0),(7,5,18,0));layer.putalpha(Image.fromarray((v*opacity*255).astype("uint8")));master.alpha_composite(layer,(x0,y0))
 for spec in layout["devices"]:
  item=device(spec["capture"],spec["width"])
  # Rigid rotation preserves exact screenshot aspect and Apple bezel geometry.
  item=item.rotate(spec["rotation"],Image.Resampling.BICUBIC,expand=True)
  pad=90;sh=Image.new("RGBA",(item.width+pad*2,item.height+pad*2));a=Image.new("L",sh.size);a.paste(item.getchannel("A"),(pad,pad));a=a.filter(ImageFilter.GaussianBlur(42)).point(lambda v:round(v*.66));sh.putalpha(a)
  master.alpha_composite(sh,(spec["x"]-pad+15,spec["y"]-pad+30));master.alpha_composite(item,(spec["x"],spec["y"]))
 for t in layout["titles"]:title(master,t["lines"],t["x"],t["y"],t["width"])
 (R/"en-US").mkdir(exist_ok=True);save(master,R/"panorama.png")
 for i,n in enumerate(NAMES):save(master.crop((i*1320,0,(i+1)*1320,2868)),R/"en-US"/(n+".png"))
 # 220px storefront cards and a larger individual review proof.
 store=Image.new("RGB",(1148,478),"#101015")
 for i,n in enumerate(NAMES):store.paste(master.crop((i*1320,0,(i+1)*1320,2868)).resize((220,478),L).convert("RGB"),(i*232,0))
 save(store,R/"storefront.png");save(master.resize((1650,717),L),R/"panorama-preview.png")
 ref=Image.open(S/"approved-reference.png").convert("RGB");ref.thumbnail((1650,717),L)
 compare=Image.new("RGB",(3340,817),"#111118");d=ImageDraw.Draw(compare);f=font(24,550,False)
 d.text((20,15),"APPROVED REFERENCE",font=f,fill="white");compare.paste(ref,(0,70+(717-ref.height)//2))
 d.text((1710,15),"RECONSTRUCTION · 6600 × 2868 master",font=f,fill="white")
 compare.paste(master.resize((1650,717),L).convert("RGB"),(1690,70));save(compare,R/"reference-versus-final.png")

if __name__=="__main__":render()
