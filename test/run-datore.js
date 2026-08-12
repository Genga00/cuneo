#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/datore.js, la risalita al costo azienda.
 *
 * Uso: node test/run-datore.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Autonomo da test/run.js: non lo tocca, non ne dipende. Importa solo
 * src/motore.js e src/datore.js, come fa test/run.js con il motore.
 *
 * Tre controlli, sugli stessi input dei 39 casi golden più un campione
 * fitto di RAL sui tre anni:
 * 1. la somma delle voci del costo torna al totale dichiarato;
 * 2. il costo azienda non scende mai sotto la RAL;
 * 3. il controllo che vale davvero: costo azienda meno tutte le
 *    trattenute e i contributi, datore e lavoratore, dà lo stesso netto
 *    che src/motore.js calcola per lo stesso input. È il punto che lega
 *    la vista Azienda alla vista Dipendente sullo stesso caso.
 *
 * In più, un controllo sulla dichiarazione: quando il chiamante impone un
 * parametro configurabile, il risultato deve dirlo, e deve dire il
 * contrario quando usa il default del rulebook.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { calcolaCostoAzienda } = require('../src/datore.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];
const EPS = 1e-6;

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
}

function loadGoldenInputs() {
  const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'golden.json'), 'utf8'));
  return golden.cases.map((c) => ({ id: c.id, tax_year: c.tax_year, inputs: c.inputs }));
}

function makeInput(RAL, overrides) {
  return Object.assign(
    {
      annual_gross_pay_RAL: RAL,
      region: 'lombardia',
      municipality: 'milano',
      days_worked_in_year: 365,
      post_1996_pension_enrollment: true,
      dependents: 0,
      other_income: 0,
      monthly_installments_for_net_average: 14,
    },
    overrides
  );
}

/* ------------------------------------------------------------------ *
 * Controllo 1: somma delle voci = totale dichiarato                  *
 * ------------------------------------------------------------------ */

