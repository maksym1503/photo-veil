"""Deterministic Club Run-derived photographic layouts. Inputs are authentic Simulator captures.
Run capture-visuals.py once, then this script. No network or AI API calls.
"""
from pathlib import Path
from PIL import Image,ImageOps,ImageDraw,ImageFont,ImageFilter,ImageCms
import json, hashlib, re, subprocess, html, math, struct
ROOT=Path(__file__).resolve().parents[3];H=ROOT/'marketing/threads-growth-engine';C=H/'content/visuals/captures';OUT=H/'public/media/visual-first';REVIEW=H/'public/visual-review';SOURCE=ROOT/'Documentation/Marketing/AppStore/Production/ClubRun/revisions/2026-11-26-reference-reconstruction/source'
_icc=bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes());_icc[24:36]=struct.pack('>6H',2026,1,1,0,0,0);_icc[84:100]=bytes(16);ICC=bytes(_icc)
COPY=json.loads((H/'content/visuals/copy.json').read_text());STATES=['blur','before','pixelate','redact','watermark','metadata'];SCENES=list(COPY);L=Image.Resampling.LANCZOS
OUT.mkdir(parents=True,exist_ok=True);REVIEW.mkdir(parents=True,exist_ok=True)
def sha(b):return hashlib.sha256(b).hexdigest()
def font(n,italic=False):return ImageFont.truetype(str(SOURCE/('Archivo-Italic.ttf' if italic else 'Archivo.ttf')),n)
def fit(im,size):return ImageOps.fit(im.convert('RGB'),size,method=L)
def phone(screen,w):
 im=screen.convert('RGBA');im.thumbnail((w,2200),L);pad=8;card=Image.new('RGBA',(im.width+pad*2,im.height+pad*2),'#090910');card.paste(im,(pad,pad));mask=Image.new('L',card.size);ImageDraw.Draw(mask).rounded_rectangle((0,0,card.width,card.height),radius=48,fill=255);card.putalpha(mask);return card
frames={};log=(H/'.wrangler/visual-simulator/capture.log').read_text()
for match in re.finditer(r'VISUAL_CAPTURE (\S+) ([\d.]+) \(([^)]+)\)',log):frames[match[1]]={'at':float(match[2]),'rect':[float(v.strip()) for v in match[3].split(',')]}
def photo(name):
 screen=Image.open(C/(name+'.png'));r=frames[name]['rect'];scale=screen.width/(402 if screen.width==1206 else screen.width/3)
 return screen.crop(tuple(round(v*scale) for v in (r[0],r[1],r[0]+r[2],r[1]+r[3])))
manifest=[]
for scene in SCENES:
 for i,state in enumerate(STATES):
  name=scene+'-'+state;heading,feature,caption=COPY[scene][i];screen=Image.open(C/(name+'.png'));hero=photo(name if state!='before' else scene+'-blur');before=photo(scene+'-before')
  im=Image.new('RGBA',(1440,1800),'#100b1a');d=ImageDraw.Draw(im);accent='#f44aaf' if SCENES.index(scene)%2==0 else '#24dded'
  if i==0: # Photographic split, true original versus genuine edited canvas.
   im.paste(fit(before,(690,1100)),(20,330));im.paste(fit(hero,(690,1100)),(730,330));d.text((54,1460),'ORIGINAL',font=font(24),fill='white');d.text((766,1460),'VEIL EDITOR',font=font(24),fill=accent)
  elif i==1: # Two real screens, no invented device UI.
   p=phone(Image.open(C/(scene+'-before.png')),580);q=phone(Image.open(C/(scene+'-blur.png')),580);im.alpha_composite(p,(90,300));im.alpha_composite(q,(765,405));d.text((105,1620),'BEFORE',font=font(23),fill='white');d.text((900,1680),'AFTER',font=font(23),fill=accent)
  elif i==2: # Full photographic editor detail with an honest UI inset.
   im.paste(fit(hero,(1440,1800)),(0,0));shade=Image.new('RGBA',im.size,(8,6,16,0));sd=ImageDraw.Draw(shade)
   for y in range(600):sd.line((0,y,1440,y),fill=(8,6,16,int(220*(1-y/600))))
   im=Image.alpha_composite(im,shade);p=phone(screen,475);im.alpha_composite(p,(900,690))
  elif i==3: # Magazine crop plus a large, legible actual tool screen.
   im.paste(fit(hero,(760,1480)),(0,320));p=phone(screen,650);im.alpha_composite(p,(760,330))
  elif i==4: # Watermark-focused diptych: actual mark and its live controls.
   im.paste(fit(hero,(1440,790)),(0,320));p=phone(screen,565);im.alpha_composite(p,(795,480));d=ImageDraw.Draw(im);d.line((72,1190,650,1190),fill=accent,width=4);d.text((72,1245),'YOUR WORDS.\nYOUR COPY.',font=font(52,True),fill='white',spacing=12)
  else: # Metadata is a setting, not a fictional visible image transformation.
   bg=fit(photo(scene+'-before'),(1440,1800)).filter(ImageFilter.GaussianBlur(12));im.paste(bg,(0,0));im=Image.alpha_composite(im,Image.new('RGBA',im.size,(9,7,23,105)));p=phone(screen,625);im.alpha_composite(p,(730,330));d=ImageDraw.Draw(im);d.text((65,690),'THE PHOTO\nIS ONLY\nPART OF IT.',font=font(62,True),fill='white',spacing=16)
  d=ImageDraw.Draw(im);d.text((65,55),'Veil',font=font(39),fill='white');words=heading.split();lines=[];current=''
  for w in words:
   test=(current+' '+w).strip()
   if d.textlength(test,font=font(92,True))>1270:lines.append(current);current=w
   else:current=test
  if current:lines.append(current)
  for row,t in enumerate(lines):d.text((62,122+row*90),t,font=font(92,True),fill=accent if row else 'white',stroke_width=1)
  d.rectangle((0,1745,1440,1800),fill='#100b1a');d.text((62,1760),'DEMO PHOTO  /  ACTUAL VEIL UI',font=font(19),fill='#b5aec8')
  file=OUT/(name+'.jpg');im.convert('RGB').save(file,quality=94,subsampling=0,icc_profile=ICC)
  source=str(C/(name+'.png'));manifest.append({'key':'visual-first/'+file.name,'sha256':sha(file.read_bytes()),'mime':'image/jpeg','bytes':file.stat().st_size,'width':1440,'height':1800,'alt':heading+' Genuine Veil '+feature.replace('_',' ')+' controls on a fictional '+scene+' marketing photograph.','approved':True,'feature_refs':[feature],'sources':[str(Path(source).relative_to(ROOT)),str(Path('marketing/threads-growth-engine/content/visuals/copy.json'))],'source_sha256':sha(Path(source).read_bytes()),'caption':caption,'headline':heading})
