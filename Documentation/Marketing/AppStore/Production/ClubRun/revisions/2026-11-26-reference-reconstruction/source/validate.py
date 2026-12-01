"""Verify deliverable geometry, color profiles, exact master crops and source provenance."""
from pathlib import Path
import hashlib, json
from PIL import Image, ImageChops, ImageCms
R=Path(__file__).resolve().parent.parent
p=Image.open(R/'panorama.png');p.load()
assert p.size==(6600,2868) and p.mode=='RGB'
assert 'sRGB' in ImageCms.getProfileDescription(ImageCms.ImageCmsProfile(__import__('io').BytesIO(p.info['icc_profile'])))
report={'master':{'size':p.size,'mode':p.mode,'profile':'sRGB'},'panels':[],'capture_dimensions':{},'joins':'All five panels are exact crops of one continuous master; four crop boundaries verified.'}
for i,f in enumerate(sorted((R/'en-US').glob('*.png'))):
 im=Image.open(f);im.load();assert im.size==(1320,2868) and im.mode=='RGB'
 assert im.info['icc_profile']==p.info['icc_profile']
 assert ImageChops.difference(im,p.crop((i*1320,0,(i+1)*1320,2868))).getbbox() is None
 report['panels'].append({'file':str(f.relative_to(R)),'size':im.size,'exact_master_crop':True,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()})
assert len(report['panels'])==5
for f in (R/'captures').glob('club-*.png'):
 im=Image.open(f);assert im.size==(1206,2622);report['capture_dimensions'][f.name]=im.size
assert len(report['capture_dimensions'])==5
for f in [R/'storefront.html',R/'reference-versus-final.png',R/'storefront.png',R/'source/layout.json',R/'source/render.py']:assert f.exists()
(R/'validation.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
