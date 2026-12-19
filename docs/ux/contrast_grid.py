import sys
from PIL import Image
import numpy as np
im=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float)/255
def lin(c): return np.where(c<=0.04045,c/12.92,((c+0.055)/1.055)**2.4)
L=0.2126*lin(im[...,0])+0.7152*lin(im[...,1])+0.0722*lin(im[...,2])
s=120
print("dark ink #0e1116: min contrast per 120px cell (p2 of L); white: min contrast (p98)")
for y in range(0,1080,s):
    row=[];roww=[]
    for x in range(0,1920,s):
        z=L[y:y+s,x:x+s]
        lo=np.percentile(z,2); hi=np.percentile(z,98)
        row.append(f"{(lo+0.05)/(0.0055+0.05):4.1f}")
        roww.append(f"{1.05/(hi+0.05):4.1f}")
    print(f"y{y:4d} D:"+" ".join(row))
print()
for y in range(0,1080,s):
    roww=[]
    for x in range(0,1920,s):
        z=L[y:y+s,x:x+s]; hi=np.percentile(z,98)
        roww.append(f"{1.05/(hi+0.05):4.1f}")
    print(f"y{y:4d} W:"+" ".join(roww))
