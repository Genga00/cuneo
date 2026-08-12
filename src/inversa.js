#!/usr/bin/env node
'use strict';

/*
 * Inversa CUNEO: dal netto obiettivo alla RAL.
 *
 * Il motore è monotono a tratti. Il netto cresce con il lordo quasi
 * ovunque, ma alcuni istituti a soglia secca lo fanno scendere in un
 * punto preciso, quando un lavoratore perde un beneficio attraversando
 * una soglia di un solo euro. Una ricerca binaria che ignori questo fatto
 * trova un punto qualsiasi della funzione e lo restituisce come se fosse
 * l'unico: un risultato plausibile e falso.
 *
 * Questa inversa non presume la monotonia. La verifica prima di usarla.
 * Percorre il dominio della RAL e lo spezza nei tratti in cui il netto
 * non scende mai, isolando i gradini che scopre lungo la strada, senza
 * sapere in anticipo dove cadono né a quale istituto appartengono. Poi
 * cerca il netto obiettivo dentro ciascun tratto con una ricerca
 * dimezzata, valida perché dentro un tratto la funzione è davvero
 * monotona non decrescente.
 *
 * Tre esiti possibili.
 * Un solo tratto contiene il netto obiettivo: la RAL è quella, univoca.
 * Più tratti lo contengono: più RAL diverse producono lo stesso netto,
 * per effetto dei tratti che si sovrappongono dopo un gradino. La
 * funzione restituisce la più bassa, perché a parità di netto costa meno
 * all'azienda, e dichiara l'ambiguità con le alternative trovate.
 * Nessun tratto lo contiene: il netto obiettivo cade in un buco lasciato
 * da un gradino. La funzione dichiara l'irraggiungibilità e indica il
 * netto raggiungibile appena sotto e appena sopra, con le RAL che li
 * producono.
 *
 * Vincoli rispettati.
 * V1: nessun numero di origine normativa nel codice. Le costanti qui
 * sotto sono strutturali: dominio di ricerca, passo di scansione,
 * tolleranza di convergenza, limite di iterazioni. Il commento su
 * ciascuna dice perché quel valore.
 * V4: zero dipendenze. Solo `src/motore.js` e i moduli nativi di Node.
 * V5: funzione pura. Nessun accesso al DOM, nessuna lettura di input da
 * terminale, nessuna stampa, nessuna formattazione valuta.
 * V6-V7: il risultato porta la sua provenienza fino in fondo. Tolleranza
 * usata, numero di iterazioni della ricerca dimezzata, dominio e passo
 * della scansione che ha isolato i tratti, e il risultato completo del
 * motore per ogni RAL restituita, con lo stesso audit trail della catena
 * diretta.
 *
 * Il file non riscrive il motore. Chiama `calcola` come una scatola nera
 * e la interroga ripetutamente. Se il motore cambiasse in modo da rendere
 * questa ricerca impossibile o inaffidabile, il posto giusto per dirlo è
 * il ritorno di chi scrive questo file, non una modifica silenziosa qui
 * dentro.
 */

const { calcola } = require('./motore.js');

/* ------------------------------------------------------------------ *
 * Costanti strutturali                                               *
 * ------------------------------------------------------------------ */

const RAL_FLOOR = 0; // il dominio di ricerca non scende sotto zero: una RAL negativa non ha senso

// Limite superiore di default del dominio di ricerca. Lo stesso dominio
// che `test/run.js` percorre nei controlli di sanità del motore: è il
// campo su cui la monotonia a tratti della funzione è già verificata
// riga per riga. Oltre questo limite l'inversa resta corretta ma va
// invocata con un `ralMax` esplicito più alto.
const DEFAULT_RAL_CEILING = 300000;

// Passo della scansione che individua i tratti monotoni. Un euro è la
// stessa granularità con cui `test/run.js` ha già dimostrato di non
// perdere alcun gradino su tutto il dominio 0-300.000: non un dato
// fiscale, una risoluzione di ricerca.
const DEFAULT_STEP = 1;

// Sotto questa soglia una discesa tra due punti scansionati è rumore di
// arrotondamento del motore, non un gradino reale da isolare in un nuovo
// tratto. Stessa soglia e stessa motivazione della sanità del motore.
const DESCENT_EPS = 0.005;

