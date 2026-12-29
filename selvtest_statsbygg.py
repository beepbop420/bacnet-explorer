"""Selvtest for Statsbygg: merkene (|A| |B| |C|), mappene, og bildene for seks oppdiktede anlegg. De samme anleggene
prøves også med vanlige tagger og vanlige maler.

Anleggene er laget her og finnes ikke. Bildene prøves bare når malene ligger på maskinen. Rørkontrollen går gjennom hvert
rør i hvert bilde: begge ender må treffe noe, kryss må ha opphold, og ingenting ligger oppå noe annet."""
import html
import io
import json
import posixpath
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from functools import lru_cache
from pathlib import Path

HER = Path(__file__).parent


# --------------------------------------------------------------------------- anlegg som ikke finnes
def rad(tag,typ,inst,beskr,enh='',tilst=''): f=['']*36; f[0]='X'; f[3]=tag; f[4]=str(typ); f[5]=str(inst); f[7]=enh; f[9]=tilst; f[10]=beskr; return f
VARIANTER=(1,2,3,4,5,6)
def lag(nr,bygg='100501'):
    r=[]; i=[0]
    def p(sti,typ,b,enh='',t=''): i[0]+=1; r.append(rad(f'{bygg}_{sti}',typ,i[0],b,enh,t))
    def foler(s,b,sp=False): 
        p(s+'_PV',0,'Temperaturføler '+b,'°C')
        if sp: p(s+'_SPK',2,'Kalkulert settpunkt '+b,'°C'); [p(s+f'_K_X{n}',2,f'{b} - knekk X{n}') for n in (1,2,3,4)]; [p(s+f'_K_Y{n}',2,f'{b} - knekk Y{n}') for n in (1,2,3,4)]
    def pumpe(s,b): p(s+'_S',3,'Sirkp. '+b+' - Start'); p(s+'_A',3,'Sirkp. '+b+' - Feil'); p(s+'_KMD',19,'Sirkp. '+b+' - Pumpevender',t='1=Av|2=På|3=Auto')
    def ventil(s,b): p(s+'_C',1,b+' - Ventilpådrag','%'); p(s+'_KMD',19,b+' - Vender',t='1=Av|2=Manuell|3=Auto')
    def oe(s,b): [p(f'{s}_MV{n}',2,f'Energimåler {b} - {t}',e) for n,t,e in ((1,'Energi','kWh'),(2,'Effekt','kW'),(3,'Volum','m³'),(4,'Mengde','m³/h'),(5,'Tur','°C'),(6,'Retur','°C'))]
    def kurs(s,n,navn): foler(f'{s}_04_RTB{n:02d}','Tur '+navn,True); foler(f'{s}_05_RTB{n:02d}','Retur '+navn); pumpe(f'{s}_04_JPA{n:02d}',navn); ventil(f'{s}_04_SBB{n:02d}',navn)
    if nr==1:   # fjernvarme, fem kurser i ett system, tappevann med vvc
        s='3200_001'; p(s+'_00_KMD',19,'Systemvender',t='1=Av|2=På|3=Auto'); p(s+'_00_RTD01_PV',0,'Temperaturføler Ute','°C'); foler(s+'_04_RTB11','Tur fjernvarme primær'); foler(s+'_05_RTB11','Retur fjernvarme primær'); ventil(s+'_05_SBB11','Fjernvarme primær'); oe(s+'_05_OEA01','Fjernvarme hoved')
        foler(s+'_04_RTB01','Tur hovedstokk',True); foler(s+'_05_RTB01','Retur hovedstokk'); pumpe(s+'_04_JPA01','hovedstokk'); p(s+'_04_RPB01_PV',0,'Trykkføler hovedstokk','bar')
        for n,k in enumerate(('radiatorkurs nord','radiatorkurs sør','gulvvarmekurs','snøsmeltekurs','ventilasjonskurs'),2): kurs(s,n,k)
        s='3103_001'; foler(s+'_04_RTB03','VVB'); foler(s+'_04_RTB04','Tappevann ut'); foler(s+'_05_RTB02','VVC'); pumpe(s+'_05_JPA01','VVC'); p(s+'_04_RFB01_MV1',2,'Vannmåler tappevann','m³')
        s='3601_001'
    if nr==2:   # varmepumpe, elkjel, tank, kurser som egne systemer, kjøling
        s='3200_001'; p(s+'_00_RTD01_PV',0,'Temperaturføler Ute','°C'); p(s+'_00_KMD',19,'Systemvender',t='1=Av|2=På|3=Auto')
        for a,n in (('IKZ01','Varmepumpe 1'),('IKZ02','Varmepumpe 2'),('IEZ01','Elkjel')): p(f'{s}_04_{a}_S',3,n+' - Start'); p(f'{s}_04_{a}_A',3,n+' - Feil'); p(f'{s}_04_{a}_C',1,n+' - Pådrag','%')
        foler(s+'_04_RTB02','Akkumuleringstank'); foler(s+'_04_RTB01','Tur hovedstokk',True); foler(s+'_05_RTB01','Retur hovedstokk'); pumpe(s+'_04_JPA01','Hovedpumpe JP401'); pumpe(s+'_04_JPA02','Hovedpumpe JP402'); oe(s+'_04_OEA01','Hovedstokk'); p(s+'_04_RDB01_PV',0,'Differansetrykk hovedstokk','kPa'); p(s+'_05_RPB01_PV',0,'Systemtrykk','bar')
        for n,k in ((2,'radiatorkurs'),(3,'gulvvarmekurs'),(4,'varmekurs ventilasjon')): kurs(f'3200_{n:03d}',1,k)
        s='3500_001'; p(s+'_04_IKZ01_S',3,'Kjølemaskin - Drift'); p(s+'_04_IKZ01_A',3,'Kjølemaskin - Feil'); p(s+'_04_LBZ01_S',3,'Tørrkjøler - Drift'); foler(s+'_04_RTB01','Tur hovedstokk isvann',True); foler(s+'_05_RTB01','Retur hovedstokk isvann'); pumpe(s+'_04_JPA01','hovedstokk isvann'); kurs(s,2,'kjølebafler'); kurs(s,3,'fancoilkurs')
    if nr==3:   # bare elkjel, to kurser, ingen pumpe felles, tappevann enkelt
        s='3200_001'; p(s+'_04_IEZ01_S',3,'Elkjel - Start'); p(s+'_04_IEZ01_A',3,'Elkjel - Feil'); foler(s+'_04_RTB01','Tur hovedstokk'); kurs(s,2,'radiatorkurs'); kurs(s,3,'gulvvarmekurs'); s='3103_001'; foler(s+'_04_RTB01','VVB'); foler(s+'_05_RTB01','Retur fra VVB')
    if nr==4:   # fjernvarme uten navn på noe, én kurs, vvc uten måler
        s='3200_001'; ventil(s+'_05_SBB01','Fjernvarme'); foler(s+'_04_RTB01','Tur',True); kurs(s,2,'kurs'); s='3103_001'; pumpe(s+'_05_JPA01','VVC'); foler(s+'_05_RTB01','VVC')
    if nr==5:   # luft-vann varmepumper uten brønn, oljekjel med pumpe og ventiler, åtte kurser, energimåler per kurs
        s='3200_001'
        for a in (1,2,3): p(f'{s}_04_IKZ{a:02d}_S',3,f'Varmepumpe {a} - Start'); p(f'{s}_04_IKZ{a:02d}_C',1,f'Varmepumpe {a} - Pådrag','%')
        p(s+'_04_IBZ01_S',3,'Oljekjel - Start'); p(s+'_04_IBZ01_A',3,'Oljekjel - Feil'); pumpe(s+'_04_JPA09','oljekjel'); foler(s+'_04_RTB09','Tur oljekjel'); ventil(s+'_04_SBB09','Oljekjel'); ventil(s+'_04_SBB08','Oljekjel shunt'); foler(s+'_04_RTB10','Akkumuleringstank'); pumpe(s+'_04_JPA01','hovedstokk'); foler(s+'_04_RTB01','Tur hovedstokk',True)
        for q,k in enumerate(('radiatorkurs plan 1','radiatorkurs plan 2','radiatorkurs plan 3','gulvvarmekurs','ventilasjonskurs','snøsmeltekurs'),2): kurs(s,q,k); oe(f'{s}_04_OEA{q:02d}',k)
    if nr==6:   # bare kjøling, med tørrkjøler, og snøsmelt som eget system
        s='3500_001'; p(s+'_04_LBZ01_S',3,'Tørrkjøler - Drift'); foler(s+'_04_RTB01','Tur isvann',True); foler(s+'_05_RTB01','Retur isvann'); kurs(s,2,'kjølebafler'); s='7320_001'; kurs(s,1,'snøsmeltekurs')
    a=f'3601_00{nr}'
    p(a+'_00_KMD',19,'Systemvender',t='1=Av|2=På|3=Auto'); foler(a+'_01_RTA01','Inntak'); foler(a+'_04_RTA01','Tilluft',True); foler(a+'_04_RTA02','Tilluft etter gjenvinner'); foler(a+'_05_RTA01','Avtrekk'); foler(a+'_02_RTA01','Avkast')
    p(a+'_01_KAA01_S',3,'Spjeld inntak'); p(a+'_02_KAA01_S',3,'Spjeld avkast'); p(a+'_01_RDA01_PV',0,'Filtervakt inntak','Pa'); p(a+'_05_RDA01_PV',0,'Filtervakt avtrekk','Pa')
    for u,n in (('04','tilluft'),('05','avtrekk')): p(f'{a}_{u}_LRA01_C',1,f'Vifte {n} - Pådrag','%'); p(f'{a}_{u}_LRA01_S',3,f'Vifte {n} - Start'); p(f'{a}_{u}_RPA01_PV',0,f'Kanaltrykk {n}','Pa'); p(f'{a}_{u}_RPA01_SP',2,f'Settpunkt kanaltrykk {n}','Pa'); p(f'{a}_{u}_RFA01_MV',0,f'Luftmengde {n}','m³/h')
    p(a+'_04_RHA01_PV',0,'Fuktføler tilluft','%'); p(a+'_05_RYA01_PV',0,'CO2 avtrekk','ppm'); p(a+'_04_RYE01_A',3,'Røykføler tilluft'); p(a+'_04_QTA01_A',3,'Frostvakt')
    if nr in (1,4): p(a+'_00_LXZ01_C',1,'Kryssveksler bypass pådrag','%'); p(a+'_03_KAA01_C',1,'Bypass-spjeld kryssveksler','%'); foler(a+'_04_RTB11','tur varmebatteri'); foler(a+'_05_RTB11','retur varmebatteri'); ventil(a+'_04_SBB11','Varmebatteri'); pumpe(a+'_04_JPA11','varmebatteri'); foler(a+'_04_RTB21','tur kjølebatteri'); ventil(a+'_04_SBB21','Kjølebatteri')
    if nr in (3,5): p(a+'_00_LRA01_C',1,'Roterende varmegjenvinner','%'); p(a+'_04_LVA01_C',1,'Elbatteri pådrag','%')
    if nr in (2,6): [ (foler(f'{a}_{u}_RTB31',t+' gjenvinnerbatteri')) for u,t in (('04','tur'),('05','retur'))]; pumpe(a+'_04_JPA31','batterigjenvinner'); ventil(a+'_04_SBB31','Batterigjenvinner'); foler(a+'_04_RTB41','tur kombibatteri'); foler(a+'_05_RTB41','retur kombibatteri'); ventil(a+'_04_SBB41','Kombibatteri'); pumpe(a+'_04_JPA41','kombibatteri')
    for q in range(101,104): [p(f'5640_001_01_RTC01_{f}_R{q}',2 if f!='PV' else 0,f'Romtemperatur {f}','°C') for f in ('PV','SPK','SP')]; p(f'5640_001_02_SBB01_C_R{q}',1,'Radiatorventil','%'); p(f'5640_001_01_RYA01_PV_R{q}',0,'CO2','ppm'); [p(f'5640_001_{u}_SQZ01_{f}_R{q}',0,f'VAV {f}') for u in ('04','05') for f in ('Vol','FB','C')]
    return {'anlegg':'Prøve','enheter':[{'navn':'Bygg A','rader':r}],'valg':{'statsbygg':{'bygg':{bygg:'Bygg A'}}}}


