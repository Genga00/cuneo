#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/curva.js, le due aliquote al variare della RAL.
 *
 * Uso: node test/run-curva.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Sette blocchi.
 * 1. La scomposizione della marginale torna al totale in ogni punto, su
 *    tutti e tre gli anni. È l'identità su cui si regge il modulo: il netto
 *    è la RAL meno quelle voci, quindi la parte di aumento che non arriva
 *    nel netto è esattamente la somma di quanto sono cresciute.
 * 2. Netto, prelievo ed effettiva di ogni punto ricalcolati chiamando il
 *    motore da qui: la curva non deve avere numeri suoi.
 * 3. La marginale di ogni punto ricalcolata dalla definizione, con la
 *    finestra che il punto dichiara.
 * 4. I gradini coincidono con i confini dei tratti della mappa
 *    dell'inversa, e nessuno di essi è senza una spiegazione.
 * 5. Le zone sono ordinate, non si sovrappongono, e ognuna porta almeno un
 *    istituto responsabile con la sua fonte.
 * 6. Sui casi golden dentro la finestra, il netto che la curva campiona è
 *    quello atteso scritto in Fase 2, prima che il motore esistesse.
 * 7. V1 e V5 sul sorgente del modulo.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { costruisciMappaMonotona } = require('../src/inversa.js');
