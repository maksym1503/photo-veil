"""Original educational SVG artwork; render locally with installed Chrome. No AI/provider calls."""
from pathlib import Path
import subprocess, tempfile, hashlib, json
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public/media'; OUT.mkdir(exist_ok=True)
SOURCE=ROOT/'content/artwork';SOURCE.mkdir(exist_ok=True)
CARDS=[
('two-layer-check','01 / THE TWO-LAYER CHECK',['A picture has','more than','one layer.'],'What you see. What the file carries.','VISIBLE DETAILS','Faces · plates · labels · screens','FILE METADATA','Location · camera details · dates','Review the image and the metadata separately.'),
('export-check','02 / BEFORE YOU SHARE',['The final copy','deserves a','final look.'],'A small check. A more intentional share.','OPEN THE EXPORT','Review the copy you are actually sending.','ZOOM IN','Check each covered detail and its edges.','Detection can miss details. Your review matters.'),
('watermark-boundary','03 / THE WATERMARK CHECK',['A label.','Not a lock.'],'Make the purpose of your image clear.','A WATERMARK CAN','Say Draft, Sample, or show your name.','A WATERMARK CANNOT','Guarantee ownership or prevent copying.','Choose words you are comfortable making visible.'),
('location-check','04 / THE LOCATION CHECK',['Your photo','can carry','a place.'],'Look inside the image. Then check the file.','IN THE PICTURE','Street signs · house numbers · landmarks','IN THE FILE','Embedded location metadata, if present','Removing metadata does not hide a visible address.')]
records=[]
for slug,kicker,lines,sub,a,b,c,d,foot in CARDS:
    title=''.join(f'<text x="86" y="{220+i*106}" font-size="98" font-weight="500" letter-spacing="-5">{line}</text>' for i,line in enumerate(lines))
    svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#eff3e9"/><circle cx="1065" cy="40" r="225" fill="#e2eadb"/><path d="M906 75L960 129L1014 75" fill="none" stroke="#6c8c69" stroke-width="3"/><g fill="#203c2e" font-family="Arial, sans-serif"><text x="86" y="93" font-size="18" letter-spacing="3">VEIL / SHARING NOTES</text><text x="86" y="145" font-size="16" letter-spacing="2" fill="#728369">{kicker}</text>{title}<text x="90" y="500" font-size="26" fill="#697c62">{sub}</text><rect x="86" y="553" width="908" height="158" rx="16" fill="#fff"/><circle cx="126" cy="600" r="7" fill="#91a87e"/><text x="150" y="606" font-size="17" letter-spacing="2">{a}</text><text x="121" y="661" font-size="27" fill="#62745e">{b}</text><rect x="86" y="731" width="908" height="158" rx="16" fill="#e2eadb"/><circle cx="126" cy="778" r="7" fill="#5a7d56"/><text x="150" y="784" font-size="17" letter-spacing="2">{c}</text><text x="121" y="839" font-size="27" fill="#62745e">{d}</text><line x1="86" x2="994" y1="945" y2="945" stroke="#ccd8c2"/><text x="86" y="995" font-size="21" fill="#697c62">{foot}</text><text x="986" y="1041" text-anchor="end" font-size="19" font-style="italic">veil</text></g></svg>'''
    (SOURCE/f'{slug}.svg').write_text(svg)
    html=SOURCE/f'{slug}.html';html.write_text('<!doctype html><html><head><style>*{margin:0}body{width:1080px;height:1080px;overflow:hidden}</style></head><body>'+svg+'</body></html>')
    with tempfile.TemporaryDirectory(prefix='veil-media-chrome-') as profile:
        subprocess.run(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','--headless','--no-sandbox','--disable-gpu','--hide-scrollbars','--no-pdf-header-footer','--force-device-scale-factor=1','--window-size=1080,1080',f'--user-data-dir={profile}',f'--screenshot={OUT/slug}.png',html.as_uri()],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    html.unlink()
    p=OUT/f'{slug}.png';im=Image.open(p).convert('RGB');im.save(p,optimize=True)
    records.append(dict(key=p.name,source=f'content/artwork/{slug}.svg',kind='original code-rendered educational artwork',renderer='Installed Google Chrome headless; RGB PNG normalized with Pillow',sha256=hashlib.sha256(p.read_bytes()).hexdigest(),approved=True,approval_scope='Editorial seed only; publication requires exact-content approval'))
BASE=ROOT.parents[1]/'Documentation/Marketing/AppStore/Production/ClubRun/revisions/2026-11-26-reference-reconstruction/en-US'
for src,name in [('01-blur-the-face.png','club-run-face.png'),('02-hide-the-plate.png','club-run-plate.png')]:
    source=BASE/src;target=OUT/name
    im=Image.open(source).convert('RGB');im.resize((660,1434),Image.Resampling.LANCZOS).save(target,optimize=True)
    records.append(dict(key=name,source=str(source.relative_to(ROOT.parents[1])),source_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),kind='Proportional resize of owner-approved genuine product artwork',transformation='1320×2868 to 660×1434 using Lanczos; no added or invented UI',sha256=hashlib.sha256(target.read_bytes()).hexdigest(),approved=True,approval_reference='Documentation/Marketing/AppStore/Production/ClubRun/APPROVAL.md',photography='Staged synthetic campaign photography; not a customer or endorsement'))
(ROOT/'content/media-provenance.json').write_text(json.dumps(records,indent=2)+'\n')
print('Rendered four original educational cards and resized two approved Club Run panels.')
