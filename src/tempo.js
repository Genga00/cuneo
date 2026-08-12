#!/usr/bin/env node
'use strict';

/*
 * Macchina del tempo CUNEO: la differenza fra due anni d'imposta, e chi
 * l'ha prodotta.
 *
 * È il modulo che dimostra a schermo la tesi del progetto. Fra 2024 e 2026
 * non cambiano solo dei numeri: cambia quali istituti esistono e in che
 * punto della catena agiscono. Un motore con la matematica cablata dentro
 * il codice quel cambiamento non lo assorbe. Un motore che esegue istituti
 * dichiarati nel rulebook lo assorbe accendendo e spegnendo delle voci, e
 * questo file è la prova eseguibile: prende due rulebook, li fa girare
 * sullo stesso identico motore e attribuisce la differenza sul netto alla
 * parte di rulebook che l'ha prodotta.
 *
 * Come attribuisce, e perché così.
 * La catena è sequenziale: cambiare i contributi sposta l'imponibile, che
 * sposta l'IRPEF, che sposta le addizionali. Sommare le differenze voce per
 * voce non tornerebbe mai al totale, perché ogni voce eredita anche gli
 * effetti di quelle prima di lei. Qui la differenza si misura invece per
 * sostituzione progressiva: si parte dal rulebook dell'anno A, si sostituisce
 * una unità di cambiamento alla volta con quella dell'anno B, e dopo ogni
 * sostituzione si rilancia il motore. Lo scarto fra due misure consecutive è
 * l'effetto attribuito a quella unità. La somma degli effetti torna al
 * totale per costruzione, perché è una somma telescopica, e l'ultimo stato
 * intermedio è il rulebook B per intero.
 *
 * Il prezzo di questo metodo è dichiarato: l'attribuzione dipende
 * dall'ordine di sostituzione. Con istituti che interagiscono (una
 * detrazione limitata alla capienza dell'imposta, per esempio) invertire
 * l'ordine sposta qualche euro da una voce all'altra, mai il totale.
 * L'ordine scelto è quello della catena dichiarata in `rulebook.chain`,
 * cioè lo stesso in cui il motore esegue e in cui l'audit trail si legge.
 * Chi legge il risultato vede l'ordine dichiarato nel campo `ordine`.
 *
 * Che cosa è una unità di cambiamento. Le parti del rulebook che il motore
 * legge, prese così come stanno nel file: ogni istituto per conto suo,
 * perché l'istituto è l'unità di cui parla la tesi, e ogni sezione
 * strutturale (i parametri contributivi, gli scaglioni, i registri delle
 * addizionali, le convenzioni, il profilo datoriale) per conto suo. L'elenco
 * si costruisce dai due rulebook e non da una lista scritta a mano: un anno
 * nuovo con un istituto nuovo entra senza toccare questo file.
 *
 * Vincoli. V1: nessun numero di origine normativa qui dentro, nemmeno un
 * anno. V5: funzione pura, nessun DOM, nessuna stampa, nessuna
 * formattazione di valuta. Le spiegazioni che questo modulo produce non
 * contengono importi formattati: portano i valori grezzi in campi separati,
 * e chi disegna l'interfaccia li formatta. V6-V7: ogni parametro cambiato
 * viaggia con la sua fonte e il suo stato di verifica fino all'output.
 */

const { calcola } = require('./motore.js');
const { calcolaCostoAzienda } = require('./datore.js');
const { ETICHETTA_PUNTO } = require('./etichette.js');

// Chiavi di intestazione del rulebook: identificano il file, non entrano in
// nessun conto. Si copiano nello stato intermedio all'inizio, così l'ultimo
// stato coincide con il rulebook B per intero e il controllo di chiusura ha
// senso.
const METADATI = ['schema_version', 'tax_year'];

// A quale punto della catena appartiene una sezione strutturale del
// rulebook. Rispecchia le basi strutturali che `motore.js` calcola nei sei
// punti fissi: serve solo a mettere le unità in ordine di lettura, non
// entra in nessun calcolo. Una sezione non elencata qui finisce in coda,
// dichiarata come fuori dalla catena.
const SEZIONE_AL_PUNTO = {
  employee_contributions: 'employee_contributions',
  income_tax: 'gross_tax',
  local_surtaxes: 'local_surtaxes',
};