// Un tratto è utile all'inversa solo se al suo interno il netto varia con
// continuità, così la ricerca dimezzata può fidarsi di ogni punto
// intermedio. Il netto non può salire più del lordo che lo alimenta: la
// salita più ripida possibile, in assenza di un istituto a soglia secca,
// è un euro di netto per un euro di RAL. Il doppio è già un margine
// ampio: una salita che lo sfonda fra due punti scansionati non è un
// effetto continuo dei contributi o degli scaglioni, è un salto, e va
// isolata in un nuovo tratto esattamente come una discesa.
const ASCENT_SLOPE_CEILING = 2;

// Tolleranza di convergenza sul netto. Quando la ricerca dimezzata trova
// una RAL il cui netto dista meno di questo dal netto obiettivo, la
// considera trovata.
const DEFAULT_TOLERANCE_EUR = 0.01;

// Limite di sicurezza sul numero di dimezzamenti dentro un tratto. Un
// tratto ampio quanto l'intero dominio di default richiede circa
// quaranta dimezzamenti per scendere sotto il millesimo di euro: il
// doppio è un margine di sicurezza, non un valore critico.
const DEFAULT_MAX_ITERATIONS = 80;

// Ampiezza minima di un tratto di ricerca sotto la quale la ricerca
// dimezzata si ferma comunque, anche senza aver raggiunto la tolleranza
// sul netto. Evita iterazioni inutili quando il tratto residuo è già più
// stretto di qualunque differenza di RAL abbia senso restituire.
const MIN_RAL_WIDTH = 1e-6;

/* ------------------------------------------------------------------ *
 * Selezione del campo di netto da invertire                          *
 * ------------------------------------------------------------------ */

// I due netti che il motore espone come possibile bersaglio di una
// trattativa: quello annuo e quello mensile medio, sull'input
// `monthly_installments_for_net_average` già dichiarato dal chiamante.
const NET_FIELDS = {
  net_annual: (result) => result.net_annual,
  net_monthly_average: (result) => result.net_monthly_average,
};

function resolveNetField(netField) {
  const name = netField || 'net_annual';
  const extractor = NET_FIELDS[name];
  if (!extractor) {
    throw new Error(`Campo di netto non riconosciuto: "${name}". Ammessi: ${Object.keys(NET_FIELDS).join(', ')}.`);
  }
  return { name, extractor };
}

function buildInput(inputTemplate, RAL) {
  return Object.assign({}, inputTemplate, { annual_gross_pay_RAL: RAL });
}

function netAt(rulebook, inputTemplate, RAL, extractor) {
  return extractor(calcola(rulebook, buildInput(inputTemplate, RAL)));
}

/* ------------------------------------------------------------------ *
 * Costruzione della mappa a tratti monotoni                          *
 * ------------------------------------------------------------------ */

/*
 * Percorre il dominio [0, ralMax] a passo `step` e lo spezza in tratti in
 * cui il netto varia con continuità. Due eventi chiudono il tratto
 * corrente e ne aprono uno nuovo: una discesa oltre `DESCENT_EPS`, che è
 * sempre un gradino perché il netto atteso non scende mai, e una salita
 * più ripida di quanto un euro di RAL possa mai produrre in assenza di
 * un istituto a soglia secca. La seconda regola esiste perché un salto
 * verso l'alto lascia scoperto un intervallo di netti esattamente come
 * un gradino verso il basso: senza isolarlo, la ricerca dimezzata del
 * tratto lo attraverserebbe credendo che il netto vari con continuità al
 * suo interno, e potrebbe restituire una RAL qualsiasi come se fosse la
 * risposta esatta. La funzione non sa nulla del motivo della discontinuità:
 * non legge bande, cancelli o soglie del rulebook, osserva soltanto
 * l'andamento del netto che il motore restituisce.
 *
 * È il passo costoso di questa inversa: una chiamata al motore per ogni
 * punto del passo. `invertiNetto` la esegue una volta per chiamata
 * quando non riceve una mappa già pronta in `options.netMap`. Chi deve
 * interrogare la stessa combinazione di rulebook e input più volte, come
 * un controllo di reinversione su molte RAL, la costruisce una sola
 * volta e la passa a ogni chiamata invece di ripetere la scansione.
 */