# --------------------------------------------------------------------------- rørkontrollen
T=lambda s:[float(x) for x in re.findall(r'-?\d+(?:\.\d+)?',s or '')]
@lru_cache(None)
def inni(fil):
    """Det som alltid tegnes i en byggekloss: symbolene, med plass; og tekstfeltene."""
    import nabu_kilder as nk
    x=nk.modul_fil(fil); 
    if not x: return [],[],(0,0)
    r=ET.fromstring(x.encode('utf-8')); c=next(r.iter('CanvasPane')); v=T(c.get('viewSize')); sym=[]; tek=[]
    for e in c:
        l=T(e.get('layout'))
        if len(l)<4: continue
        im=(e.get('image') or '')+''.join((q.get('value') or '')+(q.get('map') or '') for q in e.iter())
        if e.tag in('Picture','Label') and re.search(r'symbols/(sensors|pump|valve|fan|tank|heat|coil|damper|filter|heat_recovery)/',im): sym.append(tuple(l))
        elif e.tag in('BoundLabel','GridPane') and l[2]>20: tek.append(tuple(l))
    return sym,tek,v
def kontroll(x):
    import nabu_modul as nm
    r=ET.fromstring(x.encode('utf-8')); c=max(r.iter('CanvasPane'),key=lambda e:len(list(e)),default=ET.Element('CanvasPane')); feil=[]; ror=[]; sym=[]; pil=[]; tekst=[]; maaler=[]
    for e in c:
        if e.tag=='Line':
            g=T(e.get('geom')); 
            if e.get('stroke') in('grey','darkGrey'): ror.append((min(g[0],g[2]),min(g[1],g[3]),max(g[0],g[2]),max(g[1],g[3]),e.get('stroke')))
            continue
        if e.tag=='Rect' and e.get('stroke')=='black' and len(g:=T(e.get('geom')))==4: maaler.append(tuple(g)); continue    # et rom tegnet som en boks
        l=T(e.get('layout'))
        if len(l)<4 or e.tag=='WebWidget': continue
        im=e.get('image') or ''.join((q.get('value') or '') for q in e.iter())
        if e.tag=='PxInclude':
            fil=re.sub(r'^module://\w+/','',e.get('ord') or ''); s,t,v=inni(fil)
            if 'energymeter' in fil or 'watermeter' in fil or '/coil/' in fil or '/compressor/' in fil or fil.endswith('Include/boiler.px'): maaler.append(tuple(l)); 
            for q in s: sym.append((l[0]+q[0],l[1]+q[1],l[0]+q[0]+q[2],l[1]+q[1]+q[3],fil.split('/')[-1]))
        elif 'arrow/' in im: pil.append((l[0]+l[2]/2,l[1]+l[3]/2))
        elif 'symbols/' in im:
            sm=21 if im.endswith('horizontal_rounded.svg') and l[2]==100 else 0            # tanken er smalere enn ruta den står i
            sym.append((l[0]+sm,l[1],l[0]+l[2]-sm,l[1]+l[3],im.split('/')[-1][:30]))
        elif e.get('text'): 
            b=nm.tekst_px(max(e.get('text').split('\n'),key=len),T(e.get('font'))[0] if e.get('font') else 12.0,'bold' in (e.get('font') or '')); m=l[0]+l[2]/2
            h=max(l[3]/2-3-(l[3]/2-3-T(e.get('font'))[0]*0.6 if e.get('font') and l[3]>30 and '\n' not in e.get('text') else 0),4); tekst.append((m-b/2,l[1]+l[3]/2-h,m+b/2,l[1]+l[3]/2+h,e.get('text')))
    vb=[(180,0)]
    def treffer(px,py,eg):
        for a in ror:
            if a is eg: continue
            if a[0]-2<=px<=a[2]+2 and a[1]-2<=py<=a[3]+2: return True
        for s in sym:
            if s[0]-3<=px<=s[2]+3 and s[1]-3<=py<=s[3]+3: return True
        for m in maaler:
            if m[0]<=px<=m[0]+m[2] and m[1]<=py<=m[1]+m[3]: return True
        return any(abs(px-a)<=22 and abs(py-b)<=22 for a,b in pil)
    for a in ror:
        loddrett=a[0]==a[2]
        if not loddrett and a[1]!=a[3] and not any('outlets' in s[4] and s[0]-5<=a[0]<=s[2]+35 and s[1]-5<=a[1]<=s[3] for s in sym): feil.append(f'skrått rør {a[:4]}')
        for px,py in ((a[0],a[1]),(a[2],a[3])):
            if treffer(px,py,a): continue
            # et opphold der et annet rør krysser: fortsettelsen ligger på samme linje innen 22
            ok=any(b is not a and (b[0]==b[2])==loddrett and b[4]==a[4] and ((loddrett and abs(b[0]-a[0])<1.5 and min(abs(b[1]-py),abs(b[3]-py))<=22) or (not loddrett and abs(b[1]-a[1])<1.5 and min(abs(b[0]-px),abs(b[2]-px))<=22)) for b in ror)
            if not ok: feil.append(f'løs ende ({px:.0f},{py:.0f}) på {"tur" if a[4]=="grey" else "retur"} {tuple(round(q) for q in a[:4])}')
    # kryss mellom tur og retur uten opphold
    for i,a in enumerate(ror):
        for b in ror[i+1:]:
            la,lb=a[0]==a[2],b[0]==b[2]
            if la==lb: 
                if la and abs(a[0]-b[0])<1 and min(a[3],b[3])-max(a[1],b[1])>2 or (not la and abs(a[1]-b[1])<1 and min(a[2],b[2])-max(a[0],b[0])>2): feil.append(f'to rør oppå hverandre {tuple(round(q) for q in a[:4])} {tuple(round(q) for q in b[:4])}')
                continue
            v,h=(a,b) if la else (b,a)
            if h[0]+3<v[0]<h[2]-3 and v[1]+3<h[1]<v[3]-3: feil.append(f'kryss uten opphold ved ({v[0]:.0f},{h[1]:.0f}) {v[4]}/{h[4]}')
    f=lambda a,b,m=2: a[0]<b[2]-m and b[0]<a[2]-m and a[1]<b[3]-m and b[1]<a[3]-m
    for i,a in enumerate(sym):
        for b in sym[i+1:]:
            if f(a,b,8) and a[4]!=b[4] and not ('lightning' in a[4]+b[4] or 'box_' in a[4]+b[4] or 'horizontal_rounded' in a[4]+b[4] and f(a,b,8) and not f(a,b,12) or a[4].startswith('boiler') or b[4].startswith('boiler') or 'up_' in a[4]+b[4] and 'boiler' in a[4]+b[4] or 'compressor' in a[4]+b[4]) and not ('duo' in a[4]): feil.append(f'symbol oppå symbol {a[4]} {b[4]} ved ({a[0]:.0f},{a[1]:.0f})')
    for i,a in enumerate(tekst):
        for b in tekst[i+1:]:
            if f(a,b): feil.append(f'tekst oppå tekst {a[4]!r} {b[4]!r}')
        for z in ror:
            if f(a,(z[0]-2,z[1]-2,z[2]+2,z[3]+2)): feil.append(f'rør gjennom tekst {a[4]!r}')
    vs=T(c.get('viewSize')) or [9e9,9e9]
    for q in ror+sym+tekst:
        if q[2]>vs[0] or q[3]>vs[1] or q[0]<0 or q[1]<0: feil.append(f'utenfor bildet {q[4]}')
    # like avstander: hovedrørene er rette
    return feil


