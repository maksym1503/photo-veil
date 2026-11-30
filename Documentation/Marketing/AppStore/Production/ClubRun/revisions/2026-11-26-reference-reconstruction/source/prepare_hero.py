"""Register only the genuine face selection from the native screenshot onto the panorama."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter
S=Path(__file__).resolve().parent
# Native photoRegions frame: (7.333333,116,387.2,484) points, capture scale 3.
im=Image.open(S.parent/'captures/club-01-face.png').convert('RGBA')
im=im.crop((22,348,1184,1800)).resize((960,1200),Image.Resampling.LANCZOS)
# Feather outside the native blurred face and genuine selection handles, preserving their pixels.
m=Image.new('L',im.size)
ImageDraw.Draw(m).rounded_rectangle((180,192,640,688),radius=72,fill=255)
im.putalpha(m.filter(ImageFilter.GaussianBlur(24)))
im.save(S/'hero-native.png')
