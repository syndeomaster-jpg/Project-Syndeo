"""Genera los SVG de la identidad de Syndeo (símbolo, logotipo, imagotipos, icono de app)."""
import os, math

OUT = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT, exist_ok=True)

INDIGO, LILA, ORQ, ROSA, TINTA, NIEBLA = '#6C7FF2', '#9B6FF0', '#D06FD9', '#F27AA8', '#2B2652', '#F2F0FB'

# ---------------------------------------------------------------- símbolo
# Rejilla 64×64. Dos arcos de radio 12 (centros 32,20 y 32,44) con trazo 11:
# arriba = rosa (compras) → lila; abajo = lila → índigo (ventas).
SW = 9
# Los arcos se detienen antes del centro y dejan un corte en diagonal: dos piezas que se encuentran.
CORTE = 27.5 * math.pi / 180
ARCO_SUP = f'M44 20A12 12 0 1 0 {32 + 12 * math.cos(math.pi / 2 + CORTE):.2f} {20 + 12 * math.sin(math.pi / 2 + CORTE):.2f}'
ARCO_INF = f'M{32 + 12 * math.cos(-math.pi / 2 + CORTE):.2f} {44 + 12 * math.sin(-math.pi / 2 + CORTE):.2f}A12 12 0 1 1 20 44'


def defs_simbolo(p):
    return (
        f'<linearGradient id="{p}a" gradientUnits="userSpaceOnUse" x1="46" y1="10" x2="30" y2="34">'
        f'<stop offset="0" stop-color="{ROSA}"/><stop offset=".55" stop-color="{ORQ}"/><stop offset="1" stop-color="{LILA}"/></linearGradient>'
        f'<linearGradient id="{p}b" gradientUnits="userSpaceOnUse" x1="34" y1="30" x2="18" y2="56">'
        f'<stop offset="0" stop-color="{LILA}"/><stop offset="1" stop-color="{INDIGO}"/></linearGradient>'
    )


def simbolo(p, color=None, color2=None, tx=0, ty=0, s=1.0):
    ca = color or f'url(#{p}a)'
    cb = (color2 or color) or f'url(#{p}b)'
    return (
        f'<g transform="translate({tx} {ty}) scale({s})" fill="none" stroke-width="{SW}" stroke-linecap="round">'
        f'<path d="{ARCO_INF}" stroke="{cb}"/>'
        f'<path d="{ARCO_SUP}" stroke="{ca}"/></g>'
    )


# ---------------------------------------------------------------- logotipo
# Minúsculas monolínea. Línea de base 58, altura x 34 (ejes), ascendente 14,
# trazo 6.5, curvas de radio 12; la «s» repite el símbolo a escala.
LW = 6.5
G = 13.5  # separación entre ejes de letras


def letra_s(x):  # ancho 15
    c = x + 7.5
    return f'M{c+7.5} 40A7.5 6 0 1 0 {c} 46A7.5 6 0 1 1 {c-7.5} 52', 15


def letra_y(x):  # ancho 24
    r = x + 24
    a = 135 * math.pi / 180
    ex, ey = x + 12 + 12 * math.cos(a), 62 + 12 * math.sin(a)
    return (f'M{x} 34V44A12 12 0 0 0 {r} 44'
            f'M{r} 34V62A12 12 0 0 1 {ex:.2f} {ey:.2f}'), 24


def letra_n(x):
    return f'M{x} 58V46A12 12 0 0 1 {x+24} 46V58M{x} 34V46', 24


def letra_d(x):
    c = x + 12
    return f'M{c} 34A12 12 0 1 0 {c} 58A12 12 0 1 0 {c} 34M{x+24} 14V58', 24


def letra_e(x):
    c = x + 12
    a = 40 * math.pi / 180
    ex, ey = c + 12 * math.cos(a), 46 + 12 * math.sin(a)
    return f'M{x} 46H{x+24}A12 12 0 1 0 {ex:.2f} {ey:.2f}', 24


def letra_o(x):
    c = x + 12
    return f'M{c} 34A12 12 0 1 0 {c} 58A12 12 0 1 0 {c} 34', 24


def logotipo_path():
    x = LW / 2
    partes = []
    for f in (letra_s, letra_y, letra_n, letra_d, letra_e, letra_o):
        d, w = f(x)
        partes.append(d)
        x += w + G
    ancho = x - G + LW / 2
    return ' '.join(partes), ancho


LOGO_D, LOGO_W = logotipo_path()
LOGO_TOP, LOGO_BOTTOM = 14 - LW / 2, 72.5 + LW / 2  # ascendente / descendente de la «y»


def logotipo(color, tx=0, ty=0, s=1.0):
    return (f'<g transform="translate({tx} {ty}) scale({s})"><path d="{LOGO_D}" fill="none" stroke="{color}" '
            f'stroke-width="{LW}" stroke-linecap="round" stroke-linejoin="round"/></g>')


def svg(w, h, cuerpo, defs='', titulo='Syndeo'):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w:.0f}" height="{h:.0f}" '
            f'role="img" aria-label="{titulo}"><title>{titulo}</title>'
            + (f'<defs>{defs}</defs>' if defs else '') + cuerpo + '</svg>')


