#!/usr/bin/env python3
"""V57.1 — Police d'icônes allégée pour le SITE PUBLIC (l'application de gestion garde la police complète).

Font Awesome complet = 3 polices de 300 Ko au total, alors que le site public n'utilise que quelques dizaines d'icônes.
Ce script :
  1. relève toutes les icônes « fa-… » écrites dans les pages publiques et leurs scripts ;
  2. écrit vendor/fontawesome-6.5.2/css/public.min.css : la feuille d'origine sans les icônes inutilisées ;
  3. écrit des polices réduites à ces icônes (webfonts/*-public.woff2).
À relancer après l'ajout d'une icône sur une page publique :  python3 tools/fa-public.py
(nécessite : pip install fonttools brotli). Le contrôle « icônes du site public » de tests/e2e/v57.test.js vérifie
qu'aucune icône affichée ne manque.
"""
import hashlib, os, re, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FA = os.path.join(ROOT, 'vendor', 'fontawesome-6.5.2')
PAGES = ['marinade.html', 'boutique.html', 'commande.html', 'avis.html', 'client.html', 'pay.html', 'paiement.html',
         'recu.html', 'confidentialite.html', 'mentions-legales.html', 'cgu.html', '404.html', 'document.html']
SCRIPTS = ['js/map-kit.js', 'js/doc-kit.js'] + sorted('js/public/' + f for f in os.listdir(os.path.join(ROOT, 'js/public')) if f.endswith('.js'))
# Icônes construites par morceaux dans le code (ex. suivi.js : `fa-${near ? 'bell' : 'motorcycle'}`)
EXTRA = {'fa-bell', 'fa-motorcycle'}
FONTS = [('fa-solid-900', 'Font Awesome 6 Free', 900), ('fa-regular-400', 'Font Awesome 6 Free', 400), ('fa-brands-400', 'Font Awesome 6 Brands', 400)]


def used_tokens():
    seen = set(EXTRA)
    for f in PAGES + SCRIPTS:
        seen |= set(re.findall(r'\bfa-[a-z0-9]+(?:-[a-z0-9]+)*', open(os.path.join(ROOT, f), encoding='utf-8').read()))
    return seen


def split_rules(css):
    """Découpe une feuille minifiée en blocs de premier niveau (gère @keyframes / @media imbriqués)."""
    out, depth, start = [], 0, 0
    for i, c in enumerate(css):
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                out.append(css[start:i + 1].strip()); start = i + 1
    return out


def main():
    css = open(os.path.join(FA, 'css', 'all.min.css'), encoding='utf-8').read()
    head = css[:css.index('*/') + 2]
    body = css[len(head):]
    used = used_tokens()
    icon_rule = re.compile(r'^((?:\.fa-[a-z0-9-]+:before,?)+)\{content:"\\([0-9a-f]+)"\}$')
    kept, codepoints, icons = [], set(), set()
    for r in split_rules(body):
        if r.startswith('@font-face'):
            continue  # remplacées plus bas par les polices réduites
        m = icon_rule.match(r)
        if not m:
            kept.append(r); continue
        names = [s[1:-7] for s in m.group(1).rstrip(',').split(',')]  # « .fa-xxx:before » → « fa-xxx »
        hit = [n for n in names if n in used]
        if hit:
            kept.append(','.join('.' + n + ':before' for n in hit) + '{content:"\\' + m.group(2) + '"}')
            codepoints.add(int(m.group(2), 16)); icons |= set(hit)
    faces = []
    # /vendor/ est servi avec « Cache-Control: immutable » (1 an) : chaque adresse porte une empreinte du contenu
    # (?v=…), pour qu'une police ou une feuille régénérée soit bien rechargée par les visiteurs déjà venus.
    ver = lambda data: hashlib.sha256(data).hexdigest()[:10]
    for base, family, weight in FONTS:
        src = os.path.join(FA, 'webfonts', base + '.woff2')
        dst = os.path.join(FA, 'webfonts', base + '-public.woff2')
        font = TTFont(src, recalcTimestamp=False)  # octets identiques d’une génération à l’autre (empreinte stable)
        have = set(font.getBestCmap() or {})
        cps = sorted(codepoints & have)
        opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = []; opts.notdef_outline = True; opts.name_IDs = ['*']
        sub = subset.Subsetter(opts); sub.populate(unicodes=cps); sub.subset(font)
        font.flavor = 'woff2'; font.save(dst)
        faces.append('@font-face{font-family:"%s";font-style:normal;font-weight:%d;font-display:block;src:url(../webfonts/%s-public.woff2?v=%s) format("woff2")}' % (family, weight, base, ver(open(dst, 'rb').read())))
        print('%-16s %3d icônes  %6d → %5d octets' % (base, len(cps), os.path.getsize(src), os.path.getsize(dst)))
    out = head + '\n/* V57.1 : version réduite aux icônes du site public, générée par tools/fa-public.py — ne pas modifier à la main */\n' + ''.join(kept) + ''.join(faces)
    open(os.path.join(FA, 'css', 'public.min.css'), 'w', encoding='utf-8').write(out)
    link = 'vendor/fontawesome-6.5.2/css/public.min.css?v=' + ver(out.encode('utf-8'))
    for f in PAGES:  # lien des pages publiques vers la feuille réduite, avec son empreinte
        p = os.path.join(ROOT, f); html = open(p, encoding='utf-8').read()
        new = re.sub(r'vendor/fontawesome-6\.5\.2/css/(?:all|public)\.min\.css(?:\?v=[0-9a-f]+)?', link, html)
        if new != html:
            open(p, 'w', encoding='utf-8').write(new)
    print('Lien des pages publiques :', link)
    missing = sorted(t for t in used if t not in icons and re.match(r'^fa-[a-z]', t))
    print('public.min.css', len(out), 'octets ·', len(icons), 'noms d’icônes gardés')
    print('Mots « fa-… » sans icône (classes de style ou d’animation, normal) :', ' '.join(missing))


if __name__ == '__main__':
    sys.exit(main())
