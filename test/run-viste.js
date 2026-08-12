#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/viste.js, le tre proiezioni sul motore unico.
 *
 * Uso: node test/run-viste.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Non riverifica l'aritmetica del motore, dell'inversa o del costo
 * azienda: quel lavoro lo fanno già run.js, run-inversa.js e
 * run-datore.js. Qui si controlla una cosa sola, quella che la tesi del
 * progetto promette: sullo stesso input, le tre viste restano coerenti fra
 * loro senza bisogno di un controllo a posteriori che le tenga allineate.
 *
 * Tre blocchi.
 * 1. Sullo stesso input, il netto della vista Dipendente e il netto che
 *    la vista Azienda usa per calcolare il cuneo sono lo stesso numero.
 * 2. La vista Trattativa, interrogata col netto della vista Dipendente,
 *    torna alla RAL di partenza: chiude il cerchio.
 * 3. Il confronto fra due ipotesi, una RAL diretta e il netto obiettivo
 *    che quella stessa RAL produce, arriva a differenza zero.
 *
 * In coda, un controllo sul vincolo di prestazione: la vista Trattativa,
 * con la mappa già costruita, risponde in una frazione del tempo che
 * costa costruire quella mappa.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const {
  vistaDipendente,
  vistaAzienda,
  costruisciMappaTrattativa,
  daNettoARAL,
  confrontaIpotesi,
} = require('../src/viste.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];
const EPS = 1e-6;

// Tolleranza sul netto e sulla RAL: la stessa che usa test/run-inversa.js
// per lo stesso motivo, la ricerca dimezzata converge entro un centesimo
// di netto, non esattamente a zero.
const NET_TOLERANCE = 0.02;
const RAL_TOLERANCE = 1.5;

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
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

function makeInput(RAL) {
  return Object.assign({}, TEMPLATE, { annual_gross_pay_RAL: RAL });
}

// Campione di RAL sui tre anni: punti bassi, punti sui gradini noti dal
// WORKLOG (15.000, la soglia di Milano), punti alti, non solo quelli già
// scelti dai golden.
const RAL_SAMPLES = [0, 1, 8600, 15000, 15002, 23100, 28000, 30000, 45000, 65000, 120000, 211900];

/* ------------------------------------------------------------------ *
 * Blocco 1: stesso netto fra vista Dipendente e vista Azienda        *
 * ------------------------------------------------------------------ */

function checkNettoCoerente(rulebook, year, problems) {
  for (const RAL of RAL_SAMPLES) {
    const input = makeInput(RAL);
    const dip = vistaDipendente(rulebook, input);
    const az = vistaAzienda(rulebook, input);

    if (Math.abs(dip.risultato.net_annual - az.risultato.net_pay) > EPS) {
      problems.push({ year, RAL, kind: 'netto_diverso_dip_az', dipendente: dip.risultato.net_annual, azienda: az.risultato.net_pay });
    }
    if (az.cuneo && Math.abs(az.cuneo.net_pay - dip.risultato.net_annual) > EPS) {
      problems.push({ year, RAL, kind: 'netto_diverso_dal_cuneo', cuneo_net_pay: az.cuneo.net_pay, dipendente: dip.risultato.net_annual });
    }
    // Lo stesso netto deve comparire anche dentro il risultato grezzo del
    // motore che ciascuna vista porta con sé in coda, non solo nel riepilogo.
    if (Math.abs(dip.motore.net_annual - az.datore.employee_result.net_annual) > EPS) {
      problems.push({ year, RAL, kind: 'netto_diverso_nel_dettaglio_grezzo' });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 2: la vista Trattativa chiude il cerchio                    *
 * ------------------------------------------------------------------ */

function checkTrattativaChiudeIlCerchio(rulebook, year, netMap, problems) {
  for (const RAL of RAL_SAMPLES) {
    const input = makeInput(RAL);
    const dip = vistaDipendente(rulebook, input);
    const targetNet = dip.risultato.net_annual;

    const trat = daNettoARAL(rulebook, targetNet, TEMPLATE, { netMap });

    if (trat.status === 'irraggiungibile') {
      // Un netto nato da una RAL vera dev'essere sempre raggiungibile
      // almeno dalla RAL che l'ha prodotto.
      problems.push({ year, RAL, kind: 'trattativa_irraggiungibile_inatteso', targetNet });
      continue;
    }

    if (Math.abs(trat.net_ottenuto - targetNet) > NET_TOLERANCE) {
      problems.push({ year, RAL, kind: 'trattativa_netto_non_riprodotto', targetNet, ottenuto: trat.net_ottenuto });
    }

    // Il quadro allegato alla RAL trovata deve portare lo stesso netto:
    // è la stessa proprietà del blocco 1, vista dal lato Trattativa.
    if (Math.abs(trat.quadro.net_annual - trat.net_ottenuto) > EPS) {
      problems.push({ year, RAL, kind: 'quadro_trattativa_incoerente', quadro: trat.quadro.net_annual, net_ottenuto: trat.net_ottenuto });
    }

    if (trat.status === 'trovata') {
      if (Math.abs(trat.ral - RAL) > RAL_TOLERANCE) {
        problems.push({ year, RAL, kind: 'ral_non_richiusa', targetNet, ral_trovata: trat.ral });
      }
      continue;
    }

    // status 'ambigua': la RAL di partenza deve comparire fra la
    // principale e le alternative, esattamente come verifica
    // test/run-inversa.js sull'inversa nuda.
    const candidati = [trat.ral, ...trat.alternative.map((a) => a.ral)];
    const trovaOriginale = candidati.some((r) => Math.abs(r - RAL) <= RAL_TOLERANCE);
    if (!trovaOriginale) {
      problems.push({ year, RAL, kind: 'ambigua_senza_ral_di_partenza', targetNet, candidati });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 3: confronto di due ipotesi equivalenti a differenza zero   *
 * ------------------------------------------------------------------ */

function checkConfrontoIpotesiEquivalenti(rulebook, year, netMap, problems) {
  for (const RAL of RAL_SAMPLES) {
    const forward = calcola(rulebook, makeInput(RAL));
    const cmp = confrontaIpotesi(rulebook, { RAL }, { targetNet: forward.net_annual }, TEMPLATE, { netMap });

    if (!cmp.A.quadro || !cmp.B.quadro) {
      problems.push({ year, RAL, kind: 'confronto_senza_quadro', A: cmp.A.quadro, B: cmp.B.quadro });
      continue;
    }
    if (!cmp.differenza) {
      problems.push({ year, RAL, kind: 'confronto_senza_differenza' });
      continue;
    }
    if (Math.abs(cmp.differenza.net_annual) > NET_TOLERANCE) {
      problems.push({ year, RAL, kind: 'differenza_netto_non_zero', differenza: cmp.differenza.net_annual });
    }
    if (Math.abs(cmp.differenza.RAL) > RAL_TOLERANCE) {
      problems.push({ year, RAL, kind: 'differenza_ral_non_zero', differenza: cmp.differenza.RAL });
    }
    if (cmp.leve_fiscalita_agevolata.disponibile !== false) {
      problems.push({ year, RAL, kind: 'leve_fiscalita_dichiarata_disponibile_per_errore' });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 4: il vincolo di prestazione sulla mappa                    *
 * ------------------------------------------------------------------ */

function checkPrestazioneMappa(rulebook, year, problems) {
  const t0 = Date.now();
  const netMap = costruisciMappaTrattativa(rulebook, TEMPLATE, { ralMax: 300000 });
  const buildMs = Date.now() - t0;

  const CHIAMATE = 20;
  const t1 = Date.now();
  for (let i = 0; i < CHIAMATE; i += 1) {
    const RAL = 10000 + i * 8000;
    const forward = calcola(rulebook, makeInput(RAL));
    daNettoARAL(rulebook, forward.net_annual, TEMPLATE, { netMap });
  }
  const totalMs = Date.now() - t1;
  const avgMs = totalMs / CHIAMATE;

  // La mappa costa secondi. Venti chiamate riuscite a interrogarla, senza
  // ricostruirla, devono costare insieme una piccola frazione di quel
  // tempo: il margine è ampio apposta, per non rendere il controllo
  // fragile alla macchina su cui gira, ma abbastanza stretto da fallire
  // se qualcuno facesse ricostruire la mappa a `daNettoARAL` per errore.
  if (totalMs > buildMs) {
    problems.push({
      year,
      kind: 'mappa_probabilmente_ricostruita',
      build_ms: buildMs,
      chiamate: CHIAMATE,
      totale_chiamate_ms: totalMs,
      media_ms: avgMs,
    });
  }

  return { buildMs, totalMs, avgMs, netMap };
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problems = [];

  console.log("Banco di prova di src/viste.js, coerenza fra le tre proiezioni\n");

  for (const year of YEARS) {
    const rulebook = loadRulebook(year);

    const prestazione = checkPrestazioneMappa(rulebook, year, problems);
    console.log(
      `Anno ${year}: mappa costruita in ${prestazione.buildMs} ms, ${RAL_SAMPLES.length === 0 ? 0 : 20} chiamate a daNettoARAL in ${prestazione.totalMs} ms (${prestazione.avgMs.toFixed(2)} ms/chiamata)`
    );

    checkNettoCoerente(rulebook, year, problems);
    checkTrattativaChiudeIlCerchio(rulebook, year, prestazione.netMap, problems);
    checkConfrontoIpotesiEquivalenti(rulebook, year, prestazione.netMap, problems);
  }

  console.log(`\nControlli su src/viste.js: ${problems.length === 0 ? 'tutti superati' : `${problems.length} problemi`}\n`);
  for (const p of problems.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problems.length > 30) console.log(`  ... e altri ${problems.length - 30}`);

  console.log(`\nEsito: ${problems.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main();
