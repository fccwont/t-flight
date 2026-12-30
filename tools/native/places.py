# Famous buildings and cities for the map and the window "Nereye?" of the native game: python -I tools/native/places.py -> native/data/places.txt
import io, json, re
out = []
for l in json.load(open('scenery/earth/landmarks/catalog.json', encoding='utf-8'))['landmarks']: out.append('Yapı;%s;%s;%s;0' % (l['name'], l['lat'], l['lon']))
for n, la, lo, big in re.findall(r"\['([^']+)', ([\d.]+), ([\d.]+), ([01])\]", io.open('sim/world/earth/overview.js', encoding='utf-8').read()): out.append('Şehir;%s;%s;%s;%s' % (n, la, lo, big))
io.open('native/data/places.txt', 'w', encoding='utf-8', newline='\n').write('\n'.join(out) + '\n'); print(len(out), 'places')
