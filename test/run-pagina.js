#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di index.html: la pagina contiene davvero il repository.
 *
 * Uso: node test/run-pagina.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Il problema che risolve. La pagina è un file solo e senza build, quindi i
 * rulebook, i casi golden e i moduli di `src/` ci vivono dentro come
 * copie incollate. Una copia si allontana dall'originale in silenzio: basta
 * correggere `src/motore.js` e dimenticare di rifare l'incollatura, e da quel
 * momento il banco di prova certifica un motore che la pagina non usa più.
 * Questo file rende quel silenzio impossibile.
 *
 * Otto controlli.
 * 1. I tre rulebook e i casi golden incorporati sono identici ai file.
 * 2. Il codice dei moduli incorporati è identico al sorgente di `src/`, a
 *    meno della trasformazione meccanica da modulo Node a IIFE, che questo
 *    file riapplica invece di darla per buona.
 * 3. Sui 39 casi golden, il motore della pagina restituisce lo stesso
 *    identico risultato del motore chiamato in Node, voce per voce.
 * 4. I controlli in pagina danno gli stessi esiti del banco da riga di
 *    comando, perché eseguono lo stesso `src/prove.js`.
 * 5. La macchina del tempo dice le stesse cose dentro e fuori dalla pagina.
 * 6. La curva delle aliquote disegna gli stessi numeri dentro e fuori.
 * 7. Il registro delle assunzioni dichiara le stesse cose dentro e fuori.
 * 8. Le leve a fiscalità agevolata mostrano le stesse cose dentro e fuori.
 *
 * In coda, il vincolo V4: nessuna risorsa esterna caricata dalla pagina.
 * I link alle fonti normative restano, e sono link che apre l'utente.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { eseguiGolden } = require('../src/prove.js');
const { confrontaAnni } = require('../src/tempo.js');
const { costruisciMappaMonotona } = require('../src/inversa.js');
const { curvaAliquote } = require('../src/curva.js');
const { calcolaCostoAzienda } = require('../src/datore.js');
const { registroAssunzioni } = require('../src/assunzioni.js');
const { leveFiscalitaAgevolata } = require('../src/leve.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function leggi(...pezzi) {
  return fs.readFileSync(path.join(ROOT, ...pezzi), 'utf8');
}

/* ------------------------------------------------------------------ *
 * Estrazione ed esecuzione del bundle                                 *
 * ------------------------------------------------------------------ */

// Il bundle è tutto quello che sta fra il primo rulebook e l'inizio della
// logica applicativa. La logica applicativa resta fuori: parla al DOM, e
// qui non c'è un DOM.
const INIZIO_BUNDLE = 'const RULEBOOK_2024 = ';
const FINE_BUNDLE = '/*\n * Logica applicativa';

function estraiBundle() {
  const da = HTML.indexOf(INIZIO_BUNDLE);
  const a = HTML.indexOf(FINE_BUNDLE);
  if (da === -1 || a === -1) throw new Error('Confini del bundle non trovati in index.html.');
  return HTML.slice(da, a);
}

function eseguiBundle() {
  const bundle = estraiBundle();
  const fabbrica = new Function(
    bundle + '\nreturn { RULEBOOKS, ANNI, ANNO_PIU_RECENTE, GOLDEN, Motore, Inversa, Datore, Viste, Tempo, Curva, Leve, Assunzioni, Prove };'
  );
  return fabbrica();
}

/* ------------------------------------------------------------------ *
 * Controllo 2: il codice incorporato è quello di src/                 *
 * ------------------------------------------------------------------ */

/*
 * Riapplica la trasformazione da modulo Node a IIFE. È la stessa che ha
 * prodotto l'incollatura: togliere la riga di shebang e lo `use strict`,
 * tradurre ogni `require` nel nome della IIFE corrispondente, e trasformare
 * `module.exports` nel `return` della funzione. Se il risultato non compare
 * dentro index.html parola per parola, la pagina sta eseguendo un'altra
 * versione del modulo.
 */
