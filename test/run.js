#!/usr/bin/env node
'use strict';

/*
 * Banco di prova del motore fiscale CUNEO.
 *
 * Uso: node test/run.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Due blocchi.
 * 1. I 39 casi golden di test/golden.json, con lo scarto voce per voce
 *    sui fallimenti e il punto della catena a cui risale ogni scarto.
 * 2. Controlli di sanità su tutto il dominio, da zero a 300.000 di RAL,
 *    per i tre anni: monotonia del netto con le discese isolate e
 *    attribuite a un istituto o a una soglia locale dichiarata nel
 *    rulebook, somma delle componenti pari al totale ad ogni punto della
 *    catena, nessuna imposta negativa, indipendenza dall'ordine con cui
 *    gli istituti compaiono nel rulebook a parità di chain_hook.
 *
 * Zero dipendenze: solo moduli nativi di Node e src/motore.js.
 */

const fs = require('fs');
const path = require('path');
const { calcola, roundToStep } = require('../src/motore.js');
const { eseguiGolden } = require('../src/prove.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];
const SWEEP_MAX = 300000;
const SWEEP_STEP = 1; // passo fine sul dominio: i gradini reali del rulebook sono larghi decine o centinaia di euro
const DESCENT_TOLERANCE = 0.005; // sotto questa soglia una discesa è rumore di arrotondamento, non un gradino
const ORDER_CHECK_SAMPLES = [0, 5000, 8600, 15200, 20500, 23100, 25400, 35200, 40200, 55200, 65000, 130000, 211900];

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
}

function loadGolden() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'golden.json'), 'utf8'));
}

/* ------------------------------------------------------------------ *
 * Blocco 1: casi golden                                              *
 * ------------------------------------------------------------------ */

// Il confronto fra valore atteso e valore prodotto vive in `src/prove.js`
// dalla Fase 5, perché lo stesso identico controllo gira anche dentro la
// pagina al caricamento. Qui resta il banco: i golden più i controlli di
// sanità sul dominio, che nella pagina non hanno posto.
function runGoldenCases(golden) {
  const rulebooks = Object.fromEntries(YEARS.map((y) => [y, loadRulebook(y)]));
  return eseguiGolden(rulebooks, golden).casi;
}

/* ------------------------------------------------------------------ *
 * Blocco 2: controlli di sanità sul dominio                          *
 * ------------------------------------------------------------------ */

function makeInput(RAL) {
  return {
    annual_gross_pay_RAL: RAL,
    region: 'lombardia',
    municipality: 'milano',
    days_worked_in_year: 365,
    post_1996_pension_enrollment: true,
    dependents: 0,
    other_income: 0,
    monthly_installments_for_net_average: 14,
  };
}

