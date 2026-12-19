import sys
from PIL import Image
import numpy as np
im=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float)/255
def lin(c): return np.where(c<=0.04045,c/12.92,((c+0.055)/1.055)**2.4)
L=0.2126*lin(im[...,0])+0.7152*lin(im[...,1])+0.0722*lin(im[...,2])
# zones in source px for checking proposed text areas, p2 for dark ink #0e1116 and #000
def rep(n,x0,x1,y0,y1):
    z=L[y0:y1,x0:x1]; lo=np.percentile(z,2); hi=np.percentile(z,98)
    print(f"{n}: dark#0e1116 {(lo+0.05)/0.0555:.2f}  black {(lo+0.05)/0.05:.2f}  white {1.05/(hi+0.05):.2f}")
rep("Hero name block x60-860 y100-420",60,860,100,420)
rep("Left column x60-860 y60-470",60,860,60,470)
rep("Top header left x40-600 y10-70",40,600,10,70)
rep("Top header right x1300-1880 y10-70",1300,1880,10,70)
rep("Right sky x1150-1880 y40-360",1150,1880,40,360)
rep("Bottom-left caption x40-900 y1000-1070",40,900,1000,1070)
rep("Mobile crop (30%) x426-925 y120-470",426,925,120,470)
rep("Mobile crop (30%) x426-925 y0-120",426,925,0,120)
rep("Tablet crop(30%) x333-1143 y100-470",333,1143,100,470)