# --------------------------------------------------------------------------- testene
_ABC = r"""
const m=require('./js/nabo-statsbygg.js');
const t=[['360.001.RT401.PV','analog-input','Tilluftstemperatur','100501_3601_001_04_RTA01_PV'],['360.001.RT411.MV','analog-input','Tur varmebatteri','100501_3601_001_04_RTB11_MV'],['360.001.SB411.C','analog-output','','100501_3601_001_04_SBB11_C'],
['320.002.RT501','analog-input','Returtemperatur','100501_3200_002_05_RTB01_MV'],['320.001.RT901','analog-input','Utetemperatur','100501_3200_001_00_RTD01_MV'],['320.002.JP401.S','binary-output','','100501_3200_002_04_JPA01_S'],
['320.001.OE001.kWh','analog-input','','100501_3200_001_00_OEA01_MV1'],['320.001.OE001.RT4','analog-input','','100501_3200_001_00_OEA01_MV5'],['564.001.1001.RT601.PV','analog-input','Romtemperatur','100501_5640_001_01_RTC01_PV_R1001'],
['564.001.1001.SB601.C','analog-output','','100501_5640_001_02_SBB01_C_R1001'],['564.001.A137.SQ401.Flow','analog-input','','100501_5640_001_04_SQZ01_Vol_RA137'],['360.001.LX001.KV','analog-value','','100501_3601_001_00_LXZ01_KV'],
['360.001.RY501.A','binary-input','Røykdetektor avtrekk','100501_3601_001_05_RYE01_A'],['310.001.RT401','analog-input','Temp i bereder','100501_3103_001_04_RTB01_MV'],['360.001.KMD','multi-state-value','','100501_3601_001_00_KMD'],
['320.002.RT401.K_X4','analog-value','','100501_3200_002_04_RTB01_K_X4'],['433.001.OE001.kW','analog-input','','100501_4330_001_00_OEB01_MV2'],['SYSTEM.OU001.HB','binary-value','','100501_OUA0001_HB'],['SYSTEM.OU001.XZ001.COM','binary-value','','100501_OUA0001_XZA01_COM'],
['350.001.RT401','analog-input','','100501_3500_001_04_RTB01_MV'],['360.001.XS501.D','binary-input','Servicebryter avtrekksvifte','100501_3601_001_05_XSD01_D'],['360.001.JV401.S','binary-output','','100501_3601_001_04_JVZ01_S'],['360.001.RT401.SP_Komf','analog-value','','100501_3601_001_04_RTA01_SP_Komf']];
const feil=[]; for(const [sti,type,d,f] of t){const r=m.sbFraTag(sti,'100501',{type,description:d}); if(r.b!==f) feil.push(sti+' -> '+r.b+' skulle '+f);}
const c=m.sbFraTag('360.001.RT401.PV','100501',{type:'analog-input'}).c, les=m.sbLes('|A| Tilluftstemperatur |B| 100501_3601_001_04_RTA01_PV |C| =360.001-RT401');
console.log(JSON.stringify({n:t.length,feil,c,les,besk:m.sbBeskrivelse({a:'Tilluftstemperatur',b:'100501_3601_001_04_RTA01_PV',c:'=360.001-RT401'},true)}));
"""