function costruisciMappaMonotona(rulebook, inputTemplate, options = {}) {
  const ralMax = options.ralMax != null ? options.ralMax : DEFAULT_RAL_CEILING;
  const step = options.step != null ? options.step : DEFAULT_STEP;
  const { name: netField, extractor } = resolveNetField(options.netField);

  const segments = [];
  let evaluations = 0;

  let segStartRAL = RAL_FLOOR;
  let segStartNet = netAt(rulebook, inputTemplate, RAL_FLOOR, extractor);
  evaluations += 1;
  let prevRAL = RAL_FLOOR;
  let prevNet = segStartNet;

  const ascentCeiling = step * ASCENT_SLOPE_CEILING;

  for (let RAL = RAL_FLOOR + step; RAL < ralMax; RAL += step) {
    const net = netAt(rulebook, inputTemplate, RAL, extractor);
    evaluations += 1;
    if (net < prevNet - DESCENT_EPS || net > prevNet + ascentCeiling) {
      segments.push({ ralLow: segStartRAL, ralHigh: prevRAL, netLow: segStartNet, netHigh: prevNet });
      segStartRAL = RAL;
      segStartNet = net;
    }
    prevRAL = RAL;
    prevNet = net;
  }

  // Assicura che l'ultimo punto scansionato sia esattamente ralMax, anche
  // quando ralMax non cade su un multiplo esatto del passo.
  if (prevRAL < ralMax) {
    const net = netAt(rulebook, inputTemplate, ralMax, extractor);
    evaluations += 1;
    if (net < prevNet - DESCENT_EPS || net > prevNet + ascentCeiling) {
      segments.push({ ralLow: segStartRAL, ralHigh: prevRAL, netLow: segStartNet, netHigh: prevNet });
      segStartRAL = ralMax;
      segStartNet = net;
    }
    prevRAL = ralMax;
    prevNet = net;
  }

  segments.push({ ralLow: segStartRAL, ralHigh: prevRAL, netLow: segStartNet, netHigh: prevNet });

  return { segments, ralMin: RAL_FLOOR, ralMax: prevRAL, step, netField, evaluations };
}

/* ------------------------------------------------------------------ *
 * Ricerca dimezzata dentro un singolo tratto monotono                *
 * ------------------------------------------------------------------ */

// Dentro un tratto il netto non scende mai al crescere della RAL, quindi
// la ricerca dimezzata classica è valida: se il netto a metà tratto è
// sotto l'obiettivo, la soluzione sta nella metà superiore, altrimenti
// nella metà inferiore. La funzione tiene comunque traccia del punto
// migliore mai visto, perché il netto è una funzione a gradini di
// centesimi e il punto esatto potrebbe non cadere mai su un multiplo
// preciso del passo di ricerca.
function cercaNelTratto(rulebook, inputTemplate, extractor, segment, targetNet, tolerance, maxIterations) {
  let lo = segment.ralLow;
  let hi = segment.ralHigh;
  let iterations = 0;

  let bestRAL = lo;
  let bestNet = segment.netLow;
  let bestGap = Math.abs(bestNet - targetNet);

  const netHiGap = Math.abs(segment.netHigh - targetNet);
  if (netHiGap < bestGap) {
    bestRAL = hi;
    bestNet = segment.netHigh;
    bestGap = netHiGap;
  }

  while (iterations < maxIterations && hi - lo > MIN_RAL_WIDTH && bestGap > tolerance) {
    const mid = lo + (hi - lo) / 2;
    const net = netAt(rulebook, inputTemplate, mid, extractor);
    iterations += 1;

    const gap = Math.abs(net - targetNet);
    if (gap < bestGap) {
      bestRAL = mid;
      bestNet = net;
      bestGap = gap;
    }

    if (net < targetNet) lo = mid;
    else hi = mid;
  }

  return { ral: bestRAL, net: bestNet, iterations };
}

/* ------------------------------------------------------------------ *
 * Inversa                                                             *
 * ------------------------------------------------------------------ */

