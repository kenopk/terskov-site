"""Склейка макета диска: до (диск в проходе 0,35) | после (проход без диска + спрайт в полном разрешении)."""
import json, math
from PIL import Image
def bg(tag):
    d=json.load(open(f'out/sun-bg-{tag}.json')); im=Image.new('RGB',(d['w'],d['h']))
    im.putdata([tuple(p) for p in d['px']]); s=1/d['scale']
    up=im.resize((round(d['w']*s),round(d['h']*s)),Image.BILINEAR)
    return up, d
sp=json.load(open('out/sun-sprite.json')); box=sp['box']; at=sp['at']; look=sp['look']
def crop(up,d):
    s=1/d['scale']; ox=box['x0']-d['x0']*s; oy=box['y0']-d['y0']*s
    return up.crop((round(ox),round(oy),round(ox)+box['w'],round(oy)+box['h']))
before=crop(*bg('disc')); after=crop(*bg('nodisc')).convert('RGBA')
r=at['r']; H=r*7; cx=at['x']-box['x0']; cy=at['y']-box['y0']; c=[round(v*255) for v in look['rgb']]
halo=[(0.9*r,.55),(1.6*r,.26),(3*r,.09),(5*r,.025),(H,0)]
def ha(d):
    if d<=halo[0][0]: return halo[0][1]
    for (d0,a0),(d1,a1) in zip(halo,halo[1:]):
        if d<=d1: return a0+(a1-a0)*(d-d0)/(d1-d0)
    return 0
ss=4; ov=Image.new('RGBA',(box['w']*ss,box['h']*ss),(0,0,0,0)); pix=ov.load()
for y in range(box['h']*ss):
    for x in range(box['w']*ss):
        d=math.hypot((x+.5)/ss-cx,(y+.5)/ss-cy)
        disc=max(0,min(1,(r+.75-d)/1.5)); a=disc+(1-disc)*ha(d)
        pix[x,y]=(*c,round(a*255*look['alpha']))
ov=ov.resize((box['w'],box['h']),Image.LANCZOS); after.alpha_composite(ov)
sheet=Image.new('RGB',(box['w']*2+8,box['h']),(255,255,255)); sheet.paste(before,(0,0)); sheet.paste(after.convert('RGB'),(box['w']+8,0))
sheet=sheet.resize((sheet.width*3,sheet.height*3),Image.NEAREST); sheet.save('out/sun-before-after.png')