def _merker(sjekk) -> None:
    import nabu_statsbygg as sb
    v = subprocess.run(["node", "-e", _ABC], cwd=HER, capture_output=True, text=True, encoding="utf-8")
    try:
        d = json.loads(v.stdout)
    except ValueError:
        d = {"n": 0, "feil": [v.stderr[-300:]], "c": "", "les": {}, "besk": ""}
    sjekk("statsbygg: ABC-merkene følger merkemanualen", d["n"] >= 23 and not d["feil"] and d["c"] == "=360.001-RT401", str(d["feil"][:3] or d["c"]))
    sjekk("statsbygg: låst objektnavn får hele merket, og det leses tilbake", d["besk"] == "|A| Tilluftstemperatur |B| 100501_3601_001_04_RTA01_PV |C| =360.001-RT401" and "100501_3601_001_04_RTA01_PV" in json.dumps(d["les"]), d["besk"])
    steder = {"100501_3200_002_04_RTB02_K_X4": "100501/3200/002/04/RTB02/K_X4", "100501_3601_001_00_KMD": "100501/3601/001/00/Diverse/KMD", "100501.5640.001.01.RTC01.PV.R1001": "100501/5640/001/1001/01/RTC01/PV", "100501_OUA0001_HB": "100501/OUA0001/HB"}
    feil = [f"{t}: {'/'.join(sb.sted(sb.les(t)))}" for t, f in steder.items() if "/".join(sb.sted(sb.les(t))) != f]
    sjekk("statsbygg: et merke blir mapper slik stasjonene deres har dem", not feil, str(feil))
    t = sb.tfm("100501.3601.001.04.RTA01.PV")
    sjekk("statsbygg: punktet får det fysiske merket som byggeklossene viser", t.get("tfmKomponent") == "RT401" and t.get("tfmMerke") == "+100501=360.001-RT401", str(t))
    sjekk("statsbygg: et vanlig anlegg er ikke et Statsbygg-anlegg", not sb.gjelder({"enheter": [{"navn": "A", "rader": [rad("360.001.RT401.PV", 0, 1, "Tilluft")]}]}) and sb.gjelder(lag(1)))