// Cerca, fra un punto e il successivo, un incrocio di soglia dichiarato nel
// rulebook che possa spiegare una discesa: un confine di banda di un
// istituto attivo, il perimetro di applicazione o lo scatto del cancello di
// spettanza, il limite di eleggibilità, oppure lo scalino di esenzione di
// un'addizionale locale. Non calcola quanto ciascuna soglia pesi sul netto:
// si limita a verificare che almeno una soglia reale sia stata attraversata
// nell'intervallo, così la discesa non resta senza spiegazione.
function findThresholdCrossings(rulebook, before, after) {
  const crossings = [];

  for (const hookName of rulebook.chain) {
    const hookBefore = before.chain.find((h) => h.hook === hookName);
    const hookAfter = after.chain.find((h) => h.hook === hookName);
    for (let i = 0; i < hookBefore.institutes.length; i += 1) {
      const tBefore = hookBefore.institutes[i];
      const tAfter = hookAfter.institutes[i];
      const institute = rulebook.institutes[tBefore.key];
      if (institute.active.value !== true) continue;

      if (tBefore.input_value != null && tAfter.input_value != null) {
        for (const band of institute.bands) {
          if (band.up_to != null && tBefore.input_value <= band.up_to && tAfter.input_value > band.up_to) {
            crossings.push({ type: 'confine di banda', institute: tBefore.key, boundary: band.up_to, variable: institute.input_variable });
          }
        }
      }

      if (institute.entitlement_gate) {
        const gate = institute.entitlement_gate;
        if (gate.applies_up_to && tBefore.input_value <= gate.applies_up_to.value && tAfter.input_value > gate.applies_up_to.value) {
          crossings.push({ type: 'perimetro del cancello', institute: tBefore.key, boundary: gate.applies_up_to.value });
        }
        if (tBefore.gate && tAfter.gate && tBefore.gate.in_scope && tAfter.gate.in_scope && tBefore.gate.open !== tAfter.gate.open) {
          crossings.push({ type: 'scatto del cancello', institute: tBefore.key, from: tBefore.gate.open, to: tAfter.gate.open });
        }
      }

      if (institute.eligibility && tBefore.eligibility && tAfter.eligibility) {
        const limit = institute.eligibility.up_to.value;
        if (tBefore.eligibility.value <= limit && tAfter.eligibility.value > limit) {
          crossings.push({ type: 'limite di eleggibilità', institute: tBefore.key, boundary: limit });
        }
      }
    }
  }

  const taxBefore = before.taxable_income;
  const taxAfter = after.taxable_income;
  const surtaxScopes = [
    ['regionale', rulebook.local_surtaxes.regional.regions[before.local_surtaxes.regional.region]],
    ['comunale', rulebook.local_surtaxes.municipal.municipalities[before.local_surtaxes.municipal.municipality]],
  ];
  for (const [scope, entry] of surtaxScopes) {
    if (entry.exemption && entry.exemption.threshold && entry.exemption.threshold.value != null) {
      const threshold = entry.exemption.threshold.value;
      if (taxBefore <= threshold && taxAfter > threshold) {
        crossings.push({ type: 'soglia di esenzione addizionale', scope, boundary: threshold });
      }
    }
  }

  // Il punto in cui l'imposta netta smette di essere zero è un gradino:
  // sotto, le addizionali non sono dovute e valgono zero; sopra, si pagano
  // per intero su tutto l'imponibile e non sull'eccedenza. Non è una banda
  // di istituto e nemmeno una soglia di esenzione, quindi va riconosciuto
  // per conto suo.
  if (
    rulebook.local_surtaxes.due_only_if_net_income_tax_due &&
    rulebook.local_surtaxes.due_only_if_net_income_tax_due.value === true &&
    before.net_irpef_due <= 0 &&
    after.net_irpef_due > 0
  ) {
    crossings.push({ type: 'debenza delle addizionali', boundary: 'imposta netta da zero a positiva' });
  }

  return crossings;
}

function checkMonotonicity(rulebook, year) {
  const unattributed = [];
  const attributed = [];
  let prevRAL = 0;
  let prev = calcola(rulebook, makeInput(0));

  for (let RAL = SWEEP_STEP; RAL <= SWEEP_MAX; RAL += SWEEP_STEP) {
    const current = calcola(rulebook, makeInput(RAL));
    if (current.net_annual < prev.net_annual - DESCENT_TOLERANCE) {
      const crossings = findThresholdCrossings(rulebook, prev, current);
      const entry = {
        year,
        ral_from: prevRAL,
        ral_to: RAL,
        delta: Number((current.net_annual - prev.net_annual).toFixed(2)),
        crossings,
      };
      if (crossings.length === 0) unattributed.push(entry);
      else attributed.push(entry);
    }
    prev = current;
    prevRAL = RAL;
  }

  return { unattributed, attributed };
}

// Verifica che, ad ogni punto della catena, il totale sia esattamente la
// base più la somma delle variazioni degli istituti, arrotondata secondo la
// convenzione dichiarata. Verifica anche che nessun importo di catena sia
// negativo, oltre il capping già applicato dal motore.
function checkChainConsistency(rulebook, year) {
  const problems = [];
  const step = SWEEP_STEP * 37; // campiona più rado di quanto serva alla sola monotonia: qui basta la coerenza aritmetica
  for (let RAL = 0; RAL <= SWEEP_MAX; RAL += step) {
    const result = calcola(rulebook, makeInput(RAL));
    for (const hook of result.chain) {
      const delta = hook.institutes.reduce((sum, t) => sum + (t.direction === 'decrease' ? -t.value : t.value), 0);
      const expectedUnrounded = hook.base.value + delta;
      if (Math.abs(expectedUnrounded - hook.total_unrounded) > 1e-6) {
        problems.push({ year, RAL, hook: hook.hook, kind: 'somma_componenti', expectedUnrounded, got: hook.total_unrounded });
      }
      const expectedTotal = Math.max(0, roundToStep(hook.total_unrounded, hook.rounding.step, hook.rounding.tie_break));
      if (Math.abs(expectedTotal - hook.total) > 1e-6) {
        problems.push({ year, RAL, hook: hook.hook, kind: 'arrotondamento', expectedTotal, got: hook.total });
      }
      if (hook.total < -1e-9) {
        problems.push({ year, RAL, hook: hook.hook, kind: 'negativo', got: hook.total });
      }
    }
    if (result.net_irpef_due < -1e-9) problems.push({ year, RAL, hook: 'net_irpef_due', kind: 'negativo', got: result.net_irpef_due });
    if (result.net_annual < -1e-9) problems.push({ year, RAL, hook: 'net_annual', kind: 'negativo', got: result.net_annual });
  }
  return problems;
}