/*
 * Dal netto obiettivo alla RAL che lo produce.
 *
 * `rulebook` è uno dei tre file d'anno già caricati. `targetNet` è il
 * netto cercato, nello stesso campo dichiarato da `options.netField`
 * (`net_annual` di default). `inputTemplate` è l'input del motore con
 * ogni campo tranne `annual_gross_pay_RAL`, che questa funzione riempie
 * durante la ricerca: regione, comune, giorni lavorati nell'anno,
 * iscrizione post 1996, redditi diversi, mensilità di riferimento.
 *
 * `options` accetta `netField`, `ralMax`, `step`, `tolerance`,
 * `maxIterations`, e `netMap`, la mappa a tratti già costruita da
 * `costruisciMappaMonotona` per chi vuole evitare di ricalcolarla a ogni
 * chiamata.
 */
function invertiNetto(rulebook, targetNet, inputTemplate, options = {}) {
  if (typeof targetNet !== 'number' || !Number.isFinite(targetNet)) {
    throw new Error('targetNet deve essere un numero finito.');
  }
  if (!inputTemplate || typeof inputTemplate !== 'object') {
    throw new Error('inputTemplate deve essere un oggetto con gli input del motore, RAL esclusa.');
  }

  const tolerance = options.tolerance != null ? options.tolerance : DEFAULT_TOLERANCE_EUR;
  const maxIterations = options.maxIterations != null ? options.maxIterations : DEFAULT_MAX_ITERATIONS;
  const { name: netField, extractor } = resolveNetField(options.netField);

  const netMap = options.netMap || costruisciMappaMonotona(rulebook, inputTemplate, options);
  if (netMap.netField !== netField) {
    throw new Error(
      `netMap precalcolata per il campo "${netMap.netField}", richiesto invece "${netField}". Ricostruiscila con lo stesso netField.`
    );
  }

  const sweep = { ral_min: netMap.ralMin, ral_max: netMap.ralMax, step: netMap.step, evaluations: netMap.evaluations };

  const matches = [];
  for (const segment of netMap.segments) {
    if (targetNet >= segment.netLow - tolerance && targetNet <= segment.netHigh + tolerance) {
      matches.push(cercaNelTratto(rulebook, inputTemplate, extractor, segment, targetNet, tolerance, maxIterations));
    }
  }

  if (matches.length > 0) {
    matches.sort((a, b) => a.ral - b.ral);
    const chosen = matches[0];
    const motoreResult = calcola(rulebook, buildInput(inputTemplate, chosen.ral));

    return {
      status: matches.length > 1 ? 'ambigua' : 'trovata',
      ambiguous: matches.length > 1,
      net_field: netField,
      target_net: targetNet,
      ral: chosen.ral,
      net_ottenuto: chosen.net,
      scarto: chosen.net - targetNet,
      tolerance_eur: tolerance,
      iterations: chosen.iterations,
      alternative_matches:
        matches.length > 1
          ? matches.slice(1).map((m) => ({ ral: m.ral, net_ottenuto: m.net, iterations: m.iterations }))
          : [],
      sweep,
      motore: motoreResult,
    };
  }

  // Nessun tratto contiene il netto obiettivo. Cerca, fra tutti i tratti,
  // il valore raggiungibile più vicino da sotto e quello più vicino da
  // sopra, ciascuno con la RAL che lo produce.
  let below = null;
  let above = null;
  for (const segment of netMap.segments) {
    if (segment.netHigh < targetNet - tolerance) {
      if (!below || segment.netHigh > below.net) below = { ral: segment.ralHigh, net: segment.netHigh };
    } else if (segment.netLow > targetNet + tolerance) {
      if (!above || segment.netLow < above.net) above = { ral: segment.ralLow, net: segment.netLow };
    }
  }

  return {
    status: 'irraggiungibile',
    net_field: netField,
    target_net: targetNet,
    tolerance_eur: tolerance,
    achievable_below: below
      ? { ral: below.ral, net_ottenuto: below.net, motore: calcola(rulebook, buildInput(inputTemplate, below.ral)) }
      : null,
    achievable_above: above
      ? { ral: above.ral, net_ottenuto: above.net, motore: calcola(rulebook, buildInput(inputTemplate, above.ral)) }
      : null,
    sweep,
  };
}

module.exports = { invertiNetto, costruisciMappaMonotona };
