import sys
from PIL import Image
label=sys.argv[1]; ids=['hero','ru70','projects','contacts']
bg={'hero':(40,70,130),'ru70':(35,60,115),'projects':(12,20,38),'contacts':(22,32,52)}
W=600;H=400;sheet=Image.new('RGB',(W*2,H*2))
for i,s in enumerate(ids):
    im=Image.open(f'out/{label}-{s}.png').convert('RGBA'); b=Image.new('RGBA',im.size,bg[s]+(255,)); b.alpha_composite(im)
    sheet.paste(b.convert('RGB'),((i%2)*W,(i//2)*H))
    px=[p for p in im.getdata() if p[3]>250]; px.sort(key=lambda p:p[0]+p[1]+p[2])
    n=len(px); q=lambda f: px[int(f*(n-1))][:3]
    print(s,'median',q(.5),'p90',q(.9),'p99',q(.99))
sheet.save(f'out/{label}-sheet.png')