// Ricostruisce il rulebook con l'oggetto institutes in ordine inverso e
// verifica che il risultato non cambi: nessun calcolo del motore deve
// dipendere dall'ordine con cui il rulebook elenca gli istituti a parità
// di chain_hook.
function checkOrderIndependence(rulebook, year) {
  const reversedInstitutes = {};
  for (const key of Object.keys(rulebook.institutes).reverse()) reversedInstitutes[key] = rulebook.institutes[key];
  const reordered = { ...rulebook, institutes: reversedInstitutes };

  const problems = [];
  for (const RAL of ORDER_CHECK_SAMPLES) {
    const a = calcola(rulebook, makeInput(RAL));
    const b = calcola(reordered, makeInput(RAL));
    if (Math.abs(a.net_annual - b.net_annual) > 1e-6) {
      problems.push({ year, RAL, original: a.net_annual, reordered: b.net_annual });
    }
  }
  return problems;
}

/* ------------------------------------------------------------------ *
 * Riepilogo e uscita                                                  *
 * ------------------------------------------------------------------ */

function stampaGolden(results) {
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nCasi golden: ${passed}/${results.length} superati.\n`);
  for (const r of results) {
    if (r.pass) continue;
    console.log(`  FALLITO ${r.id}${r.label ? `: ${r.label}` : ''}`);
    if (r.crashed) {
      console.log(`    errore del motore: ${r.crashed.message}`);
      continue;
    }
    for (const f of r.failures) {
      console.log(
        `    [${f.hook}] ${f.field}: atteso ${f.expected}, ottenuto ${f.actual}${f.scarto != null ? ` (scarto ${f.scarto})` : ''}`
      );
    }
  }
}

function stampaSanita(perAnno) {
  console.log('\nControlli di sanità sul dominio 0-300.000:\n');
  for (const { year, monotonicity, consistency, order } of perAnno) {
    console.log(`  Anno ${year}`);
    console.log(`    discese attribuite: ${monotonicity.attributed.length}`);
    for (const a of monotonicity.attributed) {
      const cause = a.crossings.map((c) => (c.institute ? `${c.type} di ${c.institute}` : `${c.type} ${c.scope || ''}`)).join('; ');
      console.log(`      RAL ${a.ral_from}→${a.ral_to}: netto ${a.delta}, causa: ${cause}`);
    }
    console.log(`    discese non attribuite: ${monotonicity.unattributed.length}`);
    for (const u of monotonicity.unattributed.slice(0, 10)) {
      console.log(`      RAL ${u.ral_from}→${u.ral_to}: netto ${u.delta}, nessuna soglia dichiarata trovata`);
    }
    console.log(`    coerenza somma/arrotondamento/negatività: ${consistency.length === 0 ? 'ok' : `${consistency.length} problemi`}`);
    for (const p of consistency.slice(0, 10)) console.log(`      ${JSON.stringify(p)}`);
    console.log(`    indipendenza dall'ordine degli istituti: ${order.length === 0 ? 'ok' : `${order.length} problemi`}`);
    for (const p of order.slice(0, 10)) console.log(`      ${JSON.stringify(p)}`);
  }
}

function main() {
  const golden = loadGolden();
  const goldenResults = runGoldenCases(golden);
  stampaGolden(goldenResults);

  const perAnno = YEARS.map((year) => {
    const rulebook = loadRulebook(year);
    return {
      year,
      monotonicity: checkMonotonicity(rulebook, year),
      consistency: checkChainConsistency(rulebook, year),
      order: checkOrderIndependence(rulebook, year),
    };
  });
  stampaSanita(perAnno);

  const goldenOk = goldenResults.every((r) => r.pass);
  const sanitaOk = perAnno.every(
    (a) => a.monotonicity.unattributed.length === 0 && a.consistency.length === 0 && a.order.length === 0
  );

  console.log(`\nEsito complessivo: ${goldenOk && sanitaOk ? 'PASS' : 'FAIL'}\n`);
  process.exit(goldenOk && sanitaOk ? 0 : 1);
}

main();