# Short real screen recordings from actual interaction timestamps. Never animate screenshots into fake demos.
work=H/'.wrangler/visual-simulator';timing=json.loads((work/'timing.json').read_text())
for scene in ['driver','plate','document']:
 begin=frames[scene+'-before']['at']-timing['record_started']-1;duration=min(12,frames[scene+'-redact']['at']-frames[scene+'-before']['at'])
 file=OUT/(scene+'-demo.mp4');subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-ss',str(max(0,begin)),'-i',str(work/'capture.mov'),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t',str(duration),'-vf','scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=0x100b1a,setsar=1','-r','30','-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-use_editlist','0',str(file)],check=True)
 probe=json.loads(subprocess.check_output(['ffprobe','-v','quiet','-show_format','-show_streams','-of','json',str(file)]));assert 3<=float(probe['format']['duration'])<=30 and file.stat().st_size<=8*1024*1024
 feature='manual_redaction' if scene=='document' else 'plate_redaction' if scene=='plate' else 'face_blur'
 manifest.append({'key':'visual-first/'+file.name,'sha256':sha(file.read_bytes()),'mime':'video/mp4','bytes':file.stat().st_size,'width':720,'height':1280,'alt':'Actual iOS Simulator recording showing original comparison and privacy effect controls in Veil. Fictional '+scene+' photo.','approved':True,'feature_refs':[feature],'sources':['marketing/threads-growth-engine/scripts/capture-visuals.swift',str((C/(scene+'-before.png')).relative_to(ROOT))],'poster':'visual-first/'+scene+'-blur.jpg','caption':{'driver':'A quick look at the real editor: compare the original, then try a different face effect. This is an iOS Simulator recording with a fictional campaign photo.','plate':'A license plate is a small part of a car picture, but an easy detail to leave readable. Here is the actual plate-editing workflow in Veil, using a demo photo.','document':'Manual editing means you choose the area. This short recording shows the real comparison and effect controls on a fictional reservation photo.'}[scene],'headline':'Recorded in Veil','duration_seconds':float(probe['format']['duration'])})