def _stier(px: str, base: str) -> list[str]:
    """Every whole path a page looks at."""
    import nabu_modul as nm
    raa = re.findall(r'\bord="([^"]*)"', px) + [nm._dec(q.partition("=s:")[2]) for v in re.findall(r'variables="([^"]*)"', px) for q in v.split("|")]
    ut = []
    for o in raa:
        o = html.unescape(o).replace("station:|", "")
        if o.startswith("slot:") and o != "slot:" and "$(" not in o:
            q = re.sub(r"(/set)?(\|.*)?$", "", o[5:])
            ut.append(q if q.startswith("/") else posixpath.normpath(base + "/" + q))
    return ut


def _fast(spec: dict) -> dict:
    """Den første kursen uten utekompensering: ett settpunkt, ingen kurve."""
    ut = []
    for x in spec["enheter"][0]["rader"]:
        if "_04_RTB02_K_" in x[3]:
            continue
        ut.append([*x[:3], x[3][:-1], *x[4:]] if x[3].endswith("_04_RTB02_SPK") else x)
    spec["enheter"][0]["rader"] = ut
    return spec


def _bilder(sjekk) -> None:
    import nabu_kilder
    import nabu_modul as nm
    import nabu_px as nx
    import nabu_sbmal
    if not (nabu_sbmal.har_maler() and nabu_kilder.har_modul()):
        return
    ror, borte, uten, rest, bog, fremmed, feil = [], [], [], [], [], [], []
    for nr in VARIANTER:
        spec = lag(nr)
        f = nx.forhand(spec)
        r = nx.lag(spec)
        bog += [f"{nr}: {x}" for x in r["kontroll"]]
        x = zipfile.ZipFile(io.BytesIO(r["bog"])).read("file.xml").decode("utf-8")
        pl = f["plante"]
        finnes = set(pl["punkt"]) | set(pl["mapper"]) | set(pl["steder"])
        for n, b in f["bilder"].items():
            uten += [f"{nr} {n}: {b['mangler']}"] if b["mangler"] else []
            rest += [f"{nr} {n}"] if re.search(r"mal:|@Include|//MODUL", b["px"]) else []
            fremmed += [f"{nr} {n}: {t}" for t in set(re.findall(r"(?<![\d.])\d{6}(?![\d.])", nm._dec(re.sub(r"#\w+", "", b["px"])))) if t not in ("100501", "123456")]
            borte += [f"{nr} {n}: {o[-60:]}" for o in _stier(b["px"], b["base"]) if "/points/" in o and o not in finnes and not o.endswith("BetjeningsOmrade")]
            borte += [f"{nr} {n}: {i}" for i in re.findall(r"file:\^px/Bygg/[^/]+/((?:Include|Rombilder)/[^\"|]+)", b["px"]) if i not in r["px"]]
            if re.match(r"(3[125]0|732)/", n):
                ror += [f"{nr} {n}: {q}" for q in kontroll(b["px"])]
        for navn in ("forrigeSysBilde", "nesteSysBilde", "uteKompKurve", "Eiendommer", "Bygg$20oversikt", "Romstyring", "BetjeningsOmrade", "tfmMerke"):
            feil += [f"{nr}: {navn}"] if f'n="{navn}"' not in x else []
    sjekk("statsbygg: rørene henger sammen i alle bilder, og ingenting ligger oppå noe", not ror, "; ".join(ror[:4]))
    sjekk("statsbygg: alt anlegget har, har en plass i bildet", not uten, "; ".join(uten[:4]))
    sjekk("statsbygg: hver sti i bildene finnes i stasjonen", not borte, "; ".join(borte[:4]))
    sjekk("statsbygg: ingenting av malen eller anlegget den kom fra blir igjen", not rest and not fremmed, "; ".join((rest + fremmed)[:4]))
    sjekk("statsbygg: bog-fila har knappene, byggene og sidene, og er hel", not bog and not feil, "; ".join((bog + feil)[:5]))
    f1, f2 = nx.forhand(lag(2))["bilder"], nx.forhand(lag(5))["bilder"]
    px = f1["320/320_001_100501.px"]["px"]
    sjekk("statsbygg: kurser i egne systemer får hver sitt nummer og en linje mellom seg", all(f'text="320.0{n}"' in px for n in (1, 2, 3, 4)) and px.count('stroke="silver"') >= 3, str(px.count('stroke="silver"')))
    px = f2["320/320_001_100501.px"]["px"]
    sjekk("statsbygg: to like kurser skilles på det anlegget kaller dem", all(f"Varmekurs Radiatorer plan {n}" in px for n in (1, 2, 3)))
    px = nx.forhand(_fast(lag(1)))["bilder"]["320/320_001_100501.px"]["px"]
    sjekk("statsbygg: en kurs med fast settpunkt får kortet sitt, og siden blir til", "Fast settpunkt" in px)
    van = nx.forhand(dict(lag(1), valg={"statsbygg": {"stil": "vanlig"}}))
    sjekk("statsbygg: de vanlige malene kan velges, og siden finnes da også", van["statsbygg"]["stil"] == "vanlig" and any(n.startswith("360/") for n in van["bilder"]))