function checkSumMatchesTotal(label, rulebook, input, problems) {
  const r = calcolaCostoAzienda(rulebook, input);
  if (r.total_cost_excluding_tfr == null) return; // nessun controllo possibile se un componente manca, dichiarato altrove

  const sumExcludingTfr = r.RAL + r.employer_contributions.value + r.employer_tfr_additional_contribution.value + r.inail.value;
  if (Math.abs(sumExcludingTfr - r.total_cost_excluding_tfr) > EPS) {
    problems.push({ label, kind: 'somma_esclusa_tfr', expected: r.total_cost_excluding_tfr, got: sumExcludingTfr });
  }

  if (r.total_cost_including_tfr != null) {
    const sumIncludingTfr = r.total_cost_excluding_tfr + r.tfr.annual_accrual.value;
    if (Math.abs(sumIncludingTfr - r.total_cost_including_tfr) > EPS) {
      problems.push({ label, kind: 'somma_inclusa_tfr', expected: r.total_cost_including_tfr, got: sumIncludingTfr });
    }
  }

  if (r.wedge) {
    const b = r.wedge.breakdown;
    const sumWedge =
      b.employer_aggregate_contributions + b.employer_tfr_additional_contribution + b.employer_inail + b.employee_contributions + b.net_irpef_due + b.local_surtaxes - b.net_additions_credit;
    if (Math.abs(sumWedge - r.wedge.total_wedge) > EPS) {
      problems.push({ label, kind: 'somma_cuneo', expected: r.wedge.total_wedge, got: sumWedge });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 2: il costo azienda non scende mai sotto la RAL          *
 * ------------------------------------------------------------------ */

function checkCostNeverBelowRAL(label, rulebook, input, problems) {
  const r = calcolaCostoAzienda(rulebook, input);
  if (r.total_cost_excluding_tfr != null && r.total_cost_excluding_tfr < r.RAL - EPS) {
    problems.push({ label, kind: 'costo_sotto_RAL_esclusa_tfr', RAL: r.RAL, got: r.total_cost_excluding_tfr });
  }
  if (r.total_cost_including_tfr != null && r.total_cost_including_tfr < r.total_cost_excluding_tfr - EPS) {
    problems.push({ label, kind: 'costo_con_tfr_sotto_costo_senza_tfr', excluding: r.total_cost_excluding_tfr, including: r.total_cost_including_tfr });
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 3, quello che vale davvero: la riconciliazione col netto *
 * ------------------------------------------------------------------ */

function checkWedgeReconcilesWithNet(label, rulebook, input, problems) {
  const r = calcolaCostoAzienda(rulebook, input);
  const netFromEngine = calcola(rulebook, input).net_annual;

  if (Math.abs(r.employee_result.net_annual - netFromEngine) > EPS) {
    problems.push({ label, kind: 'netto_datore_diverso_da_motore', datore: r.employee_result.net_annual, motore: netFromEngine });
  }

  if (r.wedge == null) return;
  const reconciled = r.wedge.company_cost - r.wedge.total_wedge;
  if (Math.abs(reconciled - netFromEngine) > EPS) {
    problems.push({ label, kind: 'cuneo_non_riconcilia_col_netto', company_cost: r.wedge.company_cost, total_wedge: r.wedge.total_wedge, netto_atteso: netFromEngine, netto_ottenuto: reconciled });
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 4: la dichiarazione di default contro valore imposto     *
 * ------------------------------------------------------------------ */

function checkParamDeclaration(problems) {
  const rulebook = loadRulebook(2026);
  const input = makeInput(30000);

  const withDefaults = calcolaCostoAzienda(rulebook, input);
  if (withDefaults.employer_contributions.rate.origin !== 'default del rulebook') {
    problems.push({ kind: 'origine_default_non_dichiarata', got: withDefaults.employer_contributions.rate.origin });
  }
  if (withDefaults.inail.rate.origin !== 'default del rulebook') {
    problems.push({ kind: 'origine_default_inail_non_dichiarata', got: withDefaults.inail.rate.origin });
  }
  if (!withDefaults.employer_contributions.rate.source) {
    problems.push({ kind: 'default_senza_fonte' });
  }

  const withOverride = calcolaCostoAzienda(rulebook, input, { total_employer_rate: 0.31, inail_rate: 0.01 });
  if (withOverride.employer_contributions.rate.origin !== 'valore imposto dal chiamante') {
    problems.push({ kind: 'origine_override_non_dichiarata', got: withOverride.employer_contributions.rate.origin });
  }
  if (withOverride.employer_contributions.rate.value !== 0.31) {
    problems.push({ kind: 'override_non_applicato', got: withOverride.employer_contributions.rate.value });
  }
  if (withOverride.inail.rate.value !== 0.01) {
    problems.push({ kind: 'override_inail_non_applicato', got: withOverride.inail.rate.value });
  }
  if (withOverride.employer_contributions.value === withDefaults.employer_contributions.value) {
    problems.push({ kind: 'override_non_riflesso_nel_costo' });
  }
  // L'override non deve alterare il default dichiarato dal rulebook, che resta leggibile per confronto.
  if (withOverride.employer_contributions.rate.rulebook_default !== rulebook.employer_contributions.total_employer_rate.value) {
    problems.push({ kind: 'default_rulebook_perso_con_override' });
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 5: il massimale tocca solo le componenti dichiarate      *
 * ------------------------------------------------------------------ */

// Il massimale è il massimale della base contributiva e pensionabile:
// vale per la quota IVS e non per NASpI, CUAF, malattia, maternità, Fondo
// di Garanzia, CIGS, contributo aggiuntivo TFR e premio INAIL. Fino alla
// Fase 7 il modulo lo applicava a tutto, e sopra la soglia il costo
// azienda cresceva di un euro esatto per ogni euro di RAL in più, come se
// il datore non pagasse più niente. Le proprietà si provano sull'output e
// non sul sorgente: un setaccio sul codice non distingue una base tagliata
// da una intera.
function checkCeilingSplit(problems) {
  for (const year of YEARS) {
    const rulebook = loadRulebook(year);
    const regola = rulebook.employer_contributions.ceiling_applies_to_components;
    if (!regola || !Array.isArray(regola.value)) {
      problems.push({ kind: 'regola_massimale_non_dichiarata', year });
      continue;
    }
    const aliquotaAggregata = rulebook.employer_contributions.total_employer_rate.value;
    const aliquotaSoggetta = Math.round(
      regola.value.reduce((acc, nome) => acc + rulebook.employer_contributions[nome].value, 0) * 1e6
    ) / 1e6;
    const aliquotaLibera = Math.round((aliquotaAggregata - aliquotaSoggetta) * 1e6) / 1e6;
    if (!(aliquotaLibera > 0)) {
      problems.push({ kind: 'aliquota_libera_non_positiva', year, aliquotaSoggetta, aliquotaAggregata });
    }
    const massimale = rulebook.employee_contributions.annual_contribution_ceiling.value;

    // Sotto la soglia la ripartizione non deve spostare nulla: tutte le
    // basi restano la RAL e il massimale non si dichiara applicato.
    const sotto = calcolaCostoAzienda(rulebook, makeInput(massimale - 10000));
    for (const [nome, voce] of [
      ['aggregato', sotto.employer_contributions],
      ['inail', sotto.inail],
      ['tfr_aggiuntivo', sotto.employer_tfr_additional_contribution],
    ]) {
      if (Math.abs(voce.base_used - sotto.RAL) > EPS) {
        problems.push({ kind: 'base_tagliata_sotto_il_massimale', year, voce: nome, base: voce.base_used, RAL: sotto.RAL });
      }
    }
    if (sotto.employer_contributions.ceiling_split.applies !== false) {
      problems.push({ kind: 'massimale_dichiarato_applicato_sotto_soglia', year });
    }

    // Sopra la soglia INAIL e contributo aggiuntivo TFR restano sull'intera
    // retribuzione, e la quota soggetta al massimale è quella dichiarata.
    const sopra = calcolaCostoAzienda(rulebook, makeInput(massimale + 100000));
    const split = sopra.employer_contributions.ceiling_split;
    if (Math.abs(split.ceiling_subject_rate - aliquotaSoggetta) > EPS) {
      problems.push({ kind: 'aliquota_soggetta_non_dal_rulebook', year, got: split.ceiling_subject_rate, atteso: aliquotaSoggetta });
    }
    if (Math.abs(sopra.inail.base_used - sopra.RAL) > EPS) {
      problems.push({ kind: 'inail_tagliato_dal_massimale_pensionistico', year, base: sopra.inail.base_used, RAL: sopra.RAL });
    }
    if (Math.abs(sopra.employer_tfr_additional_contribution.base_used - sopra.RAL) > EPS) {
      problems.push({ kind: 'contributo_tfr_tagliato_dal_massimale', year, base: sopra.employer_tfr_additional_contribution.base_used, RAL: sopra.RAL });
    }
    const attesoAggregato = sopra.RAL * aliquotaAggregata - (sopra.RAL - massimale) * aliquotaSoggetta;
    if (Math.abs(sopra.employer_contributions.value - attesoAggregato) > 0.01) {
      problems.push({ kind: 'aggregato_sopra_soglia_non_ripartito', year, got: sopra.employer_contributions.value, atteso: attesoAggregato });
    }

    // La proprietà che coglie il difetto originale: un euro di RAL in più
    // sopra il massimale deve costare più di un euro, perché le componenti
    // senza massimale continuano a maturare.
    const passo = 1000;
    const a = calcolaCostoAzienda(rulebook, makeInput(massimale + 20000));
    const b = calcolaCostoAzienda(rulebook, makeInput(massimale + 20000 + passo));
    const crescita = (b.total_cost_excluding_tfr - a.total_cost_excluding_tfr) / passo;
    const minimoAtteso = 1 + aliquotaLibera;
    if (crescita < minimoAtteso - 1e-4) {
      problems.push({ kind: 'costo_non_cresce_sopra_il_massimale', year, crescita, minimoAtteso });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problems = [];
  const rulebooks = Object.fromEntries(YEARS.map((y) => [y, loadRulebook(y)]));

  // Sui 39 casi golden, con l'input esatto di ciascun caso.
  const goldenInputs = loadGoldenInputs();
  for (const { id, tax_year, inputs } of goldenInputs) {
    const rulebook = rulebooks[tax_year];
    const label = `golden ${id}`;
    checkSumMatchesTotal(label, rulebook, inputs, problems);
    checkCostNeverBelowRAL(label, rulebook, inputs, problems);
    checkWedgeReconcilesWithNet(label, rulebook, inputs, problems);
  }

  // Su un campione fitto di RAL, sui tre anni, per non dipendere solo dai
  // punti che i golden hanno già scelto.
  const RAL_SAMPLES = [0, 1, 5000, 8600, 15200, 20000, 23100, 25400, 28000, 30000, 35200, 40200, 55200, 65000, 120000, 130000, 211900, 300000];
  for (const year of YEARS) {
    const rulebook = rulebooks[year];
    for (const RAL of RAL_SAMPLES) {
      const input = makeInput(RAL);
      const label = `sweep ${year} RAL=${RAL}`;
      checkSumMatchesTotal(label, rulebook, input, problems);
      checkCostNeverBelowRAL(label, rulebook, input, problems);
      checkWedgeReconcilesWithNet(label, rulebook, input, problems);
    }
  }

  checkParamDeclaration(problems);
  checkCeilingSplit(problems);

  console.log(`\nControlli su src/datore.js: ${problems.length === 0 ? 'tutti superati' : `${problems.length} problemi`}\n`);
  for (const p of problems.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problems.length > 30) console.log(`  ... e altri ${problems.length - 30}`);

  console.log(`\nEsito: ${problems.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main();