(REVIEW/'assets.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Every qualifying day gets two visuals, plus enough three-visual days to clear70%.
queue=json.loads((H/'.wrangler/visual-audit-current.json').read_text());from datetime import datetime
from zoneinfo import ZoneInfo
posts=[p for p in queue['posts'] if p['status']=='approved' and datetime.fromisoformat(p['scheduled_at'].replace('Z','+00:00')).timestamp()>__import__('time').time()+1800]
days={}
for p in posts:days.setdefault(datetime.fromisoformat(p['scheduled_at'].replace('Z','+00:00')).astimezone(ZoneInfo('America/New_York')).date().isoformat(),[]).append(p)
selected=[]
for day,items in days.items():
 if len(items)<2 or len(items)>3:raise ValueError('This partial day cannot meet two future visuals without changing frequency. Refresh at the next full-day boundary.')
 selected.extend([p for p in items if json.loads(p['media_json'])]);selected.extend([p for p in items if not json.loads(p['media_json'])][:max(0,2-sum(bool(json.loads(p['media_json'])) for p in items))])
for p in posts:
 if len(selected)>=math.ceil(len(posts)*.7):break
 if p not in selected:selected.append(p)
selected.sort(key=lambda p:p['scheduled_at']);assets=[manifest[scene*6+((state+scene)%6)] for state in range(6) for scene in [0,2,1,4,5,3]]
for index,m in zip([5,18,31],manifest[36:]):assets.insert(index,m)
replacements=[]
for i,p in enumerate(selected):
 m=assets[i%len(assets)];text=m['caption'];text+=('\n\nVeil for iPhone: '+p['campaign_link']) if p['campaign_link'] else ''
 rev=sha(json.dumps([p['text'],p['media_json'],p['scheduled_at'],p['campaign_link'],p['account_id']],separators=(',',':'),ensure_ascii=False).encode())
 replacements.append({'target_id':p['id'],'target_revision':rev,'scheduled_at':p['scheduled_at'],'previous_text':p['text'],'text':text,'category':('story' if m['key'].endswith('-before.jpg') else 'product' if m['key'].endswith(('-pixelate.jpg','-watermark.jpg','.mp4')) else 'everyday'),'feature_refs':m['feature_refs'],'media_keys':[m['key']]})
batch={'version':1,'id':'visual-first-'+queue['at'][:10].replace('-',''),'account_id':queue['identity']['id'],'generation':queue.get('generation',0),'created_at':queue['at'],'media':manifest,'replacements':replacements}
(REVIEW/'batch.json').write_text(json.dumps(batch,indent=2,ensure_ascii=False)+'\n')
# A token-free standalone review gallery, with links to the full-resolution media.
css='body{margin:0;background:#100b1a;color:#eeeaf4;font:16px system-ui}header{padding:48px;max-width:1000px}h1{font-size:52px;margin:12px 0}.grid{padding:24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:24px}article{background:#211b2c;border:1px solid #3c3048;border-radius:20px;overflow:hidden}img,video{width:100%;height:auto}section{padding:24px}p{line-height:1.55;white-space:pre-wrap}small{color:#b4a9c5}a{color:#60d7e8}'
items=[]
for m in manifest:
 tag=('<video controls preload="none" poster="../media/'+m.get('poster','')+'" src="../media/'+m['key']+'"></video>') if m['mime']=='video/mp4' else '<a href="../media/'+m['key']+'"><img loading="lazy" src="../media/'+m['key']+'" alt="'+html.escape(m['alt'])+'"></a>'
 targets=[r for r in replacements if m['key'] in r['media_keys']];items.append('<article>'+tag+'<section><small>'+html.escape(m['key'])+'</small><h2>'+html.escape(m['headline'])+'</h2><p>'+html.escape(m['caption'])+'</p><small>'+', '.join(html.escape(r['scheduled_at']) for r in targets)+'</small></section></article>')
(REVIEW/'index.html').write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Veil · Visual review</title><style>'+css+'</style><header><small>VEIL / VISUAL FIRST / OWNER REVIEW</small><h1>Keep the moment.<br>Choose what travels.</h1><p>'+str(len(manifest))+' distinct assets · '+str(len(replacements))+'/'+str(len(posts))+' visual replacements · originals stay operational until exact-gallery approval.</p><p>Real Veil UI, captured in iOS Simulator. Fictional rights-controlled marketing photographs. Images are local deterministic compositions; videos are actual screen recordings. No paid AI APIs.</p></header><main class="grid">'+''.join(items)+'</main>')
# Contact sheet is a review artifact, not a new marketing asset.
contact=Image.new('RGB',(1800,math.ceil(36/6)*420),'#100b1a');d=ImageDraw.Draw(contact)
for i,m in enumerate(manifest[:36]):tile=ImageOps.contain(Image.open(H/'public/media'/m['key']),(288,360),L);x=(i%6)*300;y=(i//6)*420;contact.paste(tile,(x,y));d.text((x+5,y+365),m['key'].split('/')[-1],font=font(15),fill='white')
contact.save(REVIEW/'contact-sheet.jpg',quality=93)
print(json.dumps({'images':36,'videos':3,'distinct_assets':len(manifest),'replacements':len(replacements),'remaining':len(posts),'visual_ratio':len(replacements)/len(posts),'gallery':str(REVIEW/'index.html')}))