# --------------------------------------------------------------------------- de samme anleggene med vanlige tagger
def vanlig(nr: int, energi: str = "samlet") -> dict:
    """The plant of the same number as an ordinary one: tags without the building, and the ordinary templates."""
    import nabu_statsbygg as sb
    rader = [[*f[:3], re.sub(r"^\+\d{6}\.", "", f[3]), *f[4:34]] for f in sb.Kart(lag(nr)).spec["enheter"][0]["rader"]]
    return {"anlegg": "Prøve", "enheter": [{"navn": "OU1", "rader": rader}], "valg": {"energi": energi, "energiValgt": True}}


def _farger(x: str) -> str:
    """The colours of the ordinary pages as the two the pipe check knows."""
    for a in ("orangeRed", "dodgerBlue"):
        x = x.replace(f'stroke="{a}"', 'stroke="grey"')
    for a in ("salmon", "lightSkyBlue"):
        x = x.replace(f'stroke="{a}"', 'stroke="darkGrey"')
    return re.sub(r'stroke="[^"]*[gG]radient[^"]*"', 'stroke="grey"', x)


def _piler(x: str) -> list[str]:
    """Flow arrows that do not stand on a pipe."""
    r = ET.fromstring(x.encode("utf-8"))
    c = max(r.iter("CanvasPane"), key=lambda e: len(list(e)), default=())
    ror = [T(e.get("geom")) for e in c if e.tag == "Line"]
    ut = []
    for e in c:
        if "arrow/small_" in (e.get("image") or ""):
            x0, y0, w, h = T(e.get("layout"))
            px, py = x0 + w / 2, y0 + h / 2
            if not any(min(g[0], g[2]) - 1 <= px <= max(g[0], g[2]) + 1 and min(g[1], g[3]) - 1 <= py <= max(g[1], g[3]) + 1 for g in ror):
                ut.append(f"pil uten rør ({px:.0f},{py:.0f})")
    return ut


def _opphav(x: str, filer: dict[str, str]) -> str:
    """A picture fitted to the plant's names counts as the one of the module it was made of."""
    return re.sub(r'\bord="file:\^[^"]*?/(Include/[^"/]+\.px)"', lambda m: f'ord="{q[1]}"' if (q := re.search(r"kopi av (module:\S+?\.px)\.", filer.get(m[1], ""))) else m[0], x)