// Etichette italiane delle sezioni strutturali. Traducono le chiavi del
// rulebook, non introducono un nome di istituto: restano valide per
// qualunque anno.
const ETICHETTA_SEZIONE = {
  employee_contributions: 'Contributi del lavoratore, parametri strutturali',
  income_tax: 'IRPEF, scaglioni e aliquote',
  local_surtaxes: 'Addizionali locali, registri di regione e comune',
  conventions: 'Convenzioni di calcolo',
  employer_contributions: 'Contributi del datore, parametri del profilo aziendale',
  tfr: 'TFR, parametri di accantonamento',
  benefit_levers: 'Leve a fiscalità agevolata, lette e non applicate',
  case_profile: 'Profilo del caso modellato',
  chain: 'Ordine dei punti della catena',
};

/* ------------------------------------------------------------------ *
 * Utilità di confronto                                                *
 * ------------------------------------------------------------------ */

function clona(valore) {
  return JSON.parse(JSON.stringify(valore));
}

// I rulebook sono JSON puro generato dalla stessa struttura per tutti gli
// anni, quindi il confronto per serializzazione basta e non ha casi
// patologici. Se due rami uguali risultassero diversi per ordine di
// chiavi, l'unità entrerebbe nell'elenco con effetto nullo e nessun
// parametro cambiato, e verrebbe scartata dal filtro finale.
function uguali(a, b) {
  return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
}

function chiaviUnione(a, b) {
  const viste = [];
  for (const k of Object.keys(a || {})) viste.push(k);
  for (const k of Object.keys(b || {})) if (!viste.includes(k)) viste.push(k);
  return viste;
}

// Un nodo parametro del rulebook: un valore con la sua fonte accanto. È la
// foglia oltre la quale il confronto non scende, perché è l'unità che porta
// il riferimento normativo.
function eNodoParametro(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x) && Object.prototype.hasOwnProperty.call(x, 'value') && Object.prototype.hasOwnProperty.call(x, 'source');
}

// Chiavi che nel rulebook portano prosa e non un valore da calcolare. Una
// nota riscritta a parità di numeri è una precisazione per chi legge, e in
// un pannello che risponde a «cosa ha spostato il netto» sarebbe rumore:
// resta dichiarata a parte, con il suo percorso.
const CHIAVI_TESTUALI = ['note', 'label', 'description'];

function ultimoSegmento(percorso) {
  const pezzi = String(percorso).split('.');
  return pezzi[pezzi.length - 1].replace(/\[\d+\]$/, '');
}

function tipoValore(percorso, v) {
  // Solo le chiavi di prosa contano come testo. Una stringa che nomina una
  // grandezza (`eligibility.variable`, per dire) è struttura del calcolo e
  // resta fra i parametri, dove chi legge se la aspetta.
  if (CHIAVI_TESTUALI.indexOf(ultimoSegmento(percorso)) !== -1) return 'testo';
  if (v === undefined) return 'assente';
  if (typeof v === 'number') return 'numero';
  if (typeof v === 'boolean') return 'booleano';
  if (v === null) return 'nullo';
  if (typeof v === 'object') return 'struttura';
  return 'nome';
}

function eOggetto(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x);
}

// La fonte più vicina risalendo il ramo. Serve perché una foglia dentro una
// banda (l'aliquota del secondo scaglione, per dire) non porta un campo
// `source` proprio: ce l'ha la banda che la contiene. Senza questa eredità
// la riga più importante della macchina del tempo arriverebbe a schermo
// senza la sua norma, e V7 salterebbe proprio nel punto che conta.
function fonteEreditata(nodo, corrente) {
  return eOggetto(nodo) && nodo.source ? nodo.source : corrente;
}

/*
 * Scende in parallelo dentro due rami di rulebook e raccoglie le foglie che
 * differiscono, con il percorso che le identifica e la fonte del ramo B.
 *
 * Il sottoalbero `source` non si esplora: una fonte riscritta a parità di
 * valore cambia la provenienza e non il conto, e la macchina del tempo
 * risponde alla domanda «cosa ha spostato il numero». La fonte del nodo B
 * viaggia comunque con ogni differenza trovata, per eredità dal nodo che la
 * contiene, così il vincolo V7 resta soddisfatto anche qui.
 */
