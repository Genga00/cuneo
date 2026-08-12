#!/usr/bin/env node
'use strict';

/*
 * Banco di prova dell'inversa CUNEO.
 *
 * Uso: node test/run-inversa.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * File autonomo, separato da `test/run.js` per evitare due scritture
 * concorrenti sullo stesso banco di prova durante lo sviluppo parallelo
 * di `src/inversa.js` e `src/datore.js`. Importa `src/motore.js` e
 * `src/inversa.js` come fa `test/run.js`, zero altre dipendenze.
 *
 * Quattro blocchi.
 * 1. Reinversione: per un insieme fitto di RAL da zero a 300.000, sui tre
 *    anni, il netto calcolato in avanti deve tornare alla RAL di
 *    partenza attraverso l'inversa, entro tolleranza. Dove non torna
 *    esattamente perché l'inversa ha scelto una RAL più bassa a parità
 *    di netto, il caso deve essere dichiarato ambiguo e la RAL di
 *    partenza deve comparire fra le alternative trovate.
 * 2. Buco reale: dimostra che l'inversa dichiara irraggiungibile un
 *    netto obiettivo che cade in un buco lasciato da una discontinuità
 *    vera del rulebook, individuata a runtime dalla mappa a tratti, non
 *    da un numero scritto qui a mano.
 * 3. Ambiguità reale: dimostra che l'inversa riconosce un netto
 *    raggiungibile da più RAL e restituisce la più bassa segnalando le
 *    alternative.
 * 4. Robustezza: input non validi rifiutati, determinismo delle due
 *    funzioni esportate a parità di argomenti.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { invertiNetto, costruisciMappaMonotona } = require('../src/inversa.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

// Passo del controllo di reinversione: fitto rispetto ai gradini reali
// del rulebook, larghi decine o centinaia di euro, ma abbastanza rado da
// tenere il banco di prova veloce, dato che la mappa a tratti è già
// costruita una sola volta per anno.
const REINVERSION_STEP = 50;
const REINVERSION_MAX = 300000;

// Tolleranza con cui si accetta che l'inversa sia tornata alla RAL di
// partenza: un passo della scansione della mappa, con un margine per la
// convergenza della ricerca dimezzata.
const RAL_MATCH_TOLERANCE = 1.5;

const TEMPLATE = {
  region: 'lombardia',
  municipality: 'milano',
  days_worked_in_year: 365,
  post_1996_pension_enrollment: true,
  dependents: 0,
  other_income: 0,
  monthly_installments_for_net_average: 14,
};

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
}

/* ------------------------------------------------------------------ *
 * Blocco 1: reinversione su un insieme fitto di RAL                  *
 * ------------------------------------------------------------------ */

function checkReinversione(rulebook, year, netMap) {
  const problems = [];
  let ok = 0;
  let ambigue = 0;

  for (let RAL = 0; RAL <= REINVERSION_MAX; RAL += REINVERSION_STEP) {
    const forward = calcola(rulebook, Object.assign({}, TEMPLATE, { annual_gross_pay_RAL: RAL }));
    const target = forward.net_annual;
    const inv = invertiNetto(rulebook, target, TEMPLATE, { netMap });

    if (inv.status === 'irraggiungibile') {
      // Un netto nato da una RAL vera dev'essere sempre raggiungibile,
      // quanto meno dalla RAL stessa che l'ha prodotto: se l'inversa lo
      // dichiara un buco, non è una discontinuità nota, è un bug.
      problems.push({ year, RAL, kind: 'irraggiungibile_inatteso', target });
      continue;
    }

    const netScarto = Math.abs(inv.net_ottenuto - target);
    if (netScarto > inv.tolerance_eur + 1e-6) {
      problems.push({ year, RAL, kind: 'netto_non_riprodotto', target, net_ottenuto: inv.net_ottenuto, scarto: netScarto });
      continue;
    }

    if (inv.status === 'ambigua') {
      ambigue += 1;
      const candidateRALs = [inv.ral, ...inv.alternative_matches.map((m) => m.ral)];
      const trovaOriginale = candidateRALs.some((r) => Math.abs(r - RAL) <= RAL_MATCH_TOLERANCE);
      if (!trovaOriginale) {
        problems.push({
          year,
          RAL,
          kind: 'ambigua_senza_la_ral_di_partenza',
          target,
          candidati: candidateRALs,
        });
        continue;
      }
      if (!inv.ambiguous) {
        problems.push({ year, RAL, kind: 'ambigua_ma_flag_falso', target });
        continue;
      }
      ok += 1;
      continue;
    }

    // status 'trovata': unica soluzione, deve coincidere con la RAL di
    // partenza entro la tolleranza della griglia di ricerca.
    if (Math.abs(inv.ral - RAL) > RAL_MATCH_TOLERANCE) {
      problems.push({ year, RAL, kind: 'ral_non_riprodotta', target, ral_trovata: inv.ral });
      continue;
    }
    ok += 1;
  }

  return { ok, ambigue, problems };
}