def _vanlige(sjekk) -> None:
    import nabu_kilder
    import nabu_px as nx
    if not nabu_kilder.har_modul():
        return
    ror, noder, sider = [], {}, {}
    for nr in VARIANTER:
        for energi in ("samlet", "spredt"):
            f = nx.forhand(vanlig(nr, energi))
            for n, b in f["bilder"].items():
                if re.match(r"3[1257]0/", n):
                    ror += [f"{nr} {energi} {n}: {q}" for q in [*(q for q in kontroll(_farger(_opphav(b["px"], f["filer"]))) if "oppå hverandre" not in q), *_piler(b["px"])]]
            if energi == "samlet":
                sider[nr] = f["bilder"]["320/Energisentral.px"]["px"]
                noder[nr] = {k["nr"]: k for k in f["bilder"]["320/Energisentral.px"]["styring"]["koblinger"]}
    sjekk("vanlige anlegg: hvert rør treffer noe i alle vannbilder, og hver pil står på et rør", not ror, "; ".join(ror[:4]))
    navn = {nr: [c["navn"] for c in k["320.001"]["kurser"]] for nr, k in noder.items() if "320.001" in k}
    sjekk("vanlige anlegg: kurser i ett system heter det punktene sier, også retning og plan", navn[1] == ["Radiatorkurs nord", "Radiatorkurs sør", "Gulvvarmekurs", "Snøsmeltekurs", "Ventilasjonskurs"]
          and navn[5][:3] == ["Radiatorkurs plan 1", "Radiatorkurs plan 2", "Radiatorkurs plan 3"], str(navn))
    sjekk("vanlige anlegg: bare snøsmeltekursen ender i bakken", sider[1].count("coil/snowmelt.px") == 1 and sider[5].count("coil/snowmelt.px") == 1)
    sjekk("vanlige anlegg: en kurs med eget nummer er ikke hovedlinja for de neste", all(noder[2][f"320.00{n}"]["mor"] == "320.001" for n in (2, 3, 4)), str({k: v["mor"] for k, v in noder[2].items()}))
    har = lambda nr, fil, tagg: bool(re.search(rf"{fil}[^>]*{tagg}\b", re.sub(r"\$2f", "/", sider[nr])))
    sjekk("vanlige anlegg: det som står før veksleren, tegnes før veksleren", all(har(1, *q) for q in (("/sensor/", "RT411"), ("/sensor/", "RT511"), ("/valve/", "SB511"))) and "OE501" in sider[1])
    sjekk("vanlige anlegg: pumpa for varmtvannssirkulasjon står på sirkulasjonen", har(1, "/pump/(?:JP_left_|inc_V_)", "JP501"))
    sjekk("vanlige anlegg: kjelen heter det punktene kaller den, og har pumpa, føleren og ventilen sin", "Oljekjel" in sider[5] and [q["navn"] for q in noder[5]["320.001"]["kilder"]][0] == "Oljekjel"
          and all(har(5, *q) for q in (("/pump/", "JP409"), ("/sensor/", "RT409"), ("/valve/", "SB409"))), str(noder[5]["320.001"]["kilder"]))
    sjekk("vanlige anlegg: prosesskjøling med egen maskin er en kjølesentral, ikke en løs kurs", bool(noder[6]["350.001"]["kilder"]) and noder[6]["350.001"]["navn"] == "Prosesskjøling", str(noder[6]["350.001"]["navn"]))