function differenzeFoglia(a, b, percorso, ctx) {
  const stato = ctx || { out: [], sourceA: null, sourceB: null };
  const out = stato.out;

  if (eNodoParametro(a) || eNodoParametro(b)) {
    const va = a === undefined ? undefined : a.value;
    const vb = b === undefined ? undefined : b.value;
    if (!uguali(va, vb)) {
      out.push({
        percorso,
        valore_a: va === undefined ? null : va,
        valore_b: vb === undefined ? null : vb,
        tipo: tipoValore(percorso, vb === undefined ? va : vb),
        source: (b && b.source) || stato.sourceB || (a && a.source) || stato.sourceA || null,
        source_precedente: (a && a.source) || stato.sourceA || null,
      });
    }
    return out;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    const la = Array.isArray(a) ? a : [];
    const lb = Array.isArray(b) ? b : [];
    if (la.length !== lb.length) {
      out.push({
        percorso: `${percorso}: quante voci`,
        valore_a: la.length,
        valore_b: lb.length,
        tipo: 'numero',
        source: stato.sourceB || stato.sourceA || null,
        source_precedente: stato.sourceA || null,
      });
    }
    const n = Math.max(la.length, lb.length);
    for (let i = 0; i < n; i++) differenzeFoglia(la[i], lb[i], `${percorso}[${i}]`, stato);
    return out;
  }

  // Un ramo che compare o sparisce si esplora lo stesso, con il lato assente
  // trattato come vuoto: così l'istituto che si accende produce righe
  // leggibili (la costante che passa da nessun valore a 440) invece di un
  // oggetto intero rovesciato in una riga sola.
  if (eOggetto(a) || eOggetto(b)) {
    const oa = eOggetto(a) ? a : {};
    const ob = eOggetto(b) ? b : {};
    const dentro = { out, sourceA: fonteEreditata(a, stato.sourceA), sourceB: fonteEreditata(b, stato.sourceB) };
    for (const k of chiaviUnione(oa, ob)) {
      if (k === 'source') continue;
      differenzeFoglia(oa[k], ob[k], percorso ? `${percorso}.${k}` : k, dentro);
    }
    return out;
  }

  if (!uguali(a, b)) {
    out.push({
      percorso,
      valore_a: a === undefined ? null : a,
      valore_b: b === undefined ? null : b,
      tipo: tipoValore(percorso, b === undefined ? a : b),
      source: stato.sourceB || stato.sourceA || null,
      source_precedente: stato.sourceA || null,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Unità di cambiamento                                                *
 * ------------------------------------------------------------------ */

/*
 * L'elenco delle parti sostituibili, in ordine di catena. Si costruisce dai
 * due rulebook: nessuna lista di istituti scritta a mano, nessun `if`
 * sull'anno. Un istituto presente in un anno solo entra lo stesso, e la sua
 * assenza dall'altro anno diventa una transizione dichiarata.
 */
function unitaDiCambiamento(rbA, rbB) {
  const unita = [];
  const sezioni = chiaviUnione(rbA, rbB).filter((k) => k !== 'institutes' && METADATI.indexOf(k) === -1);
  const istituti = chiaviUnione(rbA.institutes, rbB.institutes);
  const punti = (rbB.chain || rbA.chain || []).slice();

  const sezioniUsate = [];
  const istitutiUsati = [];

  function nuovaSezione(chiave, punto) {
    return {
      id: chiave,
      tipo: 'sezione',
      chiave,
      hook: punto || null,
      etichetta: ETICHETTA_SEZIONE[chiave] || chiave,
    };
  }

  function nuovoIstituto(chiave, punto) {
    const inst = (rbB.institutes && rbB.institutes[chiave]) || (rbA.institutes && rbA.institutes[chiave]);
    return {
      id: `institutes.${chiave}`,
      tipo: 'istituto',
      chiave,
      hook: punto || (inst ? inst.chain_hook : null),
      etichetta: inst && inst.label ? inst.label : chiave,
    };
  }

  for (const punto of punti) {
    for (const k of sezioni) {
      if (SEZIONE_AL_PUNTO[k] === punto) {
        unita.push(nuovaSezione(k, punto));
        sezioniUsate.push(k);
      }
    }
    for (const k of istituti) {
      const inst = (rbB.institutes && rbB.institutes[k]) || (rbA.institutes && rbA.institutes[k]);
      if (inst && inst.chain_hook === punto) {
        unita.push(nuovoIstituto(k, punto));
        istitutiUsati.push(k);
      }
    }
  }

  // Quello che non si aggancia a nessun punto della catena: le convenzioni,
  // il profilo datoriale, il TFR, le leve dichiarate e non applicate. Entra
  // in coda, con `hook` nullo, perché agisce fuori dai sei punti o su tutti.
  for (const k of sezioni) if (sezioniUsate.indexOf(k) === -1) unita.push(nuovaSezione(k, null));
  for (const k of istituti) if (istitutiUsati.indexOf(k) === -1) unita.push(nuovoIstituto(k, null));

  return unita;
}

function leggiUnita(rulebook, unita) {
  if (unita.tipo === 'istituto') return rulebook.institutes ? rulebook.institutes[unita.chiave] : undefined;
  return rulebook[unita.chiave];
}

function scriviUnita(rulebook, unita, valore) {
  if (unita.tipo === 'istituto') {
    if (!rulebook.institutes) rulebook.institutes = {};
    if (valore === undefined) delete rulebook.institutes[unita.chiave];
    else rulebook.institutes[unita.chiave] = clona(valore);
    return;
  }
  if (valore === undefined) delete rulebook[unita.chiave];
  else rulebook[unita.chiave] = clona(valore);
}

/* ------------------------------------------------------------------ *
 * Misura: le grandezze che la macchina del tempo confronta             *
 * ------------------------------------------------------------------ */

/*
 * Una misura è quello che si legge a schermo nelle tre viste: il netto del
 * lavoratore, il netto mensile medio, il costo per l'azienda, il cuneo. La
 * macchina del tempo chiama `calcolaCostoAzienda`, che chiama `calcola`, la
 * stessa catena delle viste. Nessun ricalcolo per conto proprio, per lo
 * stesso motivo per cui non ne fa `viste.js`.
 */
function misura(rulebook, input, employerParams) {
  // `calcolaCostoAzienda` restituisce del lavoratore solo il riepilogo, e
  // qui serve anche l'audit trail per attribuire le voci. La chiamata
  // diretta a `calcola` sullo stesso input dà lo stesso risultato, perché è
  // la stessa funzione pura che `calcolaCostoAzienda` usa dentro.
  const datore = calcolaCostoAzienda(rulebook, input, employerParams);
  const motore = calcola(rulebook, input);
  const totaliPunto = {};
  for (const punto of motore.chain) totaliPunto[punto.hook] = punto.total;
  return {
    net_annual: motore.net_annual,
    net_monthly_average: motore.net_monthly_average,
    total_cost_excluding_tfr: datore.total_cost_excluding_tfr,
    total_wedge: datore.wedge ? datore.wedge.total_wedge : null,
    totali_punto: totaliPunto,
    motore,
    datore,
  };
}

const GRANDEZZE = ['net_annual', 'net_monthly_average', 'total_cost_excluding_tfr', 'total_wedge'];

function differenzaMisure(a, b) {
  const out = {};
  for (const g of GRANDEZZE) out[g] = a[g] == null || b[g] == null ? null : b[g] - a[g];
  return out;
}

function sommaEffetti(voci, grandezza) {
  let totale = 0;
  for (const v of voci) if (v.effetto[grandezza] != null) totale += v.effetto[grandezza];
  return totale;
}

/* ------------------------------------------------------------------ *
 * Transizioni e spiegazioni                                           *
 * ------------------------------------------------------------------ */

function statoIstituto(rulebook, chiave) {
  const inst = rulebook.institutes ? rulebook.institutes[chiave] : undefined;
  if (!inst) return 'assente';
  return inst.active && inst.active.value === true ? 'attivo' : 'spento';
}

function transizioneIstituto(statoA, statoB) {
  if (statoA === 'assente' && statoB !== 'assente') return 'introdotto';
  if (statoA !== 'assente' && statoB === 'assente') return 'rimosso';
  if (statoA === 'spento' && statoB === 'attivo') return 'acceso';
  if (statoA === 'attivo' && statoB === 'spento') return 'spento';
  if (statoA === 'spento' && statoB === 'spento') return 'variato_a_riposo';
  return 'variato';
}

// Il valore che l'istituto ha prodotto in un anno, letto dall'audit trail
// del motore invece di essere ricalcolato. `null` quando l'istituto non
// esiste in quell'anno, zero quando esiste e non si applica.
function valoreIstitutoApplicato(motore, chiave) {
  for (const punto of motore.chain) {
    for (const trail of punto.institutes) {
      if (trail.key === chiave) return { applicato: trail.applied, valore: trail.value, direzione: trail.direction };
    }
  }
  return null;
}

/*
 * La spiegazione in parole. Non contiene importi: chi disegna
 * l'interfaccia ha gli importi nei campi `effetto`, `valore_a` e
 * `valore_b`, e li formatta secondo il proprio locale. Qui c'è solo il
 * fatto normativo, che è quello che la macchina del tempo deve far vedere.
 */
function spiegazioneIstituto(transizione, annoA, annoB, quantiParametri) {
  switch (transizione) {
    case 'introdotto':
      return `L'istituto non esiste nel rulebook del ${annoA} e compare in quello del ${annoB}.`;
    case 'rimosso':
      return `L'istituto esiste nel rulebook del ${annoA} e non compare più in quello del ${annoB}.`;
    case 'acceso':
      return `Dichiarato spento nel ${annoA}, attivo nel ${annoB}. Il motore lo esegue perché il rulebook lo accende, senza una riga di codice diversa.`;
    case 'spento':
      return `Attivo nel ${annoA}, dichiarato spento nel ${annoB}. Il rulebook non lo cancella: lo tiene scritto con la sua fonte e lo disattiva, così l'anno vecchio resta calcolabile.`;
    case 'variato_a_riposo':
      return `Spento in entrambi gli anni, con ${quantiParametri} parametri riscritti. Nessun effetto sul conto, per costruzione.`;
    default:
      return `Attivo in entrambi gli anni, con ${quantiParametri} parametri cambiati.`;
  }
}

function spiegazioneSezione(unita, quantiParametri) {
  const dove = unita.hook ? `nel punto «${ETICHETTA_PUNTO[unita.hook] || unita.hook}» della catena` : 'fuori dai sei punti della catena';
  return `Parametri strutturali ${dove}: ${quantiParametri} valori cambiati fra i due anni.`;
}

// La fonte che rappresenta la voce nel riepilogo. Per un istituto è quella
// che dichiara se è acceso o spento, perché è la norma che risponde alla
// domanda «cosa è cambiato». Per una sezione è quella del primo parametro
// cambiato.
function fonteRappresentativa(unita, nodoA, nodoB, parametri) {
  if (unita.tipo === 'istituto') {
    const attivoB = nodoB && nodoB.active ? nodoB.active.source : null;
    const attivoA = nodoA && nodoA.active ? nodoA.active.source : null;
    if (attivoB || attivoA) return attivoB || attivoA;
  }
  for (const p of parametri) if (p.source) return p.source;
  return null;
}

/* ------------------------------------------------------------------ *
 * Confronto fra due anni                                              *
 * ------------------------------------------------------------------ */

/*
 * Confronta due anni d'imposta sullo stesso input e attribuisce la
 * differenza alle parti di rulebook che l'hanno prodotta.
 *
 * `rulebookA` è l'anno di partenza, `rulebookB` quello di arrivo: gli
 * effetti hanno il segno di chi si sposta da A a B. `input` è lo stesso
 * oggetto che accetta `calcola`. `options.employerParams` è lo stesso
 * `{ total_employer_rate, inail_rate }` che accetta `calcolaCostoAzienda`:
 * se il chiamante impone un'aliquota datoriale, quella vale in entrambi gli
 * anni e la sezione datoriale del rulebook risulta senza effetto sul costo,
 * che è il comportamento giusto e va detto a chi legge.
 */
function confrontaAnni(rulebookA, rulebookB, input, options = {}) {
  const employerParams = options.employerParams;
  const annoA = rulebookA.tax_year;
  const annoB = rulebookB.tax_year;

  const misuraA = misura(rulebookA, input, employerParams);
  const misuraB = misura(rulebookB, input, employerParams);

  const ibrido = clona(rulebookA);
  for (const k of METADATI) if (Object.prototype.hasOwnProperty.call(rulebookB, k)) ibrido[k] = clona(rulebookB[k]);

  const unita = unitaDiCambiamento(rulebookA, rulebookB);
  const voci = [];
  const scartate = [];
  let precedente = misura(ibrido, input, employerParams);
  let inSospeso = [];

  for (const u of unita) {
    const nodoA = leggiUnita(rulebookA, u);
    const nodoB = leggiUnita(rulebookB, u);
    if (uguali(nodoA, nodoB)) continue;

    scriviUnita(ibrido, u, nodoB);

    let corrente;
    try {
      corrente = misura(ibrido, input, employerParams);
    } catch (errore) {
      // Uno stato intermedio può non essere un anno d'imposta valido: un
      // istituto di un anno può pretendere una convenzione che l'altro anno
      // non ha. Invece di inventare un numero, l'unità resta in sospeso e il
      // suo effetto si misura insieme alla prima sostituzione che riporta lo
      // stato dentro un rulebook eseguibile. La voce che ne esce lo dichiara.
      inSospeso.push({ unita: u, motivo: errore.message });
      continue;
    }

    const voce = costruisciVoce(u, inSospeso, nodoA, nodoB, precedente, corrente, rulebookA, rulebookB, misuraA, misuraB, annoA, annoB, scartate);
    if (voce) voci.push(voce);
    inSospeso = [];
    precedente = corrente;
  }

  // Se qualcosa è rimasto in sospeso alla fine, lo stato attuale è il
  // rulebook B per intero, quindi è eseguibile e la misura si chiude qui.
  if (inSospeso.length > 0) {
    const corrente = misura(ibrido, input, employerParams);
    const ultima = inSospeso[inSospeso.length - 1];
    const resto = inSospeso.slice(0, -1);
    const voce = costruisciVoce(
      ultima.unita,
      resto,
      leggiUnita(rulebookA, ultima.unita),
      leggiUnita(rulebookB, ultima.unita),
      precedente,
      corrente,
      rulebookA,
      rulebookB,
      misuraA,
      misuraB,
      annoA,
      annoB,
      scartate
    );
    if (voce) voci.push(voce);
    precedente = corrente;
  }

  const differenza = differenzaMisure(misuraA, misuraB);
  const residuo = {};
  for (const g of GRANDEZZE) residuo[g] = differenza[g] == null ? null : differenza[g] - sommaEffetti(voci, g);

  const catena = (rulebookB.chain || []).map((hook) => ({
    hook,
    etichetta: ETICHETTA_PUNTO[hook] || hook,
    totale_a: misuraA.totali_punto[hook] == null ? null : misuraA.totali_punto[hook],
    totale_b: misuraB.totali_punto[hook] == null ? null : misuraB.totali_punto[hook],
    delta: misuraA.totali_punto[hook] == null || misuraB.totali_punto[hook] == null ? null : misuraB.totali_punto[hook] - misuraA.totali_punto[hook],
  }));

  return {
    anno_a: annoA,
    anno_b: annoB,
    input,
    a: sintesi(misuraA),
    b: sintesi(misuraB),
    differenza,
    catena,
    voci,
    voci_senza_differenza: scartate,
    residuo,
    chiusura: chiusura(ibrido, rulebookB, unita, precedente, misuraB),
    ordine: 'catena',
    nota_metodo:
      'Ogni effetto è misurato sostituendo una parte del rulebook alla volta, nell\'ordine dei punti della catena, e rilanciando il motore. La somma degli effetti torna alla differenza totale per costruzione. Con istituti che si limitano a vicenda, un ordine di sostituzione diverso sposterebbe qualche euro da una voce all\'altra, mai il totale.',
  };
}

/*
 * Controllo di chiusura, e viaggia dentro il risultato invece di restare un
 * controllo del banco di prova: chi legge l'output lo vede.
 *
 * Dopo l'ultima sostituzione lo stato intermedio deve essere il rulebook di
 * arrivo, unità per unità, e la sua misura deve coincidere con quella
 * dell'anno di arrivo. Le due condizioni servono entrambe. Il solo netto non
 * basta: un'unità saltata che su questa RAL non sposta niente lascerebbe il
 * netto giusto e l'attribuzione incompleta, e su un'altra RAL lo stesso
 * salto produrrebbe un numero sbagliato senza dirlo.
 */
function chiusura(ibrido, rulebookB, unita, ultima, misuraB) {
  const nonAllineate = [];
  for (const u of unita) {
    if (!uguali(leggiUnita(ibrido, u), leggiUnita(rulebookB, u))) nonAllineate.push(u.id);
  }
  return {
    netto_ultima_sostituzione: ultima.net_annual,
    netto_anno_b: misuraB.net_annual,
    unita_non_allineate: nonAllineate,
    coincide: ultima.net_annual === misuraB.net_annual && nonAllineate.length === 0,
  };
}

function sintesi(m) {
  return {
    net_annual: m.net_annual,
    net_monthly_average: m.net_monthly_average,
    monthly_installments: m.motore.monthly_installments,
    total_cost_excluding_tfr: m.total_cost_excluding_tfr,
    total_wedge: m.total_wedge,
    totali_punto: m.totali_punto,
  };
}

/*
 * Ordine di rilevanza dei parametri cambiati dentro una voce. Prima il
 * campo che dice se l'istituto vive in quell'anno, poi i valori che passano
 * da un numero a un altro numero, infine le comparse e le sparizioni di
 * dettaglio, che quando un istituto si accende sono decine e ripetono in
 * piccolo quello che il primo campo ha già detto.
 */
const ORDINE_RILEVANZA = ['attivazione', 'valore_cambiato', 'dettaglio'];

function rilevanza(p) {
  if (ultimoSegmento(p.percorso) === 'active') return 'attivazione';
  if (typeof p.valore_a === 'number' && typeof p.valore_b === 'number') return 'valore_cambiato';
  return 'dettaglio';
}

function confrontoRilevanza(x, y) {
  return ORDINE_RILEVANZA.indexOf(x.rilevanza) - ORDINE_RILEVANZA.indexOf(y.rilevanza);
}

function costruisciVoce(u, inSospeso, nodoA, nodoB, precedente, corrente, rulebookA, rulebookB, misuraA, misuraB, annoA, annoB, scartate) {
  const foglie = differenzeFoglia(nodoA, nodoB, '');
  const parametri = foglie
    .filter((f) => f.tipo !== 'testo')
    .map((f) => Object.assign(f, { rilevanza: rilevanza(f) }))
    .sort(confrontoRilevanza);
  // Le note e le etichette riscritte restano dichiarate, con il solo
  // percorso: chi vuole leggerle apre il rulebook, e il pannello non si
  // riempie di prosa al posto dei numeri.
  const testi = foglie.filter((f) => f.tipo === 'testo').map((f) => ({ percorso: f.percorso }));
  const effetto = differenzaMisure(precedente, corrente);

  const voce = {
    id: u.id,
    tipo: u.tipo,
    chiave: u.chiave,
    hook: u.hook,
    etichetta_punto: u.hook ? ETICHETTA_PUNTO[u.hook] || u.hook : null,
    etichetta: u.etichetta,
    effetto,
    parametri,
    testi,
    misurata_insieme_a: inSospeso.map((s) => ({ id: s.unita.id, etichetta: s.unita.etichetta, motivo: s.motivo })),
  };

  if (u.tipo === 'istituto') {
    const statoA = statoIstituto(rulebookA, u.chiave);
    const statoB = statoIstituto(rulebookB, u.chiave);
    voce.stato_a = statoA;
    voce.stato_b = statoB;
    voce.transizione = transizioneIstituto(statoA, statoB);
    voce.valore_a = valoreIstitutoApplicato(misuraA.motore, u.chiave);
    voce.valore_b = valoreIstitutoApplicato(misuraB.motore, u.chiave);
    voce.spiegazione = spiegazioneIstituto(voce.transizione, annoA, annoB, parametri.length);
  } else {
    voce.transizione = 'variato';
    voce.spiegazione = spiegazioneSezione(u, parametri.length);
  }

  voce.source = fonteRappresentativa(u, nodoA, nodoB, parametri);
  voce.verification = voce.source ? voce.source.verification : null;

  // Una unità che risulta diversa senza un solo parametro cambiato e senza
  // effetto su nessuna grandezza è rumore di serializzazione: si dichiara
  // fuori dall'elenco invece di occupare una riga a schermo.
  const nessunEffetto = GRANDEZZE.every((g) => effetto[g] == null || effetto[g] === 0);
  if (parametri.length === 0 && nessunEffetto && voce.misurata_insieme_a.length === 0) {
    scartate.push({
      id: voce.id,
      etichetta: voce.etichetta,
      motivo: testi.length > 0 ? 'solo note o etichette riscritte, nessun valore cambiato' : 'differenza di forma senza parametri cambiati e senza effetto sul conto',
    });
    return null;
  }
  return voce;
}

module.exports = { confrontaAnni, unitaDiCambiamento, differenzeFoglia };