const { curvaAliquote } = require('../src/curva.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

// Tolleranza di virgola mobile. La scomposizione è esatta per costruzione:
// questa soglia serve solo a non inseguire il residuo binario.
const EPS = 1e-6;

function leggiRulebook(anno) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${anno}.json`), 'utf8'));
}

const RULEBOOK = {};
for (const anno of YEARS) RULEBOOK[anno] = leggiRulebook(anno);

const GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'golden.json'), 'utf8'));

const TEMPLATE = {
  region: 'lombardia',
  municipality: 'milano',
  days_worked_in_year: 365,
  post_1996_pension_enrollment: true,
  dependents: 0,
  other_income: 0,
  monthly_installments_for_net_average: 14,
};

// Finestra di prova più stretta di quella di default: il banco costruisce
// una mappa per anno, e la mappa è il passo che costa. Quello che c'è da
// verificare sta tutto sotto questa soglia, dove cadono i gradini e le zone.
const RAL_MAX = 80000;

function nettoA(rulebook, ral) {
  return calcola(rulebook, Object.assign({}, TEMPLATE, { annual_gross_pay_RAL: ral })).net_annual;
}

/* ------------------------------------------------------------------ *
 * Blocco 1: la scomposizione torna                                    *
 * ------------------------------------------------------------------ */

function checkScomposizione(curva, anno, problemi) {
  for (const p of curva.punti) {
    if (p.componenti == null) continue;
    const somma = Object.values(p.componenti).reduce((tot, c) => tot + c.quota, 0);

    if (p.aliquota_marginale != null && Math.abs(somma - p.aliquota_marginale) > EPS) {
      problemi.push({ kind: 'componenti_non_sommano', anno, ral: p.ral, somma, marginale: p.aliquota_marginale });
    }
    if (p.residuo != null && Math.abs(p.residuo) > EPS) {
      problemi.push({ kind: 'residuo_non_nullo', anno, ral: p.ral, residuo: p.residuo });
    }
    // Anche in euro, non solo in aliquota: la somma degli scostamenti delle
    // cinque voci è la parte di aumento che non è arrivata nel netto.
    const sommaEuro = Object.values(p.componenti).reduce((tot, c) => tot + c.delta_euro, 0);
    const nonArrivato = p.finestra_marginale - (nettoA(RULEBOOK[anno], p.ral + p.finestra_marginale) - p.netto);
    if (p.finestra_marginale > 0 && Math.abs(sommaEuro - nonArrivato) > 0.005) {
      problemi.push({ kind: 'euro_non_tornano', anno, ral: p.ral, somma_voci: sommaEuro, non_arrivato: nonArrivato });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 2 e 3: nessun numero proprio                                 *
 * ------------------------------------------------------------------ */

function checkControIlMotore(curva, anno, problemi) {
  const rulebook = RULEBOOK[anno];
  for (const p of curva.punti) {
    const netto = nettoA(rulebook, p.ral);
    if (netto !== p.netto) {
      problemi.push({ kind: 'netto_diverso_dal_motore', anno, ral: p.ral, curva: p.netto, motore: netto });
      continue;
    }
    if (Math.abs(p.prelievo - (p.ral - netto)) > EPS) {
      problemi.push({ kind: 'prelievo_incoerente', anno, ral: p.ral });
    }
    const effettiva = p.ral === 0 ? null : (p.ral - netto) / p.ral;
    if (effettiva == null ? p.aliquota_effettiva != null : Math.abs(p.aliquota_effettiva - effettiva) > EPS) {
      problemi.push({ kind: 'effettiva_incoerente', anno, ral: p.ral, curva: p.aliquota_effettiva, atteso: effettiva });
    }

    // La finestra su cui la marginale è misurata non può contenere un
    // gradino: dentro un gradino non c'è una pendenza da misurare, e il
    // numero che ne uscirebbe sarebbe il salto diviso per il passo. È la
    // proprietà che tiene in piedi il modulo, e va verificata sulla
    // finestra dichiarata invece che ricalcolata con essa.
    const gradinoDentro = curva.salti.find((s) => s.ral_prima >= p.ral && s.ral_prima < p.ral + p.finestra_marginale);
    if (gradinoDentro) {
      problemi.push({ kind: 'finestra_sopra_un_gradino', anno, ral: p.ral, finestra: p.finestra_marginale, gradino: gradinoDentro.ral_prima });
    }

    // Con la finestra accorciata ogni punto ha una marginale vera. L'unica
    // eccezione ammessa è il punto che cade esattamente sull'ultimo euro
    // prima di una soglia, dove non resta spazio per misurare.
    if (p.aliquota_marginale == null && p.finestra_marginale > 0) {
      problemi.push({ kind: 'marginale_assente_senza_motivo', anno, ral: p.ral, finestra: p.finestra_marginale });
    }

    if (p.aliquota_marginale == null) continue;
    const oltre = nettoA(rulebook, p.ral + p.finestra_marginale);
    const marginale = 1 - (oltre - netto) / p.finestra_marginale;
    if (Math.abs(p.aliquota_marginale - marginale) > EPS) {
      problemi.push({ kind: 'marginale_incoerente', anno, ral: p.ral, curva: p.aliquota_marginale, atteso: marginale });
    }
  }

  // Il massimo dichiarato è davvero il massimo fra i punti misurati.
  const marginali = curva.punti.filter((p) => p.aliquota_marginale != null);
  const massimo = marginali.reduce((m, p) => (m == null || p.aliquota_marginale > m.aliquota_marginale ? p : m), null);
  if (massimo && curva.marginale_massima && Math.abs(curva.marginale_massima.valore - massimo.aliquota_marginale) > EPS) {
    problemi.push({ kind: 'massimo_dichiarato_sbagliato', anno, dichiarato: curva.marginale_massima, trovato: massimo.ral });
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 4: i gradini                                                 *
 * ------------------------------------------------------------------ */

function checkSalti(curva, anno, mappa, problemi) {
  const confini = [];
  for (let i = 1; i < mappa.segments.length; i++) {
    if (mappa.segments[i - 1].ralHigh <= curva.ral_max) confini.push(mappa.segments[i - 1].ralHigh);
  }

  if (curva.salti.length !== confini.length) {
    problemi.push({ kind: 'numero_di_salti_diverso_dalla_mappa', anno, curva: curva.salti.length, mappa: confini.length });
  }

  for (const s of curva.salti) {
    if (confini.indexOf(s.ral_prima) === -1) {
      problemi.push({ kind: 'salto_fuori_dai_confini_della_mappa', anno, ral: s.ral_prima });
    }
    // Il netto ai due lati del gradino deve essere quello del motore, e il
    // verso dichiarato deve corrispondere al segno del salto.
    if (nettoA(RULEBOOK[anno], s.ral_prima) !== s.netto_prima || nettoA(RULEBOOK[anno], s.ral_dopo) !== s.netto_dopo) {
      problemi.push({ kind: 'netto_del_salto_diverso_dal_motore', anno, ral: s.ral_prima });
    }
    const versoAtteso = s.netto_dopo < s.netto_prima ? 'in giù' : 'in su';
    if (s.verso !== versoAtteso) {
      problemi.push({ kind: 'verso_del_salto_sbagliato', anno, ral: s.ral_prima, dichiarato: s.verso, atteso: versoAtteso });
    }
    // Un gradino senza un istituto che lo spieghi è la cosa che questo
    // progetto non può permettersi: vorrebbe dire che il netto fa un salto
    // e il rulebook non sa dire perché.
    if (!s.istituti || s.istituti.length === 0) {
      problemi.push({ kind: 'salto_senza_istituto', anno, ral: s.ral_prima, delta: s.delta_netto });
    }
    for (const i of s.istituti || []) {
      if (!i.source || !i.source.reference) problemi.push({ kind: 'istituto_del_salto_senza_fonte', anno, ral: s.ral_prima, istituto: i.chiave });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 5: le zone                                                   *
 * ------------------------------------------------------------------ */

function checkZone(curva, anno, problemi) {
  let precedente = null;
  for (const z of curva.zone) {
    if (z.da > z.a) problemi.push({ kind: 'zona_rovesciata', anno, zona: [z.da, z.a] });
    if (precedente && z.da <= precedente.a) {
      problemi.push({ kind: 'zone_sovrapposte', anno, prima: [precedente.da, precedente.a], dopo: [z.da, z.a] });
    }
    if (z.istituti.length === 0) {
      problemi.push({ kind: 'zona_senza_istituto', anno, zona: [z.da, z.a] });
    }
    for (const i of z.istituti) {
      if (!i.source || !i.source.reference) problemi.push({ kind: 'istituto_di_zona_senza_fonte', anno, zona: [z.da, z.a], istituto: i.chiave });
      if (!i.verification) problemi.push({ kind: 'istituto_di_zona_senza_stato_di_verifica', anno, zona: [z.da, z.a], istituto: i.chiave });
    }
    // Dentro una zona la marginale deve superare quella che verrebbe dai
    // soli contributi e scaglioni: è la definizione della zona.
    for (const p of curva.punti) {
      if (p.ral < z.da || p.ral > z.a) continue;
      if (p.quota_istituti <= 0) problemi.push({ kind: 'punto_di_zona_senza_ritiro', anno, ral: p.ral });
    }
    precedente = z;
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 6: contro i valori attesi della Fase 2                       *
 * ------------------------------------------------------------------ */

// Il caso golden vale per questo controllo solo se il suo profilo è quello
// che la curva sta disegnando. Il confronto è campo per campo e non per
// serializzazione: due oggetti uguali con le chiavi in ordine diverso
// producono due stringhe diverse, e il controllo si spegnerebbe in
// silenzio invece di fallire.
function stessoProfilo(inputs) {
  for (const chiave of Object.keys(TEMPLATE)) {
    if (inputs[chiave] !== TEMPLATE[chiave]) return false;
  }
  return true;
}

function checkControGolden(problemi) {
  let controllati = 0;
  for (const caso of GOLDEN.cases) {
    const ral = caso.inputs.annual_gross_pay_RAL;
    if (ral > RAL_MAX || ral <= 0) continue;
    if (!stessoProfilo(caso.inputs)) continue;

    // `ralInteresse` mette il punto esatto della RAL richiesta dentro il
    // campionamento: se la curva è onesta, quel punto porta il netto che il
    // caso golden si aspetta.
    const curva = curvaAliquote(RULEBOOK[caso.tax_year], TEMPLATE, { ralMax: RAL_MAX, passo: 20000, ralInteresse: ral, netMap: MAPPE[caso.tax_year] });
    const punto = curva.punti.find((p) => p.ral === ral);
    if (!punto) {
      problemi.push({ kind: 'ral_di_interesse_non_campionata', caso: caso.id, ral });
      continue;
    }
    const tolleranza = caso.tolerance_eur != null ? caso.tolerance_eur : GOLDEN.tolerance.default_eur;
    if (Math.abs(punto.netto - caso.expected.net_annual) > tolleranza) {
      problemi.push({ kind: 'netto_della_curva_diverso_dal_golden', caso: caso.id, curva: punto.netto, atteso: caso.expected.net_annual });
    }
    controllati++;
  }
  return controllati;
}

/* ------------------------------------------------------------------ *
 * Blocco 7: V1 e V5 sul sorgente                                      *
 * ------------------------------------------------------------------ */

function soloCodice(sorgente) {
  return sorgente
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((riga) => !/^\s*\/\//.test(riga))
    .join('\n');
}

function checkVincoli(problemi) {
  const codice = soloCodice(fs.readFileSync(path.join(ROOT, 'src', 'curva.js'), 'utf8'));

  const anni = codice.match(/\b(19|20)\d{2}\b/g);
  if (anni) problemi.push({ kind: 'anno_nel_codice', trovati: Array.from(new Set(anni)) });

  const istituti = new Set();
  for (const anno of YEARS) for (const chiave of Object.keys(RULEBOOK[anno].institutes)) istituti.add(chiave);
  for (const chiave of istituti) {
    if (codice.indexOf(chiave) !== -1) problemi.push({ kind: 'nome_di_istituto_nel_codice', istituto: chiave });
  }

  if (/document\.|window\.|console\.|process\./.test(codice)) {
    problemi.push({ kind: 'contatto_col_mondo_esterno' });
  }

  // Le costanti strutturali del modulo sono dichiarate in testa e
  // commentate una per una. Nessun'altra costante numerica deve comparire
  // dentro il corpo delle funzioni.
  const corpo = codice.slice(codice.indexOf('function inputConRAL'));
  const numeri = (corpo.match(/(?<![\w.$])\d+(\.\d+)?/g) || []).filter((n) => n !== '0' && n !== '1');
  if (numeri.length > 0) problemi.push({ kind: 'costante_numerica_nel_corpo', trovate: Array.from(new Set(numeri)) });
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

const MAPPE = {};

function main() {
  const problemi = [];

  console.log('Banco di prova di src/curva.js, aliquota effettiva e marginale\n');

  for (const anno of YEARS) {
    const t0 = Date.now();
    MAPPE[anno] = costruisciMappaMonotona(RULEBOOK[anno], TEMPLATE, { ralMax: RAL_MAX });
    const msMappa = Date.now() - t0;

    const t1 = Date.now();
    const curva = curvaAliquote(RULEBOOK[anno], TEMPLATE, { ralMax: RAL_MAX, netMap: MAPPE[anno] });
    const msCurva = Date.now() - t1;

    console.log(
      `Anno ${anno}: mappa in ${msMappa} ms, curva in ${msCurva} ms su ${curva.punti.length} punti (${curva.valutazioni} chiamate al motore). ` +
        `${curva.salti.length} gradini, ${curva.zone.length} zone. Marginale massima ${(curva.marginale_massima.valore * 100).toFixed(2)}% a RAL ${curva.marginale_massima.ral}.`
    );

    checkScomposizione(curva, anno, problemi);
    checkControIlMotore(curva, anno, problemi);
    checkSalti(curva, anno, MAPPE[anno], problemi);
    checkZone(curva, anno, problemi);
  }

  const controllati = checkControGolden(problemi);
  console.log(`\nCasi golden dentro la finestra e sullo stesso profilo, ricampionati dalla curva: ${controllati}`);

  checkVincoli(problemi);

  console.log(`\nControlli su src/curva.js: ${problemi.length === 0 ? 'tutti superati' : `${problemi.length} problemi`}\n`);
  for (const p of problemi.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problemi.length > 30) console.log(`  ... e altri ${problemi.length - 30}`);

  console.log(`\nEsito: ${problemi.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problemi.length === 0 ? 0 : 1);
}

main();