/* ------------------------------------------------------------------ *
 * Blocco 2: buco reale lasciato da una discontinuità del rulebook    *
 * ------------------------------------------------------------------ */

// Cerca nella mappa a tratti già costruita una coppia di tratti
// consecutivi in RAL fra cui il netto lascia un buco: il tratto che
// precede arriva più in alto di dove riparte il tratto che segue. Non
// presume quale istituto lo causi, lo scopre dai numeri che il motore ha
// già prodotto durante la scansione.
function trovaBucoReale(netMap) {
  const segs = netMap.segments;
  for (let i = 0; i < segs.length - 1; i += 1) {
    const a = segs[i];
    const b = segs[i + 1];
    if (b.netLow > a.netHigh + 0.01) {
      return { a, b };
    }
  }
  return null;
}

function checkBucoReale(rulebook, year, netMap) {
  const buco = trovaBucoReale(netMap);
  if (!buco) {
    return { found: false, pass: true, note: 'nessun buco reale su questo rulebook: nessuna discontinuità verso l\'alto genera un intervallo scoperto.' };
  }

  const target = (buco.a.netHigh + buco.b.netLow) / 2;
  const inv = invertiNetto(rulebook, target, TEMPLATE, { netMap });

  const problems = [];
  if (inv.status !== 'irraggiungibile') {
    problems.push(`atteso status "irraggiungibile", ottenuto "${inv.status}" per il target ${target}`);
  } else {
    if (!inv.achievable_below || Math.abs(inv.achievable_below.ral - buco.a.ralHigh) > RAL_MATCH_TOLERANCE) {
      problems.push(`achievable_below atteso alla RAL ${buco.a.ralHigh}, ottenuto ${inv.achievable_below && inv.achievable_below.ral}`);
    }
    if (!inv.achievable_above || Math.abs(inv.achievable_above.ral - buco.b.ralLow) > RAL_MATCH_TOLERANCE) {
      problems.push(`achievable_above atteso alla RAL ${buco.b.ralLow}, ottenuto ${inv.achievable_above && inv.achievable_above.ral}`);
    }
    if (inv.achievable_below && inv.achievable_above && inv.achievable_above.ral - inv.achievable_below.ral > netMap.step * 1.5) {
      problems.push('il confine fra raggiungibile sotto e raggiungibile sopra è più largo di un passo di scansione: non sembra un vero gradino secco.');
    }
    if (!inv.achievable_below || !inv.achievable_above || !inv.achievable_below.motore || !inv.achievable_above.motore) {
      problems.push('achievable_below/achievable_above devono portare il risultato completo del motore, non solo RAL e netto.');
    }
  }

  return { found: true, pass: problems.length === 0, target, buco, problems };
}

/* ------------------------------------------------------------------ *
 * Blocco 3: ambiguità reale, più RAL per lo stesso netto             *
 * ------------------------------------------------------------------ */

// Cerca un netto raggiungibile da almeno due tratti diversi: un valore
// che cade dentro l'intervallo di più di un tratto della mappa. Prende il
// punto medio dell'intersezione fra i primi due tratti che si
// sovrappongono, per restare lontano dai bordi.
function trovaAmbiguitaReale(netMap) {
  const segs = netMap.segments;
  for (let i = 0; i < segs.length; i += 1) {
    for (let j = i + 1; j < segs.length; j += 1) {
      const lo = Math.max(segs[i].netLow, segs[j].netLow);
      const hi = Math.min(segs[i].netHigh, segs[j].netHigh);
      if (hi > lo + 1) {
        return { i, j, target: (lo + hi) / 2 };
      }
    }
  }
  return null;
}

function checkAmbiguitaReale(rulebook, year, netMap) {
  const trovata = trovaAmbiguitaReale(netMap);
  if (!trovata) {
    return { found: false, pass: true, note: 'nessuna sovrapposizione fra tratti su questo rulebook.' };
  }

  const inv = invertiNetto(rulebook, trovata.target, TEMPLATE, { netMap });
  const problems = [];
  if (inv.status !== 'ambigua' || inv.ambiguous !== true) {
    problems.push(`atteso status "ambigua" con ambiguous=true, ottenuto status="${inv.status}" ambiguous=${inv.ambiguous}`);
  }
  if (inv.alternative_matches.length === 0) {
    problems.push('alternative_matches vuoto su un caso costruito apposta per essere ambiguo.');
  }
  const tutteLeRAL = [inv.ral, ...inv.alternative_matches.map((m) => m.ral)];
  const ordinataCrescente = tutteLeRAL.every((r, idx) => idx === 0 || tutteLeRAL[idx - 1] <= r);
  if (!ordinataCrescente || inv.ral !== Math.min(...tutteLeRAL)) {
    problems.push('la RAL restituita come principale non è la più bassa fra le alternative trovate.');
  }

  return { found: true, pass: problems.length === 0, target: trovata.target, problems };
}

