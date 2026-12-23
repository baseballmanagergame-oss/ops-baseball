"""Real ground-ball rates for every pitcher-season, from Retrosheet play-by-play files.

Reads BaseballSim's downloaded Retrosheet event files (1918-present) and writes
data/groundball.json: { "<year>": { "lg": <league GB share>, "p": { "<bbrefID>": [ground, air], ... } } }

A ball in play is "ground" or "air":
  - by its batted-ball modifier when the file has one (/G, /GDP, /BG, /SH = ground; /F, /P, /L, /SF, /BP... = air);
  - otherwise, for outs only, by the fielding notation: an assisted out started by an infielder or the
    pitcher (63, 43, 6(1)3, 1-3...) is a ground ball; a lone outfielder (7, 8, 9) is a fly ball.
  - home runs are always air. Anything else without a modifier is left out.
The league share uses the same rules in the same season, so pitchers are compared like with like.

The information used here was obtained free of charge from and is copyrighted by Retrosheet.
Interested parties may contact Retrosheet at www.retrosheet.org.
"""
import csv, json, os, re, sys, glob, time

EVENTS = sys.argv[1] if len(sys.argv) > 1 else 'C:/Users/matty/BaseballSim/data/retrosheet/events'
PEOPLE = sys.argv[2] if len(sys.argv) > 2 else 'C:/Users/matty/BaseballSim/data/People.csv'
OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', 'data', 'groundball.json')

GROUND = {'G', 'GDP', 'GTP', 'BG', 'BGDP', 'SH'}
AIR = {'F', 'FDP', 'L', 'LDP', 'LTP', 'P', 'BP', 'BPDP', 'BL', 'SF', 'IF'}


def classify(event):
    """Return 'g', 'a' or None for one Retrosheet event string."""
    parts = event.split('.')[0].split('/')        # drop runner advances, split off modifiers
    play, mods = parts[0], parts[1:]
    for m in mods:
        t = re.match(r'^[A-Z]+', m)
        if t and t.group(0) in GROUND:
            return 'g'
        if t and t.group(0) in AIR:
            return 'a'
    if re.match(r'^HR?(\d|$)', play):              # home run (H or HR, maybe with a location)
        return 'a'
    if re.match(r'^[1-6](\(\w\))?[1-9]', play):    # assisted out started by the pitcher or an infielder
        return 'g'
    if re.fullmatch(r'[789]', play):              # caught by an outfielder alone
        return 'a'
    return None


def main():
    retro_to_bref = {}
    with open(PEOPLE, encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            if r.get('retroID') and r.get('bbrefID'):
                retro_to_bref[r['retroID']] = r['bbrefID']
    out = {}
    t0 = time.time()
    for ydir in sorted(glob.glob(os.path.join(EVENTS, '*'))):
        year = os.path.basename(ydir)
        if not year.isdigit():
            continue
        per = {}
        lg = [0, 0]
        for path in glob.glob(os.path.join(ydir, '*.EV*')):
            pitcher = {0: None, 1: None}                 # pitcher of the team in the field, by team code
            with open(path, encoding='latin-1') as f:
                for line in f:
                    if line.startswith(('start,', 'sub,')):
                        r = next(csv.reader([line.strip()]))
                        if len(r) >= 6 and r[5] == '1':
                            pitcher[int(r[3])] = r[1]
                    elif line.startswith('id,'):
                        pitcher = {0: None, 1: None}
                    elif line.startswith('play,'):
                        r = line.strip().split(',', 6)
                        if len(r) < 7 or r[6] in ('NP', '99', ''):
                            continue
                        kind = classify(r[6])
                        if kind is None:
                            continue
                        p = pitcher[1 - int(r[2])]          # batting team 0 faces team 1's pitcher
                        if not p:
                            continue
                        i = 0 if kind == 'g' else 1
                        lg[i] += 1
                        bref = retro_to_bref.get(p, p)
                        per.setdefault(bref, [0, 0])[i] += 1
        if sum(lg):
            out[year] = {'lg': round(lg[0] / sum(lg), 4), 'p': per}
            print(year, 'pitchers', len(per), 'league ground share', out[year]['lg'], f'{time.time() - t0:.0f}s', flush=True)
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print('wrote', OUT)


if __name__ == '__main__':
    main()