const IIFE = {
  'etichette.js': 'Etichette',
  'motore.js': 'Motore',
  'inversa.js': 'Inversa',
  'datore.js': 'Datore',
  'leve.js': 'Leve',
  'viste.js': 'Viste',
  'tempo.js': 'Tempo',
  'curva.js': 'Curva',
  'assunzioni.js': 'Assunzioni',
  'prove.js': 'Prove',
};

function corpoIIFE(sorgente) {
  let corpo = sorgente.replace(/^#!.*\n/, '').replace(/^'use strict';\n/m, '');
  for (const [file, nome] of Object.entries(IIFE)) {
    const richiesta = new RegExp(`^const \\{ ([^}]+) \\} = require\\('\\./${file.replace('.', '\\.')}'\\);$`, 'm');
    corpo = corpo.replace(richiesta, `const { $1 } = ${nome};`);
  }
  return corpo.replace(/^module\.exports = (\{[\s\S]*?\});\s*$/m, '  return $1;');
}

function checkCodiceIncorporato(problemi) {
  for (const [file, nome] of Object.entries(IIFE)) {
    // Le righe vuote ai due estremi del corpo non contano: separano la IIFE
    // dal codice e non sono codice. Tutto il resto deve comparire parola per
    // parola, commenti inclusi.
    const atteso = corpoIIFE(leggi('src', file)).replace(/^\n+/, '').replace(/\n+$/, '');
    if (/require\(/.test(atteso)) {
      problemi.push({ kind: 'require_non_tradotto', file });
      continue;
    }
    if (HTML.indexOf(atteso) === -1) {
      problemi.push({ kind: 'codice_incorporato_diverso_dal_sorgente', file, iife: nome });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 1: i dati incorporati sono quelli dei file                *
 * ------------------------------------------------------------------ */

function checkDatiIncorporati(B, problemi) {
  for (const anno of YEARS) {
    const dalFile = JSON.parse(leggi('rulebook', `${anno}.json`));
    if (JSON.stringify(B.RULEBOOKS[anno]) !== JSON.stringify(dalFile)) {
      problemi.push({ kind: 'rulebook_incorporato_diverso', anno });
    }
  }
  if (JSON.stringify(B.ANNI) !== JSON.stringify(YEARS)) {
    problemi.push({ kind: 'anni_disponibili_inattesi', in_pagina: B.ANNI, attesi: YEARS });
  }
  if (B.ANNO_PIU_RECENTE !== YEARS[YEARS.length - 1]) {
    problemi.push({ kind: 'anno_di_partenza_inatteso', in_pagina: B.ANNO_PIU_RECENTE });
  }

  const goldenDalFile = JSON.parse(leggi('test', 'golden.json'));
  if (JSON.stringify(B.GOLDEN) !== JSON.stringify(goldenDalFile)) {
    problemi.push({ kind: 'golden_incorporati_diversi' });
  }
}

/* ------------------------------------------------------------------ *
 * Controlli 3, 4 e 5: stessi numeri dentro e fuori                    *
 * ------------------------------------------------------------------ */

function checkMotore(B, problemi) {
  const golden = JSON.parse(leggi('test', 'golden.json'));
  const rulebooks = {};
  for (const anno of YEARS) rulebooks[anno] = JSON.parse(leggi('rulebook', `${anno}.json`));

  for (const caso of golden.cases) {
    const dentro = B.Motore.calcola(B.RULEBOOKS[caso.tax_year], caso.inputs);
    const fuori = calcola(rulebooks[caso.tax_year], caso.inputs);
    if (JSON.stringify(dentro) !== JSON.stringify(fuori)) {
      problemi.push({ kind: 'risultato_diverso_dentro_e_fuori', caso: caso.id });
    }
  }

  const esitoDentro = B.Prove.eseguiGolden(B.RULEBOOKS, B.GOLDEN);
  const esitoFuori = eseguiGolden(rulebooks, golden);

  if (!esitoDentro.tutti_passati) {
    problemi.push({ kind: 'golden_falliti_in_pagina', passati: esitoDentro.passati, totale: esitoDentro.totale });
  }
  if (esitoDentro.passati !== esitoFuori.passati || esitoDentro.totale !== esitoFuori.totale) {
    problemi.push({ kind: 'conteggio_prove_diverso', in_pagina: esitoDentro.passati, in_node: esitoFuori.passati });
  }
  for (let i = 0; i < esitoFuori.casi.length; i++) {
    if (esitoDentro.casi[i].pass !== esitoFuori.casi[i].pass || esitoDentro.casi[i].id !== esitoFuori.casi[i].id) {
      problemi.push({ kind: 'esito_di_caso_diverso', caso: esitoFuori.casi[i].id });
    }
  }

  return esitoDentro;
}

const TEMPLATE = {
  region: 'lombardia',
  municipality: 'milano',
  days_worked_in_year: 365,
  post_1996_pension_enrollment: true,
  dependents: 0,
  other_income: 0,
  monthly_installments_for_net_average: 14,
};

function checkMacchinaDelTempo(B, problemi) {
  const rulebooks = {};
  for (const anno of YEARS) rulebooks[anno] = JSON.parse(leggi('rulebook', `${anno}.json`));

  let confronti = 0;
  for (const a of YEARS) {
    for (const b of YEARS) {
      if (a === b) continue;
      for (const ral of [20000, 30000, 60000, 250000]) {
        const input = Object.assign({ annual_gross_pay_RAL: ral }, TEMPLATE);
        const dentro = B.Tempo.confrontaAnni(B.RULEBOOKS[a], B.RULEBOOKS[b], input);
        const fuori = confrontaAnni(rulebooks[a], rulebooks[b], input);
        if (JSON.stringify(dentro) !== JSON.stringify(fuori)) {
          problemi.push({ kind: 'confronto_anni_diverso_dentro_e_fuori', da: a, a: b, ral });
        }
        confronti++;
      }
    }
  }
  return confronti;
}

/*
 * La curva costa una scansione del dominio, quindi si controlla su una
 * finestra stretta e su un anno solo: quello che serve provare è che il
 * codice incorporato risponda come quello del repository, e per quello
 * bastano pochi punti. Che la curva sia giusta lo dimostra run-curva.js.
 */
function checkCurva(B, problemi) {
  const anno = YEARS[YEARS.length - 1];
  const rulebook = JSON.parse(leggi('rulebook', `${anno}.json`));
  const ralMax = 40000;

  const mappaFuori = costruisciMappaMonotona(rulebook, TEMPLATE, { ralMax });
  const mappaDentro = B.Inversa.costruisciMappaMonotona(B.RULEBOOKS[anno], TEMPLATE, { ralMax });

  const dentro = B.Curva.curvaAliquote(B.RULEBOOKS[anno], TEMPLATE, { ralMax, netMap: mappaDentro });
  const fuori = curvaAliquote(rulebook, TEMPLATE, { ralMax, netMap: mappaFuori });

  if (JSON.stringify(dentro) !== JSON.stringify(fuori)) {
    problemi.push({ kind: 'curva_diversa_dentro_e_fuori', anno });
  }
  return dentro;
}

/*
 * Il registro delle assunzioni non calcola, quindi costa poco: si controlla
 * su tutti e tre gli anni. Quello che serve provare è che la pagina dichiari
 * le stesse assunzioni del repository, con le stesse parole.
 */
function checkAssunzioni(B, problemi) {
  let voci = 0;
  for (const anno of YEARS) {
    const rulebook = JSON.parse(leggi('rulebook', `${anno}.json`));
    const input = Object.assign({ annual_gross_pay_RAL: 30000 }, TEMPLATE);

    const fuori = registroAssunzioni(rulebook, calcola(rulebook, input), calcolaCostoAzienda(rulebook, input));
    const dentro = B.Assunzioni.registroAssunzioni(
      B.RULEBOOKS[anno],
      B.Motore.calcola(B.RULEBOOKS[anno], input),
      B.Datore.calcolaCostoAzienda(B.RULEBOOKS[anno], input)
    );

    if (JSON.stringify(dentro) !== JSON.stringify(fuori)) {
      problemi.push({ kind: 'registro_assunzioni_diverso_dentro_e_fuori', anno });
    }
    voci += fuori.voci.length;
  }
  return voci;
}

// Le leve dipendono dal solo rulebook, quindi il confronto costa una
// chiamata per anno e si fa su tutti e tre.
function checkLeve(B, problemi) {
  let leve = 0;
  for (const anno of YEARS) {
    const fuori = leveFiscalitaAgevolata(JSON.parse(leggi('rulebook', `${anno}.json`)));
    const dentro = B.Leve.leveFiscalitaAgevolata(B.RULEBOOKS[anno]);
    if (JSON.stringify(dentro) !== JSON.stringify(fuori)) {
      problemi.push({ kind: 'leve_diverse_dentro_e_fuori', anno });
    }
    leve += fuori.leve.length;
  }
  return leve;
}

/* ------------------------------------------------------------------ *
 * V4: nessuna risorsa esterna                                         *
 * ------------------------------------------------------------------ */

function checkNessunaRisorsaEsterna(problemi) {
  const esterne = [
    [/<script[^>]+\ssrc\s*=/i, 'script caricato da fuori'],
    [/<link[^>]+\shref\s*=\s*["']https?:/i, 'foglio di stile o risorsa esterna'],
    [/@import\s+(url\()?["']?https?:/i, 'import CSS esterno'],
    [/url\(\s*["']?https?:/i, 'risorsa CSS caricata da un URL'],
    [/<img[^>]+\ssrc\s*=\s*["']https?:/i, 'immagine remota'],
    [/(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/i, 'chiamata di rete a runtime'],
  ];
  for (const [regola, descrizione] of esterne) {
    if (regola.test(HTML)) problemi.push({ kind: 'risorsa_esterna', descrizione });
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problemi = [];

  console.log('Banco di prova di index.html, la pagina contiene il repository\n');

  const B = eseguiBundle();

  checkDatiIncorporati(B, problemi);
  checkCodiceIncorporato(problemi);
  const esito = checkMotore(B, problemi);
  const confronti = checkMacchinaDelTempo(B, problemi);
  const curva = checkCurva(B, problemi);
  const assunzioni = checkAssunzioni(B, problemi);
  const leve = checkLeve(B, problemi);
  checkNessunaRisorsaEsterna(problemi);

  console.log(`Dati incorporati: ${YEARS.length} rulebook e ${B.GOLDEN.cases.length} casi golden, confrontati con i file`);
  console.log(`Codice incorporato: ${Object.keys(IIFE).length} moduli di src/, confrontati con il sorgente dopo la trasformazione a IIFE`);
  console.log(`Motore: ${B.GOLDEN.cases.length} risultati identici dentro e fuori dalla pagina`);
  console.log(`Controlli in pagina: ${esito.passati} casi su ${esito.totale} passati`);
  console.log(`Macchina del tempo: ${confronti} confronti fra anni identici dentro e fuori`);
  console.log(`Curva delle aliquote: ${curva.punti.length} punti e ${curva.salti.length} soglie identici dentro e fuori`);
  console.log(`Registro delle assunzioni: ${assunzioni} voci sui tre anni, identiche dentro e fuori`);
  console.log(`Leve a fiscalità agevolata: ${leve} leve sui tre anni, identiche dentro e fuori`);
  console.log(`Dimensione della pagina: ${(HTML.length / 1024).toFixed(0)} KB`);

  console.log(`\nControlli su index.html: ${problemi.length === 0 ? 'tutti superati' : `${problemi.length} problemi`}\n`);
  for (const p of problemi.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problemi.length > 30) console.log(`  ... e altri ${problemi.length - 30}`);

  console.log(`\nEsito: ${problemi.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problemi.length === 0 ? 0 : 1);
}

main();
