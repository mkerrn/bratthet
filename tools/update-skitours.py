#!/usr/bin/env python3
"""Refresh data/skitours.json from OpenStreetMap.

Nobody publishes an open, official set of ski touring routes for Norway, so
the site uses what people have drawn in OpenStreetMap (piste:type=skitour).
Like the huts this is a snapshot, so visitors' phones never query Overpass.
Run it now and then and commit the result:  python3 tools/update-skitours.py

Each route is [name, osmRef, [lat, lng, lat, lng, ...], difficulty].
"""
import json, os, sys, time, urllib.parse, urllib.request

SERVERS = ['https://overpass-api.de/api/interpreter',
           'https://overpass.private.coffee/api/interpreter',
           'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
UA = 'ski tour snapshot script'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'skitours.json')
QUERY = ('[out:json][timeout:180];area["ISO3166-1"="NO"][admin_level=2]->.a;'
         '(way["piste:type"="skitour"](area.a);relation["piste:type"="skitour"](area.a););out tags geom;')
# Groomed trails and roads tagged as ski tours are cross-country skiing.
GROOMED = {'classic', 'skating', 'classic;skating', 'classic+skating', 'scooter', 'mogul'}
ROADS = {'service', 'unclassified', 'residential', 'tertiary', 'secondary', 'primary'}


def overpass():
    for url in SERVERS:
        try:
            req = urllib.request.Request(url, urllib.parse.urlencode({'data': QUERY}).encode(),
                                         headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=240) as r:
                d = json.load(r)
            # A timed-out query still answers 200, with a remark and part of the data.
            if d.get('elements') and 'remark' not in d:
                return d['elements']
            print(f'  {url}: incomplete answer', file=sys.stderr)
        except Exception as e:
            print(f'  {url}: {e}', file=sys.stderr)
    sys.exit('every Overpass server failed, try again later')


routes, seen = [], set()
for e in sorted(overpass(), key=lambda e: e['type'] == 'relation'):   # ways first
    t = e.get('tags', {})
    if (t.get('piste:grooming') in GROOMED or t.get('highway') in ROADS or t.get('lit') == 'yes'
            or t.get('piste:abandoned') == 'yes' or t.get('access') in ('private', 'no')):
        continue
    parts = [e] if e['type'] == 'way' else [m for m in e.get('members', []) if m['type'] == 'way']
    for p in parts:
        ref = 'w' + str(p.get('id', p.get('ref')))
        pts = [c for c in p.get('geometry', []) if c]
        if ref in seen or len(pts) < 2:
            continue
        seen.add(ref)
        routes.append([t.get('name') or t.get('piste:name') or '', ref,
                       [v for c in pts for v in (round(c['lat'], 5), round(c['lon'], 5))],
                       t.get('piste:difficulty', '')])

with open(OUT, 'w', encoding='utf-8') as f:
    f.write('{"date":"' + time.strftime('%Y-%m-%d') + '","routes":[\n')
    f.write(',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in routes))
    f.write('\n]}\n')
print(f'{len(routes)} routes written to data/skitours.json', file=sys.stderr)