def _ventiler(sjekk) -> None:
    """Every way a valve and a pump can be piped, on both kinds of plant."""
    import nabu_kilder
    import nabu_px as nx
    import nabu_sbmal
    if not nabu_kilder.har_modul():
        return
    l = [rad(f"320.001.{t}", ty, i, d) for i, (t, ty, d) in enumerate((("JP401.S", 3, "Sirkp. hovedstokk drift"), ("RT401.PV", 0, "Tur hovedstokk"), ("RT501.PV", 0, "Retur hovedstokk"), ("IE001.S", 3, "Elkjel drift")))]
    n = 2
    for jp in ("JP401", "JP501", ""):
        for sb in ("SB401", "SB501"):
            l += [rad(f"320.00{n}.{k}", ty, 100 * n + i, f"{d} radiatorkurs") for i, (k, ty, d) in enumerate(((jp + ".S", 3, "Pumpe"), (sb + ".C", 1, "Ventil"), ("RT401.PV", 0, "Tur"), ("RT501.PV", 0, "Retur"))) if k[0] != "."]
            n += 1
    l += [rad(f"360.001.{k}", ty, 900 + i, d) for i, (k, ty, d) in enumerate((("JV401.S", 3, "Tilluftsvifte"), ("JV501.S", 3, "Avtrekksvifte"), ("SB401.C", 1, "Varmebatteri ventil"), ("SB502.C", 1, "Kjølebatteri ventil"), ("JP401.S", 3, "Pumpe varmebatteri"),
                                                                                     ("RT401.PV", 0, "Tilluft")))]
    spec = lambda **v: {"anlegg": "Prøve", "enheter": [{"navn": "OU1", "rader": l}], "valg": {"energi": "samlet", "energiValgt": True, **v}}
    ror, sett = [], {}
    for v in ("", "3", "2b", "2"):
        b = nx.forhand(spec(ventiler=v, batterier={"3": "3v", "2": "2v"}.get(v, v)))["bilder"]
        e = b["320/Energisentral.px"]
        ror += [f"{v or 'auto'}: {q}" for q in kontroll(_farger(e["px"])) if "oppå hverandre" not in q]
        sett[v] = ({c["nr"]: (c["ventil"], c["side"], c["pumpested"], c["ventilSikker"]) for k in e["styring"]["koblinger"] for c in k["kurser"]}, e["px"].count("valve/manual_horizontal_up"), next(x["styring"] for n_, x in b.items() if n_.startswith("360/")))
    sjekk("ventiler: hvert rør treffer noe, enten de er 3-veis, 2-veis med bløder eller 2-veis", not ror, "; ".join(ror[:4]))
    auto = sett[""][0]
    sjekk("ventiler: nummeret sier hvilket rør, og resten er merket som gjettet", [auto[f"320.00{q}"] for q in range(2, 8)] == [("3", "tur", "tur", False), ("2b", "retur", "tur", False), ("3", "tur", "retur", False), ("2b", "retur", "retur", False),
          ("3", "tur", "", False), ("2", "retur", "", False)], str(auto))
    sjekk("ventiler: ett svar for alle gjelder alle, og bløderen tegnes med strupeventil", all(all(q[0] == v and q[3] for q in sett[v][0].values()) for v in ("3", "2b", "2")) and [sett[v][1] for v in ("3", "2b", "2")] == [0, 6, 0], str([sett[v][1] for v in sett]))
    sjekk("ventiler: batteriene følger sitt eget svar", [(sett[v][2]["varme"], sett[v][2]["kjol"], sett[v][2]["ventilSikker"]["varme"]) for v in ("3", "2b", "2")] == [("3v", "3v", True), ("2b", "2b", True), ("2v", "2v", True)] and sett[""][2]["ventilside"] == {"varme": "tur", "kjol": "retur"}, str(sett[""][2]))
    e = nx.forhand(spec(ventiler="3", sys={"320.003": {"ventil": "2b", "pumpeside": "retur"}}))["bilder"]["320/Energisentral.px"]["styring"]["koblinger"]
    k = {c["nr"]: c for q in e for c in q["kurser"]}
    sjekk("ventiler: det som sies om én kurs, går foran det som sies om alle", (k["320.003"]["ventil"], k["320.003"]["pumpested"], k["320.002"]["ventil"]) == ("2b", "retur", "3"), str(k["320.003"]))
    # the tank and the hot water, which vary just as much
    ror, tank, tapp = [], {}, {}
    for v in ("mellom", "tur", "retur"):
        s = vanlig(5)
        s["valg"]["sys"] = {"320.001": {"tank": v}}
        e = nx.forhand(s)["bilder"]["320/Energisentral.px"]
        ror += [f"tank {v}: {q}" for q in kontroll(_farger(e["px"])) if "oppå hverandre" not in q]
        tank[v] = [m for m in e["styring"]["mer"] if m["slag"] == "tank"]
    for v in ("veksler", "bereder", "begge"):
        for vvc in (True, False):
            s = vanlig(4)
            s["valg"]["sys"] = {"310.001": {"tappvarme": v, "vvc": vvc}}
            e = nx.forhand(s)["bilder"]["320/Energisentral.px"]
            ror += [f"tappevann {v} {vvc}: {q}" for q in kontroll(_farger(e["px"])) if "oppå hverandre" not in q]
            tapp[v, vvc] = ('text="Veksler"' in e["px"], "tank/horizontal_outlets" in e["px"], 'text="VVC"' in e["px"], "K.V sirk." in e["px"])
    sjekk("tank og tappevann: rørene treffer uansett hva som velges", not ror, "; ".join(ror[:4]))
    sjekk("tank og tappevann: valget er det som tegnes, og kaldtvann sirkulerer bare når noen sier det", [tank[v][0]["hvor"] for v in tank] == ["mellom", "tur", "retur"] and all(t[0]["sikker"] for t in tank.values())
          and tapp == {(v, c): (v != "bereder", v != "veksler", c, False) for v in ("veksler", "bereder", "begge") for c in (True, False)}, str(tapp))
    if not nabu_sbmal.har_maler():
        return
    ror, slag = [], []
    for v in ("", "3", "2b", "2"):
        s = lag(1)
        s["valg"] = {**(s.get("valg") or {}), "ventiler": v, "batterier": {"3": "3v", "2": "2v"}.get(v, v)}
        f = nx.forhand(s)
        ror += [f"{v or 'auto'} {n_}: {q}" for n_, b in f["bilder"].items() if n_.startswith("320/") for q in kontroll(b["px"])] + [f"{v} {n_}: {b['mangler']}" for n_, b in f["bilder"].items() if b["mangler"]]
        slag.append((next(b["styring"]["kurser"][0]["ventil"] for n_, b in f["bilder"].items() if n_.startswith("320/")), next(b["styring"]["varme"] for n_, b in f["bilder"].items() if n_.startswith("360/"))))
    ror_, tank_ = [], []
    for v in ("", "mellom", "tur", "retur"):
        s = lag(2)
        s["valg"] = {**(s.get("valg") or {}), "sys": {"sb|100501|320.001|tank": {"tank": v}} if v else {}}
        b = next(b for n_, b in nx.forhand(s)["bilder"].items() if n_.startswith("320/"))
        ror_ += [f"{v or 'auto'}: {q}" for q in kontroll(b["px"])]
        tank_.append([(m["hvor"], m["sikker"]) for m in b["styring"]["mer"]])
    sjekk("tank på Statsbygg-sidene: på tur, på retur eller mellom, og rørene treffer", not ror_ and tank_ == [[("mellom", False)], [("mellom", True)], [("tur", True)], [("retur", True)]], "; ".join(ror_[:3]) + str(tank_))
    sjekk("ventiler: Statsbygg-sidene kan kobles på de samme måtene", not ror and slag == [("2b", "3v"), ("3", "3v"), ("2b", "2b"), ("2", "2v")], "; ".join(ror[:3]) + str(slag))


def kjor(sjekk) -> None:
    _merker(sjekk)
    _bilder(sjekk)
    _vanlige(sjekk)
    _ventiler(sjekk)


if __name__ == "__main__":
    import sys
    svar = []
    kjor(lambda n, ok, d="": (svar.append(bool(ok)), print(("  ok  " if ok else "FEIL  ") + n + ("" if ok else "  " + str(d)[:900]))))
    sys.exit(0 if all(svar) else 1)
