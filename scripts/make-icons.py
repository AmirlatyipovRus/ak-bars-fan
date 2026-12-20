"""Generate original puck app icons. Pillow needed only for a redesign."""
from pathlib import Path
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parents[1]
def write(name,size,scale):
    n=1024
    im=Image.new("RGB",(n,n),"#153f32")
    mark=Image.new("RGBA",(n,n))
    d=ImageDraw.Draw(mark)
    ice="#e7edcc"; forest="#153f32"; red="#e16455"
    def pts(a):return [(round(512+(x-512)*scale),round(512+(y-512)*scale)) for x,y in a]
    def box(a):return [pts(a[:1])[0],pts(a[1:])[0]]
    d.polygon(pts([(100,475),(520,428),(472,480),(70,512)]),fill=ice)
    d.polygon(pts([(125,553),(475,510),(444,550),(100,587)]),fill=red)
    d.rectangle(box([(405,465),(863,581)]),fill=ice)
    d.ellipse(box([(405,524),(863,650)]),fill=ice)
    d.ellipse(box([(405,400),(863,525)]),fill=ice)
    d.ellipse(box([(455,428),(810,487)]),fill=forest)
    mark=mark.rotate(24,resample=Image.Resampling.BICUBIC)
    im.paste(mark,(0,0),mark)
    im.resize((size,size),Image.Resampling.LANCZOS).save(ROOT/'icons'/name,optimize=True)
for path,size,scale in [('apple-touch-icon.png',180,1),('icon-192.png',192,1),('icon-512.png',512,1),('maskable-512.png',512,.83)]:
    write(path,size,scale)