/* ------------------------------------------------------------------ *
 * Blocco 4: robustezza di base                                       *
 * ------------------------------------------------------------------ */

function checkRobustezza(rulebook, netMap) {
  const problems = [];

  function attesoErrore(fn, label) {
    try {
      fn();
      problems.push(`${label}: doveva lanciare un errore e non l'ha fatto.`);
    } catch (err) {
      // atteso
    }
  }

  attesoErrore(() => invertiNetto(rulebook, 'ventimila', TEMPLATE, { netMap }), 'target_net non numerico');
  attesoErrore(() => invertiNetto(rulebook, NaN, TEMPLATE, { netMap }), 'target_net NaN');
  attesoErrore(() => invertiNetto(rulebook, 20000, null, { netMap }), 'inputTemplate nullo');
  attesoErrore(() => invertiNetto(rulebook, 20000, TEMPLATE, { netMap, netField: 'campo_inesistente' }), 'netField sconosciuto');

  // Determinismo: la stessa chiamata, ripetuta, deve dare lo stesso
  // risultato. Non prova la purezza in senso stretto, ma la esclude in
  // negativo: una funzione pura non può essere non deterministica.
  const a = invertiNetto(rulebook, 21000, TEMPLATE, { netMap });
  const b = invertiNetto(rulebook, 21000, TEMPLATE, { netMap });
  if (a.status !== b.status || Math.abs(a.ral - b.ral) > 1e-9 || Math.abs(a.net_ottenuto - b.net_ottenuto) > 1e-9) {
    problems.push('due chiamate identiche a invertiNetto hanno prodotto risultati diversi.');
  }

  // La mappa costruita due volte con lo stesso input deve avere gli
  // stessi tratti.
  const m1 = costruisciMappaMonotona(rulebook, TEMPLATE, { ralMax: 20000 });
  const m2 = costruisciMappaMonotona(rulebook, TEMPLATE, { ralMax: 20000 });
  if (JSON.stringify(m1.segments) !== JSON.stringify(m2.segments)) {
    problems.push('due costruzioni identiche della mappa monotona hanno prodotto tratti diversi.');
  }

  return { pass: problems.length === 0, problems };
}

/* ------------------------------------------------------------------ *
 * Riepilogo e uscita                                                  *
 * ------------------------------------------------------------------ */

function main() {
  let allOk = true;

  console.log('Banco di prova dell\'inversa CUNEO\n');

  for (const year of YEARS) {
    const rulebook = loadRulebook(year);
    const t0 = Date.now();
    const netMap = costruisciMappaMonotona(rulebook, TEMPLATE, { ralMax: REINVERSION_MAX });
    const buildMs = Date.now() - t0;

    console.log(`Anno ${year} (mappa costruita in ${buildMs} ms, ${netMap.segments.length} tratti, ${netMap.evaluations} valutazioni)`);

    const reinversione = checkReinversione(rulebook, year, netMap);
    console.log(
      `  reinversione: ${reinversione.ok} ok, ${reinversione.ambigue} ambigue dichiarate correttamente, ${reinversione.problems.length} problemi`
    );
    for (const p of reinversione.problems.slice(0, 10)) console.log(`    ${JSON.stringify(p)}`);
    if (reinversione.problems.length > 0) allOk = false;

    const buco = checkBucoReale(rulebook, year, netMap);
    if (!buco.found) {
      console.log(`  buco reale: ${buco.note}`);
    } else {
      console.log(
        `  buco reale: target ${buco.target.toFixed(2)} fra RAL ${buco.buco.a.ralHigh} (netto ${buco.buco.a.netHigh.toFixed(2)}) e RAL ${buco.buco.b.ralLow} (netto ${buco.buco.b.netLow.toFixed(2)}): ${buco.pass ? 'dichiarato correttamente' : 'FALLITO'}`
      );
      for (const p of buco.problems) console.log(`    ${p}`);
      if (!buco.pass) allOk = false;
    }

    const ambiguita = checkAmbiguitaReale(rulebook, year, netMap);
    if (!ambiguita.found) {
      console.log(`  ambiguità reale: ${ambiguita.note}`);
    } else {
      console.log(`  ambiguità reale: target ${ambiguita.target.toFixed(2)}: ${ambiguita.pass ? 'dichiarata correttamente' : 'FALLITA'}`);
      for (const p of ambiguita.problems) console.log(`    ${p}`);
      if (!ambiguita.pass) allOk = false;
    }

    const robustezza = checkRobustezza(rulebook, netMap);
    console.log(`  robustezza: ${robustezza.pass ? 'ok' : 'FALLITA'}`);
    for (const p of robustezza.problems) console.log(`    ${p}`);
    if (!robustezza.pass) allOk = false;

    console.log('');
  }

  console.log(`Esito complessivo: ${allOk ? 'PASS' : 'FAIL'}\n`);
  process.exit(allOk ? 0 : 1);
}

main();