def guardar(nombre, contenido):
    with open(os.path.join(OUT, nombre), 'w') as f:
        f.write(contenido)


# Caja del símbolo con trazo
SIM_X0, SIM_Y0 = 20 - SW / 2, 8 - SW / 2
SIM_W, SIM_H = 24 + SW, 48 + SW

# ---- isotipo (símbolo solo), recortado a su caja con 4px de aire
pad = 4
guardar('syndeo-isotipo.svg', svg(SIM_W + 2 * pad, SIM_H + 2 * pad,
        simbolo('i', tx=pad - SIM_X0, ty=pad - SIM_Y0), defs_simbolo('i'), 'Syndeo, símbolo'))
guardar('syndeo-isotipo-tinta.svg', svg(SIM_W + 2 * pad, SIM_H + 2 * pad,
        simbolo('m', color=TINTA, tx=pad - SIM_X0, ty=pad - SIM_Y0), titulo='Syndeo, símbolo a una tinta'))
guardar('syndeo-isotipo-blanco.svg', svg(SIM_W + 2 * pad, SIM_H + 2 * pad,
        simbolo('w', color='#FFFFFF', tx=pad - SIM_X0, ty=pad - SIM_Y0), titulo='Syndeo, símbolo en blanco'))

# ---- logotipo solo
lh = LOGO_BOTTOM - LOGO_TOP
guardar('syndeo-logotipo.svg', svg(LOGO_W, lh, logotipo(TINTA, ty=-LOGO_TOP), titulo='Syndeo, logotipo'))
guardar('syndeo-logotipo-blanco.svg', svg(LOGO_W, lh, logotipo('#FFFFFF', ty=-LOGO_TOP), titulo='Syndeo, logotipo en blanco'))

# ---- imagotipo horizontal: símbolo a la altura de ascendente→base (44u) + logotipo
# símbolo escalado para que su alto (59) mida como el de la ascendente a la base de la d (14..58 con trazo = 50.5)
s_h = 50.5 / SIM_H
sim_w = SIM_W * s_h
gap = 20  # separación símbolo–texto
alto = LOGO_BOTTOM - LOGO_TOP
W = sim_w + gap + LOGO_W
def horizontal(p, c_texto, sim_color=None):
    return (simbolo(p, color=sim_color, tx=-SIM_X0 * s_h, ty=(14 - LW / 2) - LOGO_TOP - SIM_Y0 * s_h, s=s_h)
            + logotipo(c_texto, tx=sim_w + gap, ty=-LOGO_TOP))
guardar('syndeo-imagotipo-horizontal.svg', svg(W, alto, horizontal('h', TINTA), defs_simbolo('h'), 'Syndeo'))
guardar('syndeo-imagotipo-horizontal-blanco.svg', svg(W, alto, horizontal('hw', '#FFFFFF', '#FFFFFF'), titulo='Syndeo, versión en blanco'))
guardar('syndeo-imagotipo-horizontal-tinta.svg', svg(W, alto, horizontal('hm', TINTA, TINTA), titulo='Syndeo, versión a una tinta'))

# ---- imagotipo vertical: símbolo grande centrado sobre el logotipo
sv = 1.6
vw = max(LOGO_W, SIM_W * sv)
sim_x = (vw - SIM_W * sv) / 2
vgap = 18
vh = SIM_H * sv + vgap + alto
cuerpo_v = (simbolo('v', tx=sim_x - SIM_X0 * sv, ty=-SIM_Y0 * sv, s=sv)
            + logotipo(TINTA, tx=(vw - LOGO_W) / 2, ty=SIM_H * sv + vgap - LOGO_TOP))
guardar('syndeo-imagotipo-vertical.svg', svg(vw, vh, cuerpo_v, defs_simbolo('v'), 'Syndeo'))

# ---- icono de app: escuadra redondeada con el degradado de marca y símbolo blanco
def icono(tam=512):
    r = tam * 0.225
    s = tam * 0.62 / SIM_H
    tx = (tam - SIM_W * s) / 2 - SIM_X0 * s
    ty = (tam - SIM_H * s) / 2 - SIM_Y0 * s
    defs = (f'<linearGradient id="fondo" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="{INDIGO}"/><stop offset=".5" stop-color="{LILA}"/><stop offset="1" stop-color="{ORQ}"/></linearGradient>'
            f'<radialGradient id="luz" cx=".85" cy=".1" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".35"/>'
            f'<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>')
    cuerpo = (f'<rect width="{tam}" height="{tam}" rx="{r}" fill="url(#fondo)"/>'
              f'<rect width="{tam}" height="{tam}" rx="{r}" fill="url(#luz)"/>'
              f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.4f})" fill="none" stroke-width="{SW}" stroke-linecap="round">'
              f'<path d="{ARCO_INF}" stroke="#fff"/><path d="{ARCO_SUP}" stroke="#fff"/></g>')
    return svg(tam, tam, cuerpo, defs, 'Syndeo, icono de app')
guardar('syndeo-icono-app.svg', icono(512))

print('logotipo ancho', round(LOGO_W, 1), 'alto', round(alto, 1), 'horizontal', round(W, 1))
