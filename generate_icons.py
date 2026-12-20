import struct,zlib

def png(path,size,maskable=False):
    raw=bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            cx=x-size/2;cy=y-size/2
            r=max(0,min(size-1,int(((x+y)%40)*0)))
            bg=(18,48,74,255)
            # white floor-plan frame and cyan route
            color=bg
            inset=max(size//10,28)
            if inset<=x<=size-inset and (y in (inset,size-inset) or x in (inset,size-inset)):
                color=(255,255,255,255)
            # simple route
            on1=abs(y-(size*.75))<size*.035 and size*.19<x<size*.38
            on2=abs(x-size*.38)<size*.035 and size*.38<y<size*.75
            on3=abs(y-(size*.38))<size*.035 and size*.38<x<size*.69
            on4=abs(y-(size*.38-(x-size*.69)*.7))<size*.025 and size*.69<x<size*.84
            if on1 or on2 or on3 or on4: color=(69,184,232,255)
            raw.extend(color)
    def chunk(t,d):
        return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    data=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(bytes(raw),9))+chunk(b'IEND',b'')
    open(path,'wb').write(data)

from pathlib import Path
d=Path(__file__).parent/'icons';d.mkdir(exist_ok=True)
png(d/'icon-192.png',192);png(d/'icon-512.png',512);png(d/'icon-maskable-512.png',512,True);png(d/'apple-touch-icon-180.png',180)
