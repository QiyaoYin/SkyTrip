import math


def gcj_shift(lng, phi):
    x, y = lng - 105, phi - 35
    def sin(n):
        return math.sin(n * math.pi)
    wave = (20 * sin(6*x) + 20 * sin(2*x)) * 2/3
    dy = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x)) + wave
    dy += (20*sin(y) + 40*sin(y/3) + 160*sin(y/12) + 320*sin(y/30))*2/3
    dx = 300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x)) + wave
    dx += (20*sin(x) + 40*sin(x/3) + 150*sin(x/12) + 300*sin(x/30))*2/3
    rad = math.radians(phi)
    e = .006693421622965943
    m = 1 - e * math.sin(rad)**2
    return (dx * 180 / (6378245 / math.sqrt(m) * math.cos(rad) * math.pi),
            dy * 180 / (6378245 * (1-e) / m**1.5 * math.pi))


def gcj_to_wgs(lon, lat):
    lng, phi = lon, lat
    for _ in range(4):
        dx, dy = gcj_shift(lng, phi)
        lng, phi = lon - dx, lat - dy
    return lng, phi


def wgs_to_gcj(lon, lat):
    dx, dy = gcj_shift(lon, lat)
    return lon + dx, lat + dy
