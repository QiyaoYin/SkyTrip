"""Draw original geometric weather icons as transparent PNGs; stdlib only.

Run: python3 scripts/generate-weather-icons.py
64px assets render at 32px in the native map. No remote image dependency.
"""
import math
import pathlib
import struct
import zlib

SIZE, SCALE = 64, 3


class Canvas:
    def __init__(self):
        self.size = SIZE * SCALE
        self.pixels = bytearray(self.size * self.size * 4)

    def shape(self, bounds, inside, color):
        x0, y0, x1, y1 = bounds
        for y in range(max(0, int(y0*SCALE)), min(self.size, math.ceil(y1*SCALE))):
            for x in range(max(0, int(x0*SCALE)), min(self.size, math.ceil(x1*SCALE))):
                if inside((x+.5)/SCALE, (y+.5)/SCALE):
                    pos = (y*self.size+x)*4
                    self.pixels[pos:pos+4] = bytes((*color, 255))

    def circle(self, x, y, radius, color):
        self.shape((x-radius, y-radius, x+radius, y+radius), lambda px, py: (px-x)**2+(py-y)**2 <= radius**2, color)

    def line(self, a, b, color, width=3):
        ax, ay = a
        bx, by = b
        dx, dy = bx-ax, by-ay
        length = dx*dx+dy*dy
        r = width/2
        def inside(x, y):
            t = max(0, min(1, ((x-ax)*dx+(y-ay)*dy)/length)) if length else 0
            return (x-ax-t*dx)**2+(y-ay-t*dy)**2 <= r*r
        self.shape((min(ax,bx)-r, min(ay,by)-r, max(ax,bx)+r, max(ay,by)+r), inside, color)

    def polygon(self, points, color):
        xs, ys = zip(*points)
        def inside(x, y):
            hit = False
            for a, b in zip(points, points[1:]+points[:1]):
                if (a[1] > y) != (b[1] > y) and x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:
                    hit = not hit
            return hit
        self.shape((min(xs), min(ys), max(xs), max(ys)), inside, color)

    def save(self, path):
        raw = bytearray()
        for y in range(SIZE):
            raw.append(0)
            for x in range(SIZE):
                samples = [self.pixels[((y*SCALE+sy)*self.size+x*SCALE+sx)*4:((y*SCALE+sy)*self.size+x*SCALE+sx)*4+4]
                           for sy in range(SCALE) for sx in range(SCALE)]
                painted = [sample for sample in samples if sample[3]]
                raw.extend([round(sum(p[c] for p in painted)/len(painted)) for c in range(3)] if painted else [0, 0, 0])
                raw.append(round(len(painted)*255/(SCALE*SCALE)))
        def chunk(kind, data):
            return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
        path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',SIZE,SIZE,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))


GOLD, BLUE, GRAY = (237, 164, 34), (78, 151, 211), (129, 145, 160)


def sun(c, x=32, y=29, radius=11):
    for i in range(8):
        a = i*math.pi/4
        c.line((x+math.cos(a)*(radius+5), y+math.sin(a)*(radius+5)),
               (x+math.cos(a)*(radius+10), y+math.sin(a)*(radius+10)), GOLD, 2.5)
    c.circle(x, y, radius+1, GOLD)
    c.circle(x, y, radius-1, (255, 209, 93))


def cloud(c, dark=False):
    edge = (116, 136, 154) if dark else (149, 167, 183)
    fill = (180, 195, 208) if dark else (220, 230, 239)
    for x,y,r in [(18,32,10),(29,24,13),(43,29,11),(48,35,8)]:
        c.circle(x,y,r+1,edge)
    c.polygon([(18,31),(49,31),(49,43),(18,43)],edge)
    for x,y,r in [(18,32,9),(29,24,12),(43,29,10),(48,35,7)]:
        c.circle(x,y,r,fill)
    c.polygon([(18,29),(48,29),(48,41),(18,41)],fill)


def snowflake(c, x, y, radius=4):
    for i in range(3):
        a = i*math.pi/3
        c.line((x-radius*math.cos(a),y-radius*math.sin(a)), (x+radius*math.cos(a),y+radius*math.sin(a)),BLUE,1.6)


def make(name):
    c=Canvas()
    if name=='sunny': sun(c)
    elif name=='partly-cloudy': sun(c,22,21,8); cloud(c)
    elif name=='cloudy': cloud(c,True)
    elif name=='fog':
        cloud(c)
        for y,x0,x1 in [(47,10,49),(53,16,55),(59,10,43)]: c.line((x0,y),(x1,y),GRAY,2.7)
    elif name in {'drizzle','rain','sleet','snow','thunderstorm','hail'}:
        cloud(c, name in {'thunderstorm','hail','rain'})
        if name=='drizzle':
            for x in [19,32,45]:
                c.circle(x,49,1.8,BLUE); c.circle(x-2,57,1.8,BLUE)
        elif name=='rain':
            for x in [20,33,46]: c.line((x,47),(x-4,58),BLUE,3)
        elif name=='snow':
            for x,y in [(18,53),(33,54),(48,53)]: snowflake(c,x,y)
        elif name=='sleet':
            c.line((20,47),(17,58),BLUE,3)
            snowflake(c,34,53); c.line((48,47),(45,58),BLUE,3)
        else:
            c.polygon([(31,41),(42,41),(33,51),(39,51),(24,63),(28,53),(22,53)],GOLD)
            if name=='hail':
                for x,y in [(14,50),(49,50),(46,58)]: c.circle(x,y,2.5,BLUE)
    else:
        c.circle(32,30,19,(225,231,236)); c.circle(32,30,16,(248,250,252))
        if name=='loading':
            c.line((32,19),(32,30),GRAY,3); c.line((32,30),(41,35),GRAY,3)
        else:
            points=[(26,24),(27,20),(32,18),(37,20),(39,25),(36,29),(32,32),(32,36)]
            for a,b in zip(points,points[1:]): c.line(a,b,GRAY,3)
            c.circle(32,42,1.9,GRAY)
    return c


target=pathlib.Path(__file__).resolve().parents[1]/'src/static/weather'
target.mkdir(parents=True,exist_ok=True)
for name in ['sunny','partly-cloudy','cloudy','fog','drizzle','rain','sleet','snow','thunderstorm','hail','loading','unknown']:
    make(name).save(target/f'{name}.png')
print(f'Generated 12 transparent weather icons in {target}')
