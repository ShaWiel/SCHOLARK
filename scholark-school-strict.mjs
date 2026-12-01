import http from 'node:http';

const VERSION='20261007-school-global-v15';
const previousEmit=http.Server.prototype.emit;
const safeFetch=globalThis.fetch.bind(globalThis);
const OVERPASS=[
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter'
];
const SR_OFFICIAL_URL='https://gov.sr/wp-content/uploads/2022/10/Lijst-met-Scholen-Suriname-1.xlsx';
const COUNTRY_CODES={
  suriname:'SR',netherlands:'NL',nederland:'NL','united states':'US',usa:'US','united kingdom':'GB',uk:'GB',
  germany:'DE',duitsland:'DE',france:'FR',frankrijk:'FR',spain:'ES',spanje:'ES',portugal:'PT',italy:'IT',
  italië:'IT',italie:'IT',brazil:'BR',brazilië:'BR',brazilie:'BR',canada:'CA',australia:'AU',australië:'AU',
  india:'IN','south africa':'ZA','zuid-afrika':'ZA',guyana:'GY','trinidad & tobago':'TT','trinidad and tobago':'TT',
  jamaica:'JM',belgium:'BE',belgië:'BE',belgie:'BE'
};
let officialCache=null;
let officialPromise=null;
const discoveryCache=new Map();
const DISCOVERY_TTL=10*60*1000,DISCOVERY_CACHE_MAX=240;
const NEARBY_RADII=Object.freeze([25,50,100,150,250]),MAX_NEARBY_RADIUS=250,MIN_NEARBY_RESULTS=6;
const OVERPASS_CIRCUIT_MS=90*1000,OVERPASS_CIRCUIT_MAX=64,OVERPASS_PROVIDER_OUTAGE_MS=30*1000;
const overpassCircuits=new Map();
let overpassDownUntil=0,overpassLastFailures=[],overpassProviderDownUntil=0;
function overpassCircuitKey(query){return String(query||'').replace(/\s+/g,' ').slice(0,1200)}
function overpassCircuitGet(query){const key=overpassCircuitKey(query),row=overpassCircuits.get(key);if(!row)return null;if(row.until<=Date.now()){overpassCircuits.delete(key);return null}return row}
function refreshOverpassCircuitHealth(){const active=[...overpassCircuits.values()].filter(x=>x.until>Date.now());overpassDownUntil=active.length?Math.max(...active.map(x=>x.until)):0;if(!active.length)overpassLastFailures=[]}
function overpassCircuitSet(query,failures){const key=overpassCircuitKey(query);overpassCircuits.set(key,{until:Date.now()+OVERPASS_CIRCUIT_MS,failures:[...(failures||[])].slice(0,4)});while(overpassCircuits.size>OVERPASS_CIRCUIT_MAX)overpassCircuits.delete(overpassCircuits.keys().next().value);overpassLastFailures=[...(failures||[])].slice();refreshOverpassCircuitHealth()}
function overpassCircuitClear(query){overpassCircuits.delete(overpassCircuitKey(query));refreshOverpassCircuitHealth()}
function cacheDiscovery(key,value){discoveryCache.set(key,{at:Date.now(),value});while(discoveryCache.size>DISCOVERY_CACHE_MAX)discoveryCache.delete(discoveryCache.keys().next().value)}
const SRC_POLANEN='https://gov.sr/priority-social-projects-program-renovation-of-schools-phase-1/';
const SRC_TVET='https://gov.sr/beroepsonderwijs/scholen/';
const SRC_NUFFIC='https://www.nuffic.nl/onderwijssystemen/suriname/onderwijsinstellingen-en-opleidingen';
const SRC_NOVA='https://novasur.org/accreditatie-register/';
const SRC_HOEKSTEEN='https://hoeksteen.sr/';
const SRC_PRAKIKI='https://www.ppg.com/en-CH/about-ppg/new-paint-for-a-new-start';
const SRC_ECOIS='https://ecois.sr/portfolio/de-nieuwe-leerkracht-2/';
const SRC_CPI='https://cpisuriname.wordpress.com/about/';
const SRC_POLICY_2024='https://gov.sr/wp-content/uploads/2025/03/Nationaal-Onderwijsbeleidsplan-Suriname-2024-2031-DEF-1-Correct.docx.pdf';
const SURINAME_CURATED_RAW=[
  // Basisonderwijs / current supplements not reliably exposed by the 2022 workbook.
  {name:'J.H.N. Polanenschool',exact:['primary'],description:'Commewijnestraat 27 · Paramaribo · Basisonderwijs / GLO',city:'Paramaribo',district:'Paramaribo',phone:'+597 499108',source:'GOV.SR 2026 school project + current directory',sourceUrl:SRC_POLANEN,aliases:'O.S. Polanen 1; Polanenschool; Kweek-A'},
  {name:'Prakiki Kleuterschool',exact:['kindergarten'],description:'Commewijnestraat · Paramaribo · Kleuteronderwijs',city:'Paramaribo',district:'Paramaribo',phone:'+597 499317',source:'PPG + current public school/map directory',sourceUrl:SRC_PRAKIKI,aliases:'Prakiki School; Prakikischool; Prakiki kleuterschool'},
  {name:'De Hoeksteen Basisschool',exact:['primary'],description:'Paramaribo · Basisschool',city:'Paramaribo',district:'Paramaribo',website:'https://hoeksteen.sr/',source:'School website',sourceUrl:SRC_HOEKSTEEN},
  {name:'Kangoeroe Community School',exact:['kindergarten','primary'],description:'Edmundstraat 3-5 · Paramaribo · kinderopvang / basisonderwijs',city:'Paramaribo',district:'Paramaribo',website:'https://kangoeroeschool.com/',phone:'+597 430870',source:'Kangoeroe Community School official website',sourceUrl:'https://kangoeroeschool.com/over-ons/',aliases:'Kangaroo Community School; Kangoeroe School; KCS'},
  {name:'Nederlandse Basisschool Het Kleurenorkest',exact:['primary'],description:'Veldhuizenlaan 63 · Paramaribo · basisschool',city:'Paramaribo',district:'Paramaribo',phone:'+597 432120',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Nederlandse+Basisschool+Het+Kleurenorkest+Suriname'},
  {name:'Prinses Amalia Nederlandse Basisschool',exact:['primary'],description:'Wonglaan 35 · Paramaribo · basisschool',city:'Paramaribo',district:'Paramaribo',phone:'+597 430090',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Prinses+Amalia+Nederlandse+Basisschool+Suriname'},
  {name:'Basisschool De Cederboom',exact:['primary'],description:'Gravenberchstraat 2 · Paramaribo · basisschool',city:'Paramaribo',district:'Paramaribo',phone:'+597 493030',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Basisschool+De+Cederboom+Suriname'},

  // VOJ / MULO supplements and current names.
  {name:'MULO Waaldijkschool 1',exact:['mulo'],description:'Walterbursideweg · Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'GOV.SR 2026 school project',sourceUrl:SRC_POLANEN},
  {name:'MULO Waaldijkschool 2',exact:['mulo'],description:'Walterbursideweg · Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'GOV.SR 2026 school project',sourceUrl:SRC_POLANEN},
  {name:'MULO Hendrik Sylvesterschool',exact:['mulo'],description:'Henkielaan · Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'GOV.SR 2026 school project',sourceUrl:SRC_POLANEN,aliases:'H.G. Sylvester; Hendrik Sylvester MULO'},
  {name:'L. Schützschool',exact:['mulo'],description:'Paramaribo · VO / voormalige MULO-school',city:'Paramaribo',district:'Paramaribo',phone:'+597 474966',source:'Current school listing',sourceUrl:'https://www.schoolandcollegelistings.com/SR/Paramaribo/393104554120180/L.-Sch%C3%BCtzschool'},
  {name:'MULO Botromankiweg',exact:['mulo'],description:'Botromankiweg 57 · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 483113',source:'Current school listing',sourceUrl:'https://www.schoolandcollegelistings.com/SR/Paramaribo/106243045669029/Mulo-Botromankiweg'},
  {name:'Salvator V.O. School',exact:['mulo'],description:'Paramaribo · voormalig Salvator MULO',city:'Paramaribo',district:'Paramaribo',phone:'+597 459977',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Salvator+VO+school+Suriname',aliases:'Salvator MULO School'},
  {name:'Caprino Alendy M.U.L.O. School',exact:['mulo'],description:'Paramaribo · MULO / VOJ',city:'Paramaribo',district:'Paramaribo',phone:'+597 483130',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Caprino+Alendy+MULO+School+Suriname'},
  {name:'MULO Kerklaan',exact:['mulo'],description:'Kerklaan · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 531222',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Kerklaan+Suriname'},
  {name:'Openbare MULO Geyersvlijt',exact:['mulo'],description:'Amistraat · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 453840',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Geyersvlijt+Suriname'},
  {name:'Anton Resida MULO School',exact:['mulo'],description:'Commissaris Weytinghweg · Wanica',city:'',district:'Wanica',phone:'+597 338237',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Anton+Resida+MULO+School+Suriname'},
  {name:'Johannes Vrolijk School MULO',exact:['mulo'],description:'Lelydorp · Wanica',city:'Lelydorp',district:'Wanica',phone:'+597 366156',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Johannes+Vrolijk+School+MULO+Suriname'},
  {name:'MULO Schotelweg',exact:['mulo'],description:'Schotelweg · Wanica',city:'',district:'Wanica',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Schotelweg+Suriname'},
  {name:'MULO Kwatta',exact:['mulo'],description:'Kwatta / Sunny Point · Wanica',city:'Kwatta',district:'Wanica',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Kwatta+Suriname'},
  {name:'MULO Domburg',exact:['mulo'],description:'Domburg · Wanica',city:'Domburg',district:'Wanica',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Domburg+Suriname'},
  {name:'Wim Bos Verschuur MULO School',exact:['mulo'],description:'Boulangerstraat · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 464272',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Wim+Bos+Verschuur+MULO+School+Suriname'},
  {name:'MULO Hockey',exact:['mulo'],description:'Santoweg · Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Hockey+Suriname'},
  {name:'MULO Paranam',exact:['mulo'],description:'Paranam · Para',city:'Paranam',district:'Para',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Paranam+Suriname'},
  {name:'Savitrischool MULO',exact:['mulo'],description:'Suriname · Sanatan Dharm Bijzonder Onderwijs',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Savitrischool+MULO+Suriname'},
  {name:'MULO Mathoora',exact:['mulo'],description:'Sidodadiweg · Groningen · Saramacca',city:'Groningen',district:'Saramacca',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=MULO+Mathoora+Suriname'},
  {name:'Openbaar MULO Meerzorg',exact:['mulo'],description:'Meerzorg · Commewijne',city:'Meerzorg',district:'Commewijne',source:'Current public school directory',sourceUrl:'https://www.google.com/maps/search/?api=1&query=Openbaar+MULO+Meerzorg+Suriname'},

  // Current government TVET LBO/MBO directory.
  {name:'Selectaschool',exact:['lbo'],description:'Verlengde Weidestraat 23a · Centrum · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Swami Shradhanand',exact:['lbo'],description:'Nieuw Amsterdam · Commewijne',city:'Nieuw Amsterdam',district:'Commewijne',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'Oedayraisingh Varmaschool',exact:['lbo'],description:'Achillesstraat 2 · Rainville · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Ramdjanee',exact:['lbo'],description:'Bataviastraat 65 · Nickerie',city:'Nieuw Nickerie',district:'Nickerie',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Latour',exact:['lbo'],description:'Frigiterestraat · Latour · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 480090',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Atjoni',exact:['lbo'],description:'Atjoni · Sipaliwini',city:'Atjoni',district:'Sipaliwini',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'Surinaamse Technische School 1 (STS-1)',exact:['lbo'],description:'Passiebloemstraat 2 · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 401027',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Meerzorg',exact:['lbo'],description:'Commissaris Thurkowweg · Meerzorg · Commewijne',city:'Meerzorg',district:'Commewijne',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'H.J. Heilbronschool',exact:['lbo'],description:'Lotjessteeg 11c · Rainville · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 478393',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'Kaykoesyschool',exact:['lbo'],description:'Tjamelielaan 2 · Lelydorp · Wanica',city:'Lelydorp',district:'Wanica',phone:'+597 366026',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'LBO Albina',exact:['lbo'],description:'Albina · Marowijne',city:'Albina',district:'Marowijne',source:'GOV.SR 2026 school project',sourceUrl:SRC_POLANEN},
  {name:'LBO Hendrik Sylvesterschool',exact:['lbo'],description:'Henkielaan · Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'GOV.SR 2026 school project',sourceUrl:SRC_POLANEN},
  // Current 2026 GOV.SR vocational-school directory additions.
  {name:'Avond LBO SATS-Lelydorp',exact:['lbo'],description:'Tjamelielaan 2 · Lelydorp · LBO',city:'Lelydorp',district:'Wanica',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Avond LBO SATS-Meerzorg',exact:['lbo'],description:'Commissaris Thurkowweg 32 · Meerzorg · LBO/PO',city:'Meerzorg',district:'Commewijne',phone:'+597 401003',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Avond LBO SATS-Saramacca',exact:['lbo'],description:'Saramacca · LBO/PO',district:'Saramacca',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'J.G.A. Koendersschool',exact:['lbo'],description:'Marowijnestraat 12-14 · Beekhuizen · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Avond LBO SATS-Nickerie',exact:['lbo'],description:'Nieuw Nickerie · LBO',city:'Nieuw Nickerie',district:'Nickerie',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Barron',exact:['lbo'],description:'Lijnweg · Marowijne · LBO/PO',district:'Marowijne',phone:'+597 341315',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'H.J. de Vriesschool',exact:['lbo'],description:'Von Freyburg km 55 · Saramacca · LBO',district:'Saramacca',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'H.J de Vriesschool'},
  {name:'Avond LBO SATS-Klaaskreek',exact:['lbo'],description:'Klaaskreek · Brokopondo · LBO',city:'Klaaskreek',district:'Brokopondo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Pandit Kalidienschool',exact:['lbo'],description:'Commissaris Thurkowweg 6 · Commewijne · LBO',district:'Commewijne',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Surinaamse Technische School Nickerie (STS-N)',exact:['lbo'],description:'Van Pettenpolder · Nickerie · LBO/PO',district:'Nickerie',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'Surinaamse Technische School -Nickerie; STS-N'},
  {name:'LBO Brokopondo',exact:['lbo'],description:'Mamadamweg 24-25 · Brokopondo · LBO',city:'Brokopondo',district:'Brokopondo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'C.A. van Sypesteynschool',exact:['lbo'],description:'Mauriciusstraat 25-27 · Rainville · LBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 471570',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'L.A. Simonsschool',exact:['lbo'],description:'Verlengde Gemenelandsweg 270 · Flora · LBO/PO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'L.A.Simonsschool'},
  {name:'LBO Wit Santi',exact:['lbo'],description:'Jan Starkelaan 1 · Zanderij · LBO',city:'Zanderij',district:'Para',phone:'+597 325521',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Surinaamse Technische School 4 (STS-4)',exact:['lbo'],description:'Difoestraat · Blauwgrond · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Stoelmanseiland',exact:['lbo'],description:'Stoelmanseiland · Sipaliwini · LBO',city:'Stoelmanseiland',district:'Sipaliwini',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Beekhuyzen',exact:['lbo'],description:'Gronfolostraat 28 · Beekhuizen · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'LBO Beekhuizen'},
  {name:'Giovanni Montinischool',exact:['lbo'],description:'La Vigilante · Paranam · LBO',city:'Paranam',district:'Para',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'George Alexander Kortschool',exact:['lbo'],description:'La Vigilante · Paranam · LBO',city:'Paranam',district:'Para',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Openbare Nijverheidschool (ONS)',exact:['lbo'],description:'Dr. Samuel Kafiludistraat 64 · Paramaribo · LBO/PO',city:'Paramaribo',district:'Paramaribo',phone:'+597 497404',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Surinaamse Technische School 3 (STS-3)',exact:['lbo'],description:'Kankantriestraat 14 · Beekhuizen · LBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 402705',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Surinaamse Technische School 2 (STS-2)',exact:['lbo'],description:'Verlengde Jaggernath Lachmonstraat 180 · Tammenga · LBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 498290',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Avond LBO SATS/ATV Paramaribo',exact:['lbo'],description:'Passiebloemstraat · Paramaribo · LBO/PO',city:'Paramaribo',district:'Paramaribo',phone:'+597 401003',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Nw. Dominee',exact:['lbo'],description:'Nepveustraat 2 · Paramaribo · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'LBO Nieuwe Dominee'},
  {name:'Theodoor Judaschool',exact:['lbo'],description:'Zinniastraat 19-21 · Paramaribo · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Tata Colin',exact:['lbo'],description:'Gouverneurstraat · Coronie · LBO',district:'Coronie',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'LBO Hockey',exact:['lbo'],description:'Hockeystraat 31 · Latour · LBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 482111',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'Hockeyschool'},
  {name:'E.H. Cabellschool',exact:['lbo'],description:'Kwattaweg 636 · Weg naar Zee · LBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 436232',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Waaldijk College',exact:['lbo'],description:'Frederik Derbystraat · Paramaribo · LBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},

  {name:'AMTO Lelydorp',exact:['mbo'],description:'Tjammielaan · Lelydorp · MBO',city:'Lelydorp',district:'Wanica',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'Dep. IMEAO SGT',exact:['mbo'],description:'Mandoerweg · Tamanredjo · MBO',city:'Tamanredjo',district:'Commewijne',phone:'+597 356700',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'AMTO Saramacca',exact:['mbo'],description:'Von Freyburg km 55 · Saramacca · MBO',district:'Saramacca',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'AMTO Paramaribo',exact:['mbo'],description:'Mr. Jaggernath Lachmonstraat · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'IMEAO 2',exact:['mbo'],description:'Metaalstraat 2 · Beekhuizen · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 403113',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'AMTO Moengo',exact:['mbo'],description:'Lijnweg · Moengo · Marowijne',city:'Moengo',district:'Marowijne',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'IMEAO 5',exact:['mbo'],description:'Magentaweg · Koewarasan · Wanica',city:'Koewarasan',district:'Wanica',phone:'+597 348200',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'NATIN Paramaribo',exact:['mbo'],description:'J. Lachmonstraat 180-182 · Tammenga · Paramaribo',city:'Paramaribo',district:'Paramaribo',phone:'+597 490579',source:'MinOWC Directoraat Beroepsonderwijs',sourceUrl:SRC_TVET},
  {name:'AMTO Noord',exact:['mbo'],description:'Difoestraat · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'NATIN Nickerie',exact:['mbo'],description:'Aloepistraat 2-5 · Nieuw Nickerie · MBO',city:'Nieuw Nickerie',district:'Nickerie',phone:'+597 212411',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'NATIN Lelydorp',exact:['mbo'],description:'Mawarlaan 17 · Lelydorp · MBO',city:'Lelydorp',district:'Wanica',phone:'+597 6808019',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'MBO Para (IMEAO)',exact:['mbo'],description:'Joris Klasweg · Para · MBO',district:'Para',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'NATIN Mottonshoop',exact:['mbo'],description:'Iduweg 2 (Kasabaholoweg) · Tammenga · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 539190',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'NATIN Leysweg',exact:['mbo'],description:'Leysweg · Tammenga · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 498737',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'IMEAO 3',exact:['mbo'],description:'Noordpoolweg 11a · De Nieuwe Grond · MBO',district:'Wanica',phone:'+597 486116',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'IMEAO 1',exact:['mbo'],description:'Joli Coeurstraat 1 · Blauwgrond · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 452355',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'IMEAO Nickerie',exact:['mbo'],description:'Julianastraat 100 · Nieuw Nickerie · MBO',city:'Nieuw Nickerie',district:'Nickerie',phone:'+597 231573',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'AMTO Nickerie',exact:['mbo'],description:'Aloepistraat · Nieuw Nickerie · MBO',city:'Nieuw Nickerie',district:'Nickerie',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'IMEAO 4',exact:['mbo'],description:'Gitaarstraat 28 · Kwatta · MBO',city:'Kwatta',district:'Wanica',phone:'+597 437054',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},
  {name:'Vocational College Suriname (VCS)',exact:['mbo'],description:'Dr. S. Kafiludistraat · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET,aliases:'VCS'},
  {name:'Avond IMEAO',exact:['mbo'],description:'Passiebloemstraat 1 · Paramaribo · MBO',city:'Paramaribo',district:'Paramaribo',phone:'+597 401022',source:'MinOWC Directoraat Beroepsonderwijs 2026',sourceUrl:SRC_TVET},

  // Pedagogical institutes / teacher training. DNL is documented as a four-year MBO programme.
  {name:'Albert Cameron Instituut (ACI)',exact:['mbo'],description:'Metaalstraat 10 · Paramaribo · Pedagogisch instituut / De Nieuwe Leerkracht (MBO)',city:'Paramaribo',district:'Paramaribo',source:'ECOIS De Nieuwe Leerkracht',sourceUrl:SRC_ECOIS,aliases:'ACI; Albert Cameron Institute'},
  {name:'Christelijk Pedagogisch Instituut (CPI)',exact:['mbo'],description:'Nengrekopoestraat · Paramaribo · De Nieuwe Leerkracht (MBO)',city:'Paramaribo',district:'Paramaribo',phone:'+597 476544',website:'https://cpisuriname.wordpress.com/',source:'CPI official + ECOIS',sourceUrl:SRC_CPI,aliases:'CPI'},
  {name:'Pedagogisch Instituut Nickerie (PIN)',exact:['mbo'],description:'Julianastraat 100 · Nieuw Nickerie · De Nieuwe Leerkracht (MBO)',city:'Nieuw Nickerie',district:'Nickerie',source:'ECOIS + Nuffic',sourceUrl:SRC_ECOIS,aliases:'PIN; Kweekschool Nickerie'},
  {name:'Surinaams Pedagogisch Instituut (SPI)',exact:['mbo'],description:'Paramaribo · De Nieuwe Leerkracht / lerarenopleiding',city:'Paramaribo',district:'Paramaribo',website:'https://sites.google.com/view/spi-educatie/home',source:'SPI official + ECOIS',sourceUrl:SRC_ECOIS,aliases:'SPI; Surinaamse Pedagogische Instituut'},
  {name:'Avondopleiding De Nieuwe Leerkracht (ADNL)',exact:['mbo'],description:'Jaggernath Lachmonstraat · Paramaribo · avondopleiding leraren basisonderwijs',city:'Paramaribo',district:'Paramaribo',phone:'+597 498579',source:'Nuffic + current school listing',sourceUrl:SRC_NUFFIC,aliases:'ADNL; Avondopleiding voor de Onderwijzersakte'},

  // Current HAVO/VWO accreditation list published by Nuffic.
  {name:'Ad Fontes Lyceum',exact:['havo','vwo'],description:'Paramaribo · geaccrediteerd HAVO/VWO',city:'Paramaribo',district:'Paramaribo',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC,aliases:'Adfontes Lyceum; Ad Fontes; Advontis; Advantis'},
  {name:'Avond Havo/Vwo Lelydorp',exact:['havo','vwo'],description:'Lelydorp · Wanica',city:'Lelydorp',district:'Wanica',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Avond Havo/Vwo Nickerie',exact:['havo','vwo'],description:'Nieuw Nickerie · Nickerie',city:'Nieuw Nickerie',district:'Nickerie',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Avond Havo/Vwo Paramaribo',exact:['havo','vwo'],description:'Paramaribo',city:'Paramaribo',district:'Paramaribo',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Avond Havo Zuid-west',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Christelijk HAVO',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'H.A.V.O. III',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'HAVO-IV',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Henri Dahlbergschool',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Openbaar Atheneum',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Openbaar 3-jarig HAVO Talenprofiel',exact:['havo'],description:'Suriname · geaccrediteerd HAVO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Algemene Middelbare School (AMS)',exact:['vwo'],description:'Paramaribo · geaccrediteerd VWO',city:'Paramaribo',district:'Paramaribo',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Arthur Alex Hogendoorn Atheneum (AAHA)',exact:['vwo'],description:'Paramaribo · Particulier · geaccrediteerd VWO',city:'Paramaribo',district:'Paramaribo',source:'Nuffic + MinOWC 2026 exam results',sourceUrl:SRC_NUFFIC,aliases:'A.H.A. Atheneum; AHA Atheneum; A.A. Hoogendoorn Atheneum; A.A. Hoogedoorn Atheneum; Arthur Alex Hogendoorn Atheneum',metrics:{schoolYear:'2025-2026',directPassRate:93.5,directPassed:72,candidates:77,rejected:0,metricLabel:'Voorlopig VWO-eindexamenresultaat 2026',metricSource:'https://sun.sr/nieuws/lokaal/currie-resultaten-vwo-en-havo-examens-beter-dan-vorig-jaar?id=44345'}},
  {name:'E.P. Meyer Lyceum',exact:['vwo'],description:'Suriname · geaccrediteerd VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Kangoeroe High',exact:['vwo'],description:'Marinus van Doornstraat 6 · Paramaribo · geaccrediteerd VWO',city:'Paramaribo',district:'Paramaribo',website:'https://kangoeroeschool.com/kangoeroe-high/',phone:'+597 534147',source:'Nuffic + Kangoeroe High official website',sourceUrl:SRC_NUFFIC,aliases:'Kangaroo High; Kangoeroe middelbare school; KH'},
  {name:'Mr. Dr. J.C. de Miranda Lyceum',exact:['vwo'],description:'Passiebloemstraat 1 · Paramaribo · geaccrediteerd VWO',city:'Paramaribo',district:'Paramaribo',phone:'+597 401048',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Nassy Brouwer College',exact:['vwo'],description:'Paramaribo · geaccrediteerd VWO',city:'Paramaribo',district:'Paramaribo',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Hanover',exact:['havo','vwo'],description:'Suriname · geaccrediteerd HAVO/VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Henry Hassankhan',exact:['havo','vwo'],description:'Suriname · geaccrediteerd HAVO/VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Kwatta',exact:['havo','vwo'],description:'Kwatta · Wanica · geaccrediteerd HAVO/VWO',city:'Kwatta',district:'Wanica',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Maho',exact:['havo','vwo'],description:'Saramacca · geaccrediteerd HAVO/VWO',district:'Saramacca',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Moengotapoe',exact:['havo','vwo','mbo'],description:'Moengotapoe · Marowijne · geaccrediteerd HAVO/VWO',city:'Moengotapoe',district:'Marowijne',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Nickerie',exact:['havo','vwo'],description:'Nickerie · geaccrediteerd HAVO/VWO',district:'Nickerie',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Sanatan Dharm',exact:['havo','vwo'],description:'Suriname · geaccrediteerd HAVO/VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap Tamanredjo',exact:['havo','vwo'],description:'Tamanredjo · Commewijne · geaccrediteerd HAVO/VWO',city:'Tamanredjo',district:'Commewijne',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'Scholengemeenschap VOS Welgedacht C',exact:['havo','vwo'],description:'Welgedacht C · Wanica · geaccrediteerd HAVO/VWO',city:'Welgedacht C',district:'Wanica',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'V.W.O. 4',exact:['vwo'],description:'Suriname · geaccrediteerd VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'VWO4 - Dependence',exact:['vwo'],description:'Suriname · geaccrediteerd VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'VWO-Gitaarstraat',exact:['vwo'],description:'Gitaarstraat · Suriname · geaccrediteerd VWO',source:'Nuffic current accreditation overview',sourceUrl:SRC_NUFFIC},
  {name:'De Hoeksteen College',exact:['havo','vwo'],description:'Paramaribo · HAVO/VWO',city:'Paramaribo',district:'Paramaribo',website:'https://hoeksteen.sr/',source:'School website',sourceUrl:SRC_HOEKSTEEN},

  // Hoger onderwijs: institutions explicitly listed by Nuffic/NOVA as current higher-education providers.
  {name:'Anton de Kom Universiteit van Suriname (AdeKUS)',exact:['hbo','wo'],description:'Leysweg 86 · Paramaribo · HBO/WO',city:'Paramaribo',district:'Paramaribo',website:'https://www.uvs.edu/',source:'Nuffic + NOVA',sourceUrl:SRC_NUFFIC},
  {name:'Academie voor Hoger Kunst en Cultuuronderwijs (AHKCO)',exact:['hbo'],description:'Paramaribo · HBO',city:'Paramaribo',district:'Paramaribo',source:'Nuffic higher-education overview',sourceUrl:SRC_NUFFIC},
  {name:'Conservatorium van Suriname',exact:['hbo'],description:'Suriname · HBO muziek',source:'Nuffic higher-education overview',sourceUrl:SRC_NUFFIC},
  {name:'FHR Institute for Higher Education',exact:['hbo'],description:'Mr. F.H.R. Lim A Postraat 8-10 · Paramaribo · gespecialiseerde hogeronderwijsinstelling met geaccrediteerde bachelor- en masteropleidingen',city:'Paramaribo',district:'Paramaribo',website:'https://www.fhrinstitute.sr/',phone:'+597 425101',source:'Nuffic + NOVA current accreditation register',sourceUrl:SRC_NOVA,aliases:'FHR Institute for Social Studies; FHR'},
  {name:'Instituut voor de Opleiding van Leraren (IOL)',exact:['hbo'],description:'Leysweg 86 · Paramaribo · HBO lerarenopleiding',city:'Paramaribo',district:'Paramaribo',source:'Nuffic + NOVA',sourceUrl:SRC_NOVA},
  {name:'Lerarenopleiding Beroepsonderwijs (LOBO)',exact:['hbo'],description:'Suriname · HBO lerarenopleiding',website:'https://lobo.sr/',source:'Nuffic higher-education overview',sourceUrl:SRC_NUFFIC},
  {name:'Polytechnic College Suriname (PTC)',exact:['hbo'],description:'Paramaribo · HBO / University of Applied Sciences',city:'Paramaribo',district:'Paramaribo',website:'https://www.ptc.edu.sr/',phone:'+597 402509',source:'Nuffic + NOVA',sourceUrl:SRC_NOVA},
  {name:'Elsje Finck-Sanichar College (COVAB)',exact:['hbo'],description:'Suriname · HBO gezondheidszorg',website:'https://covab.sr/',source:'Nuffic + NOVA',sourceUrl:SRC_NOVA},
  {name:'Stichting Jeugdtandverzorging (JTV)',exact:['hbo'],description:'Suriname · HBO Oral Health Therapist',website:'https://jtvsuriname.com/',source:'Nuffic higher-education overview',sourceUrl:SRC_NUFFIC},
  {name:'University of Applied Science and Technology Suriname (UNASAT)',exact:['hbo'],description:'Suriname · geaccrediteerde HBO-opleidingen',source:'NOVA accreditation register',sourceUrl:SRC_NOVA},
  {name:'Institute of Management & Information Technology (IMIT)',exact:['hbo'],description:'Suriname · geaccrediteerde HBO-opleiding',source:'NOVA accreditation register',sourceUrl:SRC_NOVA},
  {name:'Hogeschool ABC',exact:['hbo'],description:'Suriname · geaccrediteerde HBO-opleidingen',source:'NOVA accreditation register',sourceUrl:SRC_NOVA},
  {name:'Netherlands Business Academy (NBA)',exact:['hbo'],description:'Suriname · geaccrediteerde bacheloropleiding',source:'NOVA accreditation register',sourceUrl:SRC_NOVA},
  {name:'Vanguard Community College',exact:['hbo'],description:'Suriname · geaccrediteerde bacheloropleidingen',source:'NOVA accreditation register',sourceUrl:SRC_NOVA},
  {name:'Janssen University of Applied Sciences',exact:['hbo'],description:'Suriname · geaccrediteerde bacheloropleidingen',source:'NOVA accreditation register',sourceUrl:SRC_NOVA}
];

const clean=v=>String(v??'').replace(/\u0000/g,'').replace(/\s+/g,' ').trim();
const low=v=>clean(v).toLowerCase();
const key=v=>low(v).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const json=(res,status,body)=>{if(res.headersSent)return;res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(body))};
const readJson=req=>new Promise((resolve,reject)=>{let raw='',size=0;req.setEncoding('utf8');req.on('data',c=>{size+=Buffer.byteLength(c);if(size>200000){reject(new Error('Payload too large'));req.destroy();return}raw+=c});req.on('end',()=>{try{resolve(raw?JSON.parse(raw):{})}catch(e){reject(e)}});req.on('error',reject)});
const rad=x=>x*Math.PI/180;
function distance(a,b,c,d){const R=6371,p=rad(c-a),q=rad(d-b),z=Math.sin(p/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(q/2)**2;return 2*R*Math.asin(Math.sqrt(z))}
function expectedCode(country){return COUNTRY_CODES[low(country)]||''}
function sameCode(a,b){return clean(a).toUpperCase()&&clean(a).toUpperCase()===clean(b).toUpperCase()}

async function timedFetch(url,init={},ms=22000){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),ms);try{return await safeFetch(url,{...init,signal:ctrl.signal})}finally{clearTimeout(timer)}}
async function geocode(country,city=''){
  const q=[city,country].filter(Boolean).join(', '),u=new URL('https://nominatim.openstreetmap.org/search');
  u.searchParams.set('format','jsonv2');u.searchParams.set('addressdetails','1');u.searchParams.set('limit','1');u.searchParams.set('q',q);
  const r=await timedFetch(u,{headers:{accept:'application/json','user-agent':'SCHOLARK/1.0 strict-school-search'}},9000);
  if(!r.ok)throw new Error('Geocoder HTTP '+r.status);
  const d=await r.json().catch(()=>null),row=d?.[0];if(!row)throw new Error('Place not found in selected country');
  const code=clean(row.address?.country_code).toUpperCase(),expected=expectedCode(country);
  if(expected&&code&&!sameCode(expected,code))throw new Error('The selected city/area is not in '+country);
  return{lat:Number(row.lat),lon:Number(row.lon),country:clean(row.address?.country||country),countryCode:code||expected,display:clean(row.display_name||q)};
}
async function reverseGeocode(lat,lon){
  try{
    const u=new URL('https://nominatim.openstreetmap.org/reverse');
    u.searchParams.set('format','jsonv2');u.searchParams.set('addressdetails','1');u.searchParams.set('zoom','10');u.searchParams.set('lat',String(lat));u.searchParams.set('lon',String(lon));
    const r=await timedFetch(u,{headers:{accept:'application/json','user-agent':'SCHOLARK/1.0 strict-school-location'}},6500);
    if(r.ok){
      const row=await r.json().catch(()=>null),a=row?.address||{},country=clean(a.country),countryCode=clean(a.country_code).toUpperCase(),city=clean(a.city||a.town||a.village||a.municipality||a.county||a.state_district||a.state);
      if(row&&countryCode)return{lat:Number(row.lat??lat),lon:Number(row.lon??lon),country,countryCode,city,display:clean(row.display_name||[city,country].filter(Boolean).join(', ')),provider:'Nominatim'};
    }
  }catch{}
  const u=new URL('https://photon.komoot.io/reverse');u.searchParams.set('lat',String(lat));u.searchParams.set('lon',String(lon));u.searchParams.set('limit','1');
  const r=await timedFetch(u,{headers:{accept:'application/json','user-agent':'SCHOLARK/1.0 strict-school-location'}},7000);
  if(!r.ok)throw new Error('Current location geocoders unavailable');
  const d=await r.json().catch(()=>null),f=d?.features?.[0],p=f?.properties||{},coords=f?.geometry?.coordinates||[],country=clean(p.country),countryCode=clean(p.countrycode||p.countryCode).toUpperCase(),city=clean(p.city||p.name||p.county||p.state);
  if(!f||!countryCode)throw new Error('Current location could not be resolved');
  return{lat:Number(coords[1]??lat),lon:Number(coords[0]??lon),country,countryCode,city,display:[p.name||p.city,p.state,country].map(clean).filter(Boolean).join(', '),provider:'Photon'};
}
async function resolveLocation(body){
  const lat=Number(body.lat),lon=Number(body.lon);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw new Error('Valid latitude and longitude are required');
  const place=await reverseGeocode(lat,lon);
  return{ok:true,...place};
}

async function resolveCenter(body,country,city){
  const lat=Number(body.lat),lon=Number(body.lon),provided=clean(body.countryCode).toUpperCase(),hasCoords=Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
  let expected=expectedCode(country),countryRoot=null;
  if(!expected){
    try{countryRoot=await geocode(country,'');expected=clean(countryRoot.countryCode).toUpperCase()}catch{}
  }
  // Exact user coordinates take precedence over the city label populated by
  // reverse geocoding. This keeps "Use my current location" truly local.
  if(hasCoords){
    let actualCode=provided,reverse=null;
    if(!actualCode){try{reverse=await reverseGeocode(lat,lon);actualCode=clean(reverse.countryCode).toUpperCase()}catch{}}
    if(!expected||!actualCode||sameCode(actualCode,expected)){
      return{lat,lon,country:reverse?.country||country,countryCode:actualCode||expected,city:clean(reverse?.city||city),display:reverse?.display||[city,country].filter(Boolean).join(', ')||country,mode:'coordinates'};
    }
  }
  if(city){
    const hit=await geocode(country,city),code=clean(hit.countryCode).toUpperCase();
    if(expected&&code&&!sameCode(expected,code))throw new Error('The selected city/area is not in '+country);
    return{...hit,countryCode:code||expected,mode:'city'};
  }
  const root=countryRoot||await geocode(country,'');
  return{...root,countryCode:clean(root.countryCode||expected).toUpperCase(),mode:'country'};
}

function levelSet(tags={},extra=''){
  const a=low(tags.amenity),n=low(tags.name||tags['name:en']||tags['name:local']||tags.operator),i=low(tags['isced:level']||tags.isced);
  const text=[n,low(extra),low(tags.education),low(tags.description),low(tags['school:level']),low(tags.grades),low(tags['education_level']),low(tags['operator:type']),low(tags.sheet)].join(' ');
  const out=new Set(),digits=new Set((i.match(/[0-8]/g)||[]));
  const rx={
    early:/preschool|pre-school|nursery|kindergarten|kleuterschool|kleuteronderwijs|kleuter|peuter|voorschool|early childhood|maternelle|infantil|pré-escolar|preescolar|przedszkole|anaokulu|детск(ий|ого) сад|дошколь|幼儿园|幼稚園|保育園|유치원|روضة|बालवाड़ी|बालवाडी|mầm non|taman kanak|tk\b|อนุบาล/,
    primary:/primary|elementary|basisschool|lagere school|\bglo\b|grundschule|école primaire|primaria|primário|primaria|szkoła podstawowa|ilkokul|начальн(ая|ої) школ|小学|小学校|초등학교|ابتدائ|प्राथमिक|tiểu học|sekolah dasar|\bsd\b|ประถม/,
    lower:/lower secondary|junior secondary|middle school|junior high|sekundarstufe i|collège|secondaria di i|\bvoj\b|secundair i|secondary i|senior phase|ortaokul|gimnazjum|основн(ая|ої) школ|初中|中学校|중학교|إعداد|متوسط|माध्यमिक|trung học cơ sở|sekolah menengah pertama|\bsmp\b|มัธยมต้น/,
    upper:/upper secondary|senior secondary|high school|sixth form|sekundarstufe ii|lycée|secondaria di ii|\bvos\b|grades? 9|grades? 10|grades? 11|grades? 12|fet\b|bachiller|liceum|lise\b|старш(ая|ої) школ|高中|高等学校|高校|고등학교|ثانو|उच्च माध्यमिक|trung học phổ thông|sekolah menengah atas|\bsma\b|มัธยมปลาย/,
    vocational:/technical|vocational|trade school|trade college|beroeps|technisch|polytechnic|\btvet\b|\bamto\b|ausbildung|profissional|professional institute|formación profesional|formation professionnelle|technikum|meslek|техникум|профес|职业|専門学校|전문대|مهني|تقني|व्यावसायिक|तकनीकी|cao đẳng|trung cấp|sekolah menengah kejuruan|\bsmk\b|อาชีว/,
    higher:/higher education|tertiary education|college of|institute of higher|university|universiteit|université|universität|universidad|università|faculty|faculteit|hogeschool|university of applied sciences|uniwersytet|akademia|üniversite|университет|університет|大学|대학교|대학|جامعة|كلية|विश्वविद्यालय|महाविद्यालय|đại học|universitas|มหาวิทยาลัย/
  };
  if(a==='kindergarten'||digits.has('0')||rx.early.test(text)){out.add('early');out.add('kindergarten')}
  if(digits.has('1')||rx.primary.test(text))out.add('primary');
  if(/\bmulo\b/.test(text)){out.add('lower_secondary');out.add('mulo')}
  if(/\blbo\b/.test(text)){out.add('lower_secondary');out.add('vocational');out.add('lbo')}
  if(digits.has('2')||rx.lower.test(text))out.add('lower_secondary');
  if(/\bhavo\b/.test(text)){out.add('upper_secondary');out.add('havo')}
  if(/\bvwo\b|atheneum|gymnasium|voorbereidend wetenschappelijk|pre[- ]?university|preuniversit/.test(text)){out.add('upper_secondary');out.add('vwo')}
  if(/\bnatin\b|\bimeao\b|kweekschool|\bmbo\b/.test(text)){out.add('upper_secondary');out.add('vocational');out.add('mbo')}
  if(digits.has('3')||digits.has('4')||rx.upper.test(text))out.add('upper_secondary');
  if(rx.vocational.test(text))out.add('vocational');
  if(/\bhbo\b|hogeschool|university of applied sciences/.test(text)){out.add('higher');out.add('hbo')}
  if(/\badekus\b|anton de kom|a?dekus/.test(text)){out.add('higher');out.add('wo')}
  if(a==='university'||digits.has('5')||digits.has('6')||digits.has('7')||digits.has('8')||rx.higher.test(text))out.add('higher');
  if(a==='university' || /university|universiteit|université|universität|universidad|università|uniwersytet|üniversite|университет|університет|大学|대학교|جامعة|विश्वविद्यालय|đại học|universitas|มหาวิทยาลัย/.test(text))out.add('wo');
  if(a==='college'&&!out.has('upper_secondary'))out.add('higher');
  if(a==='language_school'||/adult education|adult learning|continuing education|training centre|training center|professional learning|volwassenenonderwijs|formation continue|educación de adultos|erwachsenenbildung/.test(text))out.add('adult');
  if(a==='school'&&!out.size)out.add('school');
  return[...out];
}
function matchesLevel(levels,wanted){
  if(wanted==='all')return true;
  const set=new Set(levels||[]);
  if(wanted==='secondary'||wanted==='lower_secondary')return set.has('lower_secondary');
  if(wanted==='upper_secondary')return set.has('upper_secondary');
  if(wanted==='vocational')return set.has('upper_secondary')||(set.has('vocational')&&!set.has('lower_secondary'));
  if(wanted==='higher')return set.has('higher');
  if(wanted==='adult')return set.has('adult');
  if(wanted==='primary')return set.has('primary');
  if(wanted==='early'||wanted==='kindergarten')return set.has('kindergarten')||set.has('early');
  if(['mulo','lbo','havo','vwo','mbo','hbo','wo'].includes(wanted))return set.has(wanted);
  return set.has(wanted);
}
function publicLevel(levels){
  const s=new Set(levels||[]);
  if(s.has('wo'))return'wo';
  if(s.has('hbo'))return'hbo';
  if(s.has('mbo'))return'mbo';
  if(s.has('vwo'))return'vwo';
  if(s.has('havo'))return'havo';
  if(s.has('lbo'))return'lbo';
  if(s.has('mulo'))return'mulo';
  if(s.has('kindergarten'))return'kindergarten';
  if(s.has('higher'))return'higher';
  if(s.has('upper_secondary'))return'upper_secondary';
  if(s.has('lower_secondary'))return'secondary';
  if(s.has('vocational'))return'vocational';
  if(s.has('primary'))return'primary';
  if(s.has('early'))return'early';
  if(s.has('adult'))return'adult';
  return'school';
}
function curatedLevels(exact=[]){
  const out=new Set(exact);
  if(out.has('mulo'))out.add('lower_secondary');
  if(out.has('lbo')){out.add('lower_secondary');out.add('vocational')}
  if(out.has('havo')||out.has('vwo'))out.add('upper_secondary');
  if(out.has('mbo')){out.add('upper_secondary');out.add('vocational')}
  if(out.has('hbo')||out.has('wo'))out.add('higher');
  return[...out];
}
function curatedSurinameSchools(){
  return SURINAME_CURATED_RAW.map(row=>{
    const levels=curatedLevels(row.exact||[]);
    return{
      name:row.name,description:row.description||'',lat:null,lon:null,distance:null,
      website:row.website||'',phone:row.phone||'',email:row.email||'',
      source:row.source||'SCHOLARK verified Suriname supplement',sourceUrl:row.sourceUrl||'',
      level:publicLevel(levels),levels,levelDetail:levels.join(','),official:false,
      tags:{city:row.city||'',district:row.district||'',aliases:row.aliases||'',curated:'true','addr:country':'SR'},
      metrics:row.metrics||null,verifiedCurrent:true
    };
  });
}
function schoolNameMatch(row,query){
  const terms=key(query).split(' ').filter(Boolean);if(!terms.length)return true;
  const hay=key([row?.name,row?.description,row?.tags?.aliases,row?.tags?.schoolcode].filter(Boolean).join(' '));
  return terms.every(term=>hay.includes(term));
}

function canonicalSchoolIdentity(row){
  const hay=key([row?.name,row?.tags?.aliases].filter(Boolean).join(' '));
  if(/(^| )a h a atheneum( |$)/.test(hay)||/(arthur alex )?(hogendoorn|hoogendoorn|hoogedoorn) atheneum/.test(hay)){
    return {key:'arthur alex hogendoorn atheneum',name:'Arthur Alex Hogendoorn Atheneum (AAHA)'};
  }
  return {key:key(row?.name),name:clean(row?.name)};
}
const SURINAME_TAXONOMY={version:VERSION,kindergarten:'kleuteronderwijs_leerjaar_1_2',primary:'lagere_school_basisschool_leerjaar_3_8',mulo:'voj_mulo',lbo:'voj_lbo',havo:'vos_havo',vwo:'vos_vwo',mbo:'vos_mbo_natin_imeao_kweekschool',hbo:'higher_professional_hbo',wo:'university_wo_adekus',secondary:'lower_secondary',lower_secondary:'lower_secondary',upper_secondary:'upper_secondary',vocational:'vocational_generic',higher:'higher_generic',genericSchoolMatchesSpecific:false};

function normalized(e,pos){
  const t=e.tags||{},lat=Number(e.lat??e.center?.lat),lon=Number(e.lon??e.center?.lon),name=clean(t.name||t['name:en']||t.operator||t.ref);
  if(!name||!Number.isFinite(lat)||!Number.isFinite(lon))return null;
  const description=[t.description,t.operator,t['addr:street'],t['addr:housenumber'],t['addr:city']||t['addr:town']||t['addr:village']].filter(Boolean).map(clean).join(' · '),levels=levelSet({...t,name},description);
  return{name,description,lat,lon,distance:distance(pos.lat,pos.lon,lat,lon),website:clean(t.website||t['contact:website']),phone:clean(t.phone||t['contact:phone']),email:clean(t.email||t['contact:email']),source:'OpenStreetMap',level:publicLevel(levels),levels,levelDetail:levels.join(','),tags:{...t}};
}

function decodeHtml(s=''){return String(s).replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#x2F;/g,'/').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}
function cellCol(ref=''){const letters=String(ref).match(/^[A-Z]+/i)?.[0]?.toUpperCase()||'';let n=0;for(const ch of letters)n=n*26+(ch.charCodeAt(0)-64);return Math.max(0,n-1)}
function normHeader(v){return key(v)}
function xmlValue(raw){return decodeHtml(String(raw||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1'))}
function sharedStringsFrom(xml){return[...String(xml||'').matchAll(/<si\b[\s\S]*?<\/si>/gi)].map(m=>clean([...m[0].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map(x=>xmlValue(x[1])).join('')))}
function rowCells(rowXml,shared){const out=[];for(const m of String(rowXml||'').matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)){const attrs=m[1]||'',body=m[2]||'',ref=(attrs.match(/\br="([^"]+)"/i)||[])[1]||'',type=(attrs.match(/\bt="([^"]+)"/i)||[])[1]||'';let value='';if(type==='inlineStr')value=[...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map(x=>xmlValue(x[1])).join(' ');else{const raw=(body.match(/<v>([\s\S]*?)<\/v>/i)||[])[1]??'';value=type==='s'?shared[Number(raw)]??'':xmlValue(raw)}out[cellCol(ref)]=clean(value)}return out}
async function officialSurinameSchools(){
  if(officialCache&&Date.now()-officialCache.at<6*60*60*1000)return officialCache.rows;
  if(officialPromise)return officialPromise;
  officialPromise=(async()=>{
    try{
      const response=await timedFetch(SR_OFFICIAL_URL,{headers:{accept:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','user-agent':'SCHOLARK/1.0 strict-school-roster'}},16000);
      if(!response.ok)throw new Error('Official school roster HTTP '+response.status);
      const buffer=Buffer.from(await response.arrayBuffer());if(buffer.length<1000||buffer.length>20*1024*1024)throw new Error('Official school roster returned an unexpected file size');
      const mod=await import('jszip'),JSZip=mod.default||mod,zip=await JSZip.loadAsync(buffer,{checkCRC32:false});
      const sharedXml=await zip.file('xl/sharedStrings.xml')?.async('string').catch(()=>''),shared=sharedStringsFrom(sharedXml||''),workbook=await zip.file('xl/workbook.xml')?.async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
      if(!workbook||!rels)throw new Error('Official school workbook structure is incomplete');
      const targets={};for(const m of rels.matchAll(/<Relationship\b([^>]*)\/?>(?:<\/Relationship>)?/gi)){const attrs=m[1]||'',id=(attrs.match(/\bId="([^"]+)"/i)||[])[1],target=(attrs.match(/\bTarget="([^"]+)"/i)||[])[1];if(id&&target)targets[id]=target.replace(/^\//,'')}
      const sheets=[];for(const m of workbook.matchAll(/<sheet\b([^>]*)\/?>(?:<\/sheet>)?/gi)){const attrs=m[1]||'',name=xmlValue((attrs.match(/\bname="([^"]+)"/i)||[])[1]||''),rid=(attrs.match(/\br:id="([^"]+)"/i)||[])[1];let target=targets[rid]||'';if(target&&!target.startsWith('xl/'))target='xl/'+target.replace(/^\.\//,'');if(name&&target)sheets.push({name,target})}
      const rows=[];
      for(const sheet of sheets){
        const xml=await zip.file(sheet.target)?.async('string');if(!xml)continue;
        const parsed=[...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)].map(m=>rowCells(m[1],shared));let headerIndex=-1,header=[];
        for(let i=0;i<Math.min(parsed.length,25);i++){const normalized=parsed[i].map(normHeader);if(normalized.some(x=>/schoolnaam|school name|naam school/.test(x))||(normalized.some(x=>x==='schoolcode')&&normalized.some(x=>/adres|address/.test(x)))){headerIndex=i;header=normalized;break}}
        if(headerIndex<0)continue;
        const find=patterns=>header.findIndex(h=>patterns.some(p=>p.test(h))),nameCol=find([/^schoolnaam$/,/^school name$/,/^naam school$/]),codeCol=find([/schoolcode/,/^code$/]),addressCol=find([/^adres$/,/address/]),districtCol=find([/district/]),phoneCol=find([/telefoon/,/contactnummer/,/phone/]),denomCol=find([/denominatie/,/religie/,/denomination/]);
        if(nameCol<0)continue;let lastDistrict='';
        for(let i=headerIndex+1;i<parsed.length;i++){
          const row=parsed[i],name=clean(row[nameCol]);if(!name||/^totaal|^total/i.test(name))continue;
          const district=clean(districtCol>=0?row[districtCol]:'')||lastDistrict;if(district)lastDistrict=district;
          const address=clean(addressCol>=0?row[addressCol]:''),phone=clean(phoneCol>=0?row[phoneCol]:''),denomination=clean(denomCol>=0?row[denomCol]:''),code=clean(codeCol>=0?row[codeCol]:'');
          const description=[address,district,denomination,code?'Schoolcode '+code:''].filter(Boolean).join(' · '),tags={district,sheet:sheet.name,schoolcode:code,denomination},levels=levelSet({...tags,name},description);
          rows.push({name,description,lat:null,lon:null,distance:null,website:'',phone,email:'',source:'MinOWC official school list',sourceUrl:SR_OFFICIAL_URL,level:publicLevel(levels),levels,levelDetail:levels.join(','),official:true,tags});
        }
      }
      const cleanRows=mergeRows(rows);if(!cleanRows.length)throw new Error('Official school workbook contained no readable school rows');
      officialCache={at:Date.now(),rows:cleanRows};console.log('[SCHOLARK] Strict school official Suriname roster ready · '+cleanRows.length+' records');return cleanRows;
    }catch(e){console.warn('[SCHOLARK] Strict school official roster unavailable: '+clean(e?.message||e));return[]}
    finally{officialPromise=null}
  })();
  return officialPromise;
}
function officialLocationMatch(row,city){
  if(!city)return true;const c=key(city),district=key(row.tags?.district),hay=key([row.name,row.description,row.tags?.district].filter(Boolean).join(' '));
  if(!c)return true;if(district===c)return true;if(hay.includes(c))return true;if(c.length>=5&&district&&(c.includes(district)||district.includes(c)))return true;return false;
}
function mergeRows(rows){
  const map=new Map();
  for(const raw of rows){
    const identity=canonicalSchoolIdentity(raw),k=identity.key;if(!k)continue;
    const row={...raw,name:identity.name||raw.name};
    const prev=map.get(k);
    if(!prev){map.set(k,{...row,levels:[...new Set(row.levels||[])]});continue}
    const levels=[...new Set([...(prev.levels||[]),...(row.levels||[])])],lat=Number.isFinite(Number(prev.lat))?prev.lat:row.lat,lon=Number.isFinite(Number(prev.lon))?prev.lon:row.lon,d=prev.distance!=null?prev.distance:row.distance;
    const officialDescription=prev.official?prev.description:(row.official?row.description:'');
    map.set(k,{...prev,...row,name:identity.name||prev.name||row.name,lat,lon,distance:d,website:prev.website||row.website||'',phone:prev.phone||row.phone||'',email:prev.email||row.email||'',description:row.verifiedCurrent?(row.description||prev.description):(officialDescription||prev.description||row.description),source:[prev.source,row.source].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(' + '),official:!!(prev.official||row.official),verifiedCurrent:!!(prev.verifiedCurrent||row.verifiedCurrent),metrics:row.metrics||prev.metrics||null,tags:{...(prev.tags||{}),...(row.tags||{})},levels,level:publicLevel(levels),levelDetail:levels.join(',')});
  }
  return[...map.values()];
}

async function overpassEndpoint(endpoint,query,timeoutMs){
  const r=await timedFetch(endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded;charset=UTF-8',accept:'application/json','user-agent':'SCHOLARK/1.0 strict-school-search'},body:'data='+encodeURIComponent(query)},timeoutMs);
  if(!r.ok)throw new Error('HTTP '+r.status);
  const d=await r.json().catch(()=>null);if(!Array.isArray(d?.elements))throw new Error('invalid JSON');
  return{elements:d.elements,endpoint};
}
async function overpass(query){
  if(Date.now()<overpassProviderDownUntil){
    const e=new Error('OpenStreetMap school providers temporarily unavailable');e.failures=['provider-outage',...overpassLastFailures.slice(0,3)];throw e;
  }
  const circuit=overpassCircuitGet(query);
  if(circuit){
    const e=new Error('OpenStreetMap school provider circuit open for this search');e.failures=['circuit-open',...(circuit.failures||[]).slice(0,3)];throw e;
  }
  const failures=[];
  try{
    const first=await overpassEndpoint(OVERPASS[0],query,5000);overpassProviderDownUntil=0;overpassCircuitClear(query);return first;
  }catch(e){failures.push(OVERPASS[0]+' '+clean(e?.name==='AbortError'?'timeout':e?.message||e))}
  const backupFailures=[];
  try{
    const winner=await Promise.any(OVERPASS.slice(1).map(async endpoint=>{
      try{return await overpassEndpoint(endpoint,query,6000)}
      catch(e){backupFailures.push(endpoint+' '+clean(e?.name==='AbortError'?'timeout':e?.message||e));throw e}
    }));
    overpassProviderDownUntil=0;overpassCircuitClear(query);return winner;
  }catch{}
  failures.push(...backupFailures);overpassProviderDownUntil=Date.now()+OVERPASS_PROVIDER_OUTAGE_MS;overpassCircuitSet(query,failures);
  const e=new Error('Strict country school sources unavailable');e.failures=failures;throw e;
}
function countryAreaQuery(country,countryCode,pos,radius,countryWide,forceName=false,includeNearbyCountries=false){
  const around=`(around:${Math.round(radius*1000)},${pos.lat},${pos.lon})`;
  if(includeNearbyCountries&&!countryWide){
    return`[out:json][timeout:20];(nwr["amenity"~"kindergarten|school|college|university|language_school"]${around};nwr["building"="school"]${around};nwr["office"="educational_institution"]${around};);out center tags 1800;`;
  }
  const iso=clean(countryCode).toUpperCase().replace(/[^A-Z]/g,'').slice(0,2),safeName=clean(country).replace(/["\\]/g,''),scope=countryWide?'(area.country)':`(area.country)${around}`;
  const area=!forceName&&iso?`area["ISO3166-1"="${iso}"]["boundary"="administrative"]->.country;`:`area["name"="${safeName}"]["boundary"="administrative"]->.country;`;
  return`[out:json][timeout:20];${area}(nwr["amenity"~"kindergarten|school|college|university|language_school"]${scope};nwr["building"="school"]${scope};nwr["office"="educational_institution"]${scope};);out center tags 1800;`;
}

function fallbackTerms(level='all'){
  const map={
    kindergarten:['kindergarten','preschool'],
    early:['kindergarten','preschool'],
    primary:['primary school','elementary school'],
    secondary:['secondary school','middle school'],
    lower_secondary:['middle school','junior secondary school'],
    upper_secondary:['high school','senior secondary school'],
    vocational:['vocational school','technical college'],
    higher:['university','college'],
    adult:['adult education','training center']
  };
  return map[level]||['school','university','college','kindergarten'];
}
function fallbackQueries(country,city,center,level='all',nameQuery=''){
  const place=city||(!String(center?.display||'').toLowerCase().includes(String(country||'').toLowerCase())?center?.display:'')||country;
  const out=[];
  if(nameQuery)out.push([nameQuery,place,country].filter(Boolean).join(', '));
  for(const term of fallbackTerms(level))out.push([term,place,country].filter(Boolean).join(', '));
  return [...new Set(out.map(clean).filter(Boolean))].slice(0,5);
}
async function nominatimSchoolFallback(country,city,center,countryCode,countryWide,level='all',nameQuery=''){
  const rows=[],queries=fallbackQueries(country,city,center,level,nameQuery);
  for(let qi=0;qi<queries.length;qi++){
    try{
      const u=new URL('https://nominatim.openstreetmap.org/search');u.searchParams.set('format','jsonv2');u.searchParams.set('addressdetails','1');u.searchParams.set('limit','50');
      const nearbyTerm=!countryWide&&qi===0?(nameQuery||fallbackTerms(level)[0]||'school'):queries[qi];u.searchParams.set('q',nearbyTerm);
      if(countryCode)u.searchParams.set('countrycodes',countryCode.toLowerCase());
      if(!countryWide&&Number.isFinite(center?.lat)&&Number.isFinite(center?.lon)){
        const latSpan=2.8,cos=Math.max(.25,Math.cos(Number(center.lat)*Math.PI/180)),lonSpan=Math.min(6,2.8/cos);
        u.searchParams.set('viewbox',[Number(center.lon)-lonSpan,Number(center.lat)+latSpan,Number(center.lon)+lonSpan,Number(center.lat)-latSpan].join(','));u.searchParams.set('bounded','1');
      }
      const r=await timedFetch(u,{headers:{accept:'application/json','user-agent':'SCHOLARK/1.0 global-school-fallback'}},5500);if(!r.ok)continue;
      const data=await r.json().catch(()=>[]);
      for(const x of data||[]){
        const code=clean(x.address?.country_code).toUpperCase();if(countryCode&&code&&!sameCode(countryCode,code))continue;
        const lat=Number(x.lat),lon=Number(x.lon),name=clean(x.name||String(x.display_name||'').split(',')[0]);if(!name||!Number.isFinite(lat)||!Number.isFinite(lon))continue;
        const raw=clean(x.type)+' '+clean(x.category)+' '+clean(x.display_name),amenity=/university/i.test(raw)?'university':/college/i.test(raw)?'college':/kindergarten|preschool/i.test(raw)?'kindergarten':'school';
        const tags={name,amenity,'addr:country':code};const levels=levelSet(tags,clean(x.display_name));
        rows.push({name,description:clean(x.display_name),lat,lon,distance:countryWide?null:distance(center.lat,center.lon,lat,lon),website:'',phone:'',email:'',source:'OpenStreetMap search fallback',level:publicLevel(levels),levels,levelDetail:levels.join(','),tags});
      }
    }catch{}
    if(mergeRows(rows).length>=(countryWide?18:6))break;
    if(qi+1<queries.length)await new Promise(r=>setTimeout(r,1050));
  }
  return mergeRows(rows);
}
async function photonSchoolFallback(country,city,center,countryCode,countryWide,level='all',nameQuery=''){
  const rows=[],queries=fallbackQueries(country,city,center,level,nameQuery);
  for(let qi=0;qi<queries.length;qi++){
    try{
      const u=new URL('https://photon.komoot.io/api/');u.searchParams.set('q',!countryWide&&qi===0?(nameQuery||fallbackTerms(level)[0]||'school'):queries[qi]);u.searchParams.set('limit','50');
      if(!countryWide&&Number.isFinite(center?.lat)&&Number.isFinite(center?.lon)){u.searchParams.set('lat',String(center.lat));u.searchParams.set('lon',String(center.lon))}
      const r=await timedFetch(u,{headers:{accept:'application/json','user-agent':'SCHOLARK/1.0 photon-school-fallback'}},7000);if(!r.ok)continue;
      const d=await r.json().catch(()=>null);
      for(const f of d?.features||[]){
        const p=f?.properties||{},coords=f?.geometry?.coordinates||[],lat=Number(coords[1]),lon=Number(coords[0]),code=clean(p.countrycode||p.countryCode).toUpperCase(),name=clean(p.name||p.street||p.city);
        if(countryCode&&code&&!sameCode(countryCode,code))continue;if(!name||!Number.isFinite(lat)||!Number.isFinite(lon))continue;
        const raw=[p.osm_value,p.type,p.name,p.city,p.state].map(clean).join(' '),amenity=/university/i.test(raw)?'university':/college/i.test(raw)?'college':/kindergarten|preschool/i.test(raw)?'kindergarten':'school';
        const tags={name,amenity,'addr:country':code,city:clean(p.city)};const levels=levelSet(tags,raw);
        rows.push({name,description:[p.street,p.housenumber,p.city,p.state,p.country].map(clean).filter(Boolean).join(' · '),lat,lon,distance:countryWide?null:distance(center.lat,center.lon,lat,lon),website:'',phone:'',email:'',source:'Photon / OpenStreetMap fallback',level:publicLevel(levels),levels,levelDetail:levels.join(','),tags});
      }
    }catch{}
    if(mergeRows(rows).length>=(countryWide?18:6))break;
    if(qi+1<queries.length)await new Promise(r=>setTimeout(r,180));
  }
  return mergeRows(rows);
}
// A named directory entry should remain discoverable even if its city geocoder is temporarily unavailable.
// No radius or coordinate claim is made without a geocoded center; GPS and cross-border requests still require their original resolution path.
function curatedDirectoryFallback(body,country,city,level,nameQuery,requestedRadius){
  if(expectedCode(country)!=='SR'||!city||!nameQuery||body.includeNearbyCountries===true||body.lat!=null||body.lon!=null)return null;
  const provided=clean(body.countryCode).toUpperCase();
  if(provided&&provided!=='SR')return null;
  const cityKey=key(city);
  const rows=curatedSurinameSchools().filter(row=>key(row.tags?.city)===cityKey&&matchesLevel(row.levels,level)&&schoolNameMatch(row,nameQuery));
  if(!rows.length)return null;
  rows.sort((a,b)=>a.name.localeCompare(b.name));
  return {ok:true,strictCountry:true,includeNearbyCountries:false,country,city,level,name:nameQuery,radius:requestedRadius,requestedRadius,autoRadius:false,expandedRadius:false,radiusStepsTried:[],national:false,countryWide:false,degraded:true,searchMode:'city-directory',center:{lat:null,lon:null,countryCode:'SR',display:city+', '+country},provider:'SCHOLARK verified current Suriname supplement',sourceStatus:[{source:'SCHOLARK verified current Suriname supplement',ok:true,count:rows.length},{source:'City geocoder',ok:false}],count:rows.length,schools:rows.slice(0,1500),taxonomy:SURINAME_TAXONOMY};
}
async function discover(body){
  const country=clean(body.country||'Suriname')||'Suriname',city=clean(body.city),level=clean(body.level||'all').toLowerCase(),nameQuery=clean(body.name),autoRadius=body.autoRadius===true,requestedRadius=Math.max(25,Math.min(MAX_NEARBY_RADIUS,Number(body.radius)||25));
  let center;
  try{center=await resolveCenter(body,country,city)}
  catch(error){const directory=curatedDirectoryFallback(body,country,city,level,nameQuery,requestedRadius);if(directory)return directory;throw error}
  const resolvedCity=clean(city||center.city),includeNearbyCountries=body.includeNearbyCountries===true&&center.mode!=='country';
  let radius=autoRadius?NEARBY_RADII[0]:requestedRadius;
  if(!Number.isFinite(center.lat)||!Number.isFinite(center.lon))throw new Error('Selected place could not be resolved');
  const countryCode=clean(center.countryCode||expectedCode(country)).toUpperCase(),countryWide=center.mode==='country',isSuriname=/^suriname$/i.test(country)||countryCode==='SR',national=isSuriname&&countryWide;
  const cacheKey=[key(country),key(city),level,key(nameQuery),autoRadius?'auto':radius,includeNearbyCountries?'crossborder':'same-country',countryCode,center.mode,Math.round(center.lat*100),Math.round(center.lon*100)].join('|'),cached=discoveryCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<DISCOVERY_TTL)return{...cached.value,cached:true};

  const sourceStatus=[];
  if(isSuriname&&nameQuery){
    const curatedFast=curatedSurinameSchools().filter(x=>officialLocationMatch(x,city)&&matchesLevel(x.levels,level)&&schoolNameMatch(x,nameQuery));
    if(curatedFast.length){
      curatedFast.sort((a,b)=>a.name.localeCompare(b.name));
      const value={ok:true,strictCountry:!includeNearbyCountries,includeNearbyCountries,country,city,level,name:nameQuery,radius,national,countryWide,searchMode:countryWide?'country-wide':center.mode,center:{lat:center.lat,lon:center.lon,countryCode,display:center.display},provider:'SCHOLARK verified current Suriname supplement',sourceStatus:[{source:'SCHOLARK verified current Suriname supplement',ok:true,count:curatedFast.length}],count:curatedFast.length,schools:curatedFast.slice(0,1500),taxonomy:SURINAME_TAXONOMY};
      cacheDiscovery(cacheKey,value);return value;
    }
  }

  const officialPromiseForRequest=isSuriname?officialSurinameSchools():Promise.resolve([]);
  let rows=[],provider=includeNearbyCountries?'OpenStreetMap nearby cross-border search':'OpenStreetMap country-boundary search',radiusStepsTried=[],overpassUnavailable=false;
  const radii=countryWide?[radius]:(autoRadius?NEARBY_RADII.filter(x=>x>=radius):[radius]);
  for(const step of radii){
    radius=step;radiusStepsTried.push(step);
    try{
      const o=await overpass(countryAreaQuery(country,countryCode,center,step,countryWide,false,includeNearbyCountries));
      sourceStatus.push({source:o.endpoint,ok:true,count:o.elements.length,mode:countryWide?'country-wide':'nearby',radius:step});
      rows=o.elements.map(e=>normalized(e,center)).filter(Boolean).filter(x=>countryWide||x.distance==null||x.distance<=step+1);
      if(rows.length>=MIN_NEARBY_RESULTS||countryWide||!autoRadius)break;
    }catch(e){
      sourceStatus.push(...(e.failures||[]).map(source=>({source,ok:false,radius:step})));rows=[];overpassUnavailable=true;break;
    }
  }
  if(!rows.length&&countryCode&&!overpassUnavailable){
    try{
      const byName=await overpass(countryAreaQuery(country,countryCode,center,radius,countryWide,true,includeNearbyCountries));
      sourceStatus.push({source:byName.endpoint+' name-boundary',ok:true,count:byName.elements.length,mode:countryWide?'country-wide':'nearby',radius});
      rows=byName.elements.map(e=>normalized(e,center)).filter(Boolean);
    }catch(e){sourceStatus.push(...(e.failures||[]).map(source=>({source,ok:false,radius})));overpassUnavailable=true}
  }

  if(!rows.length||rows.length<(countryWide?12:6)){
    const [nominatim,photon]=await Promise.all([
      nominatimSchoolFallback(country,resolvedCity,center,includeNearbyCountries?'':countryCode,countryWide,level,nameQuery),
      photonSchoolFallback(country,resolvedCity,center,includeNearbyCountries?'':countryCode,countryWide,level,nameQuery)
    ]);
    sourceStatus.push({source:'Nominatim school fallback',ok:nominatim.length>0,count:nominatim.length});
    sourceStatus.push({source:'Photon school fallback',ok:photon.length>0,count:photon.length});
    const mergedFallback=mergeRows([...rows,...nominatim,...photon]);
    if(mergedFallback.length){rows=mergedFallback;provider=(provider==='OpenStreetMap country-boundary search'&&sourceStatus.some(x=>x.ok&&/overpass/i.test(x.source||'')))?provider+' + resilient fallbacks':'Resilient global school discovery';}
  }

  if(countryWide)rows=rows.map(x=>({...x,distance:null}));
  else rows=rows.filter(x=>x.distance==null||x.distance<=Math.min(MAX_NEARBY_RADIUS,radius)+1);

  const nearbySupplementMatch=row=>{
    if(countryWide)return true;
    if(city)return officialLocationMatch(row,city);
    if(Number.isFinite(Number(row?.lat))&&Number.isFinite(Number(row?.lon)))return distance(center.lat,center.lon,Number(row.lat),Number(row.lon))<=Math.min(MAX_NEARBY_RADIUS,radius)+1;
    return false;
  };
  const officialAll=await officialPromiseForRequest,official=officialAll.filter(nearbySupplementMatch);
  if(official.length){rows=mergeRows([...official,...rows]);provider='MinOWC official school list + '+provider;sourceStatus.unshift({source:'MinOWC official school list',ok:true,count:official.length})}
  else rows=mergeRows(rows);

  if(isSuriname){
    const curated=curatedSurinameSchools().filter(nearbySupplementMatch);
    rows=mergeRows([...curated,...rows]);
    if(curated.length)sourceStatus.unshift({source:'SCHOLARK verified current Suriname supplement',ok:true,count:curated.length});
  }

  const genericAllowed=!isSuriname&&['kindergarten','primary','secondary','lower_secondary','upper_secondary','vocational'].includes(level);
  rows=rows.filter(x=>matchesLevel(x.levels,level)||(genericAllowed&&x.level==='school'));
  if(nameQuery)rows=rows.filter(x=>schoolNameMatch(x,nameQuery));
  rows.sort((a,b)=>countryWide?String(a.name||'').localeCompare(String(b.name||'')):(a.distance??9999)-(b.distance??9999)||a.name.localeCompare(b.name));

  const successfulSources=sourceStatus.filter(x=>x.ok),degraded=!successfulSources.some(x=>/overpass|kumi|private\.coffee|overpass-api|nchc/i.test(String(x.source||'')));
  const value={ok:true,strictCountry:!includeNearbyCountries,includeNearbyCountries,global:true,resolvedCountry:center.country||country,country,city,level,name:nameQuery,radius:countryWide?radius:Math.min(MAX_NEARBY_RADIUS,radius),requestedRadius,autoRadius:!countryWide&&autoRadius,expandedRadius:!countryWide&&autoRadius&&radius>NEARBY_RADII[0],radiusStepsTried,national,countryWide,degraded,searchMode:countryWide?'country-wide':center.mode,center:{lat:center.lat,lon:center.lon,countryCode,display:center.display},provider,sourceStatus,count:rows.length,schools:rows.slice(0,1500),taxonomy:SURINAME_TAXONOMY};
  cacheDiscovery(cacheKey,value);
  console.log(`[SCHOLARK] Global school search ${country}${city?', '+city:''} · mode ${value.searchMode} · level ${level}${nameQuery?' · name '+nameQuery:''} · ${rows.length} matches · country ${countryCode||'unknown'} · official ${official.length}`);
  return value;
}

http.Server.prototype.emit=function(type,...args){
  if(type!=='request')return previousEmit.call(this,type,...args);
  const[req,res]=args;let pathname='';try{pathname=new URL(req.url||'/','http://localhost').pathname}catch{return previousEmit.call(this,type,...args)}
  if(req.method==='POST'&&pathname==='/api/schools/location'){
    readJson(req).then(resolveLocation).then(x=>json(res,200,x)).catch(e=>json(res,422,{ok:false,error:clean(e?.message||e)}));return true;
  }
  if(req.method==='GET'&&pathname==='/api/schools/health'){
    json(res,200,{ok:true,strictCountry:true,global:true,countryWideWithoutCity:true,nearbyWithCoordinates:true,adaptiveNearbyRadius:{steps:NEARBY_RADII,maxKm:MAX_NEARBY_RADIUS,minResults:MIN_NEARBY_RESULTS},countryBoundaryDefault:true,nearbyCountriesOptIn:true,citySearch:true,dynamicCountryCodes:true,currentLocationResolve:true,coordinateCountryValidation:true,searchCacheEntries:discoveryCache.size,overpassCircuitOpen:[...overpassCircuits.values()].some(x=>x.until>Date.now()),overpassCircuitCount:[...overpassCircuits.values()].filter(x=>x.until>Date.now()).length,overpassProviderOutage:Date.now()<overpassProviderDownUntil,overpassProviderRetryAt:overpassProviderDownUntil||null,overpassCircuitRetryAt:overpassDownUntil||null,version:VERSION,providers:['OpenStreetMap country-boundary search','OpenStreetMap Nominatim school fallback','MinOWC official Suriname school list','SCHOLARK verified current Suriname supplement','Photon geocoder fallback'],levels:{kindergarten:'Kleuterschool / Kleuteronderwijs · Leerjaar 1–2 · 4–6 jaar',primary:'Lagere school / Basisschool · Leerjaar 3–8 · 6–12 jaar',mulo:'VOJ · MULO · 12–16 jaar',lbo:'VOJ · LBO · 12–16 jaar',havo:'VOS · HAVO · 16–18 jaar',vwo:'VOS · VWO · 16–19 jaar',mbo:'VOS · MBO · NATIN / IMEAO / Kweekschool · 16–20+ jaar',hbo:'Hoger Onderwijs · HBO · 18/19+ jaar',wo:'Hoger Onderwijs · WO / Universiteit · AdeKUS · 19+ jaar',early:'ISCED 0 / early childhood',secondary:'lower secondary / VOJ',upper_secondary:'upper secondary / VOS',vocational:'vocational generic',higher:'higher education generic',adult:'adult/professional learning'},officialRoster:{configured:true,cached:!!officialCache,count:officialCache?.rows?.length||0},curatedSupplement:{count:SURINAME_CURATED_RAW.length,includesPolanen:SURINAME_CURATED_RAW.some(x=>/J\.H\.N\. Polanenschool/i.test(x.name)),includesPrakiki:SURINAME_CURATED_RAW.some(x=>/Prakiki Kleuterschool/i.test(x.name)),includesAAHA:SURINAME_CURATED_RAW.some(x=>/Arthur Alex Hogendoorn Atheneum/i.test(x.name)),includesKangoeroe:SURINAME_CURATED_RAW.some(x=>/Kangoeroe High/i.test(x.name)),includesAdFontes:SURINAME_CURATED_RAW.some(x=>/Ad Fontes Lyceum/i.test(x.name)),includesNatinNickerie:SURINAME_CURATED_RAW.some(x=>/NATIN Nickerie/i.test(x.name)),includesWaaldijkCollege:SURINAME_CURATED_RAW.some(x=>/Waaldijk College/i.test(x.name)),includesCPI:SURINAME_CURATED_RAW.some(x=>/Christelijk Pedagogisch Instituut/i.test(x.name)),includesSPI:SURINAME_CURATED_RAW.some(x=>/Surinaams Pedagogisch Instituut/i.test(x.name)),includesVCS:SURINAME_CURATED_RAW.some(x=>/Vocational College Suriname/i.test(x.name))},researchBaseline:{source:SRC_POLICY_2024,year:2024,generalAndSecondaryTotal:597,gradeBands:{years1to8:373,years9to12:163,years13to16:61},higherInstitutesApprox:30,note:'MinOWC count is by education type, not school buildings.'}});return true;
  }
  if(req.method==='GET'&&pathname==='/api/schools/vwo-health'){
    officialSurinameSchools().then(rows=>{
      const vwo=rows.filter(x=>matchesLevel(x.levels,'vwo'));
      const hogendoorn=vwo.filter(x=>/hogendoorn\s+atheneum/i.test(clean(x.name))||/arthur.*hogendoorn/i.test(clean(x.name)));
      json(res,200,{ok:true,version:VERSION,vwoEnabled:true,vwoCount:vwo.length,hogendoornDetected:hogendoorn.length>0,hogendoorn:hogendoorn.slice(0,5).map(x=>({name:x.name,levels:x.levels,source:x.source}))});
    }).catch(e=>json(res,503,{ok:false,vwoEnabled:true,error:clean(e?.message||e),version:VERSION}));return true;
  }
  if(req.method==='POST'&&pathname==='/api/schools/search'){
    readJson(req).then(discover).then(x=>json(res,200,x)).catch(e=>json(res,400,{ok:false,strictCountry:true,error:clean(e?.message||e),version:VERSION}));return true;
  }
  return previousEmit.call(this,type,...args);
};

const officialRosterWarmupDelays=[2200,14000,45000];
for(const delay of officialRosterWarmupDelays){
  const timer=setTimeout(()=>{if(!officialCache)officialSurinameSchools().catch(()=>{})},delay);
  timer.unref?.();
}
setTimeout(async()=>{
  const taxonomyOk=[
    levelSet({amenity:'school',name:'北京市第一小学'}).includes('primary'),
    levelSet({amenity:'school',name:'東京高等学校'}).includes('upper_secondary'),
    levelSet({amenity:'school',name:'مدرسة ابتدائية'}).includes('primary'),
    levelSet({amenity:'university',name:'विश्वविद्यालय'}).includes('higher')
  ].every(Boolean);
  try{
    const nearby=await discover({country:'Japan',city:'Tokyo',level:'all',radius:12});
    const ok=taxonomyOk&&nearby.ok&&nearby.count>0;
    console.log('[SCHOLARK] Global school discovery self-test '+(ok?'PASS':'WARN')+' · multilingual taxonomy '+(taxonomyOk?'PASS':'WARN')+' · Tokyo nearby '+nearby.count+' · '+(nearby.degraded?'degraded fallback':'primary providers'));
  }catch(e){console.warn('[SCHOLARK] Global school discovery self-test WARN · taxonomy '+(taxonomyOk?'PASS':'WARN')+' · '+clean(e?.message||e))}
},6200);
console.log('[SCHOLARK] Strict school country + level search '+VERSION+' ready');