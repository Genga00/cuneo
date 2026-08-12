#!/usr/bin/env node
'use strict';

/*
 * Esecuzione dei casi golden contro il motore.
 *
 * Questo file esisteva già, dentro `test/run.js`. Vive qui dalla Fase 5,
 * modulo 3, perché i golden devono girare in due posti: nel banco di prova
 * da riga di comando e dentro la pagina, al caricamento. Due copie della
 * stessa logica di confronto sarebbero state la duplicazione da cui nasce
 * questo progetto, un pezzo di catena ricalcolato per conto proprio. Il confronto è uno solo, e lo chiamano tutti e due.
 *
 * Cosa fa. Per ogni caso di `golden.json` esegue `calcola` con il rulebook
 * dell'anno del caso, poi mette a confronto ogni grandezza attesa con
 * quella prodotta, entro la tolleranza dichiarata dal caso. Non riassume:
 * restituisce riga per riga il valore atteso, quello ottenuto e lo scarto,
 * perché un caso rosso deve dire subito dove è rosso.
 *
 * Cosa non fa. I controlli di sanità sul dominio (monotonia, somme,
 * indipendenza dall'ordine) restano in `test/run.js`: costano una scansione
 * a passo di un euro su tutto il dominio e non hanno posto dentro una
 * pagina che deve rispondere in cinque secondi.
 *
 * Vincoli. V1: nessun numero di origine normativa, nessun anno. Le chiavi
 * dinamiche (regione, comune, mensilità) si costruiscono dagli input del
 * caso. V5: funzione pura, gira in Node e nel browser senza toccare nulla.
 */

const { calcola } = require('./motore.js');

// Mappa ogni campo confrontabile del risultato atteso al valore che il
// motore produce, con l'indicazione di quale punto della catena lo
// determina. Le chiavi con nome dinamico (regione, comune, mensilità) si
// costruiscono dagli input del caso.
function costruisciConfronti(result, expected, inputs) {
  const regionKey = `regional_${inputs.region}`;
  const municipalKey = `municipal_${inputs.municipality}`;
  const monthlyKey = `net_monthly_average_${inputs.monthly_installments_for_net_average}_installments`;

  const righe = [
    ['employee_contributions.value', 'employee_contributions', expected.employee_contributions.value, result.employee_contributions.value],
    [
      'employee_contributions.contribution_base_used',
      'employee_contributions',
      expected.employee_contributions.contribution_base_used,
      result.employee_contributions.contribution_base_used,
    ],
    ['taxable_income', 'taxable_income', expected.taxable_income, result.taxable_income],
    ['gross_tax', 'gross_tax', expected.gross_tax, result.gross_tax],
  ];

  for (const key of Object.keys(expected.tax_credits)) {
    righe.push([`tax_credits.${key}`, 'tax_credits', expected.tax_credits[key], result.tax_credits[key]]);
  }
  righe.push(['net_irpef_due', 'tax_credits (netto IRPEF)', expected.net_irpef_due, result.net_irpef_due]);

  righe.push(['local_surtaxes.' + regionKey, 'local_surtaxes', expected.local_surtaxes[regionKey], result.local_surtaxes.regional.amount]);
  righe.push(['local_surtaxes.' + municipalKey, 'local_surtaxes', expected.local_surtaxes[municipalKey], result.local_surtaxes.municipal.amount]);
  righe.push(['local_surtaxes.total', 'local_surtaxes', expected.local_surtaxes.total, result.local_surtaxes.total]);

  for (const key of Object.keys(expected.net_additions)) {
    righe.push([`net_additions.${key}`, 'net_additions', expected.net_additions[key], result.net_additions[key]]);
  }

  righe.push(['net_annual', 'netto finale', expected.net_annual, result.net_annual]);
  righe.push([monthlyKey, 'netto finale (mensilizzato)', expected[monthlyKey], result.net_monthly_average]);

  return righe;
}

/*
 * Esegue un caso e restituisce il suo esito completo.
 *
 * `rulebook` è quello dell'anno del caso, scelto dal chiamante.
 * `tolleranzaDefault` è quella dichiarata in testa a `golden.json`, usata
 * quando il caso non ne porta una propria.
 */
function eseguiCaso(rulebook, caso, tolleranzaDefault) {
  const tolleranza = caso.tolerance_eur != null ? caso.tolerance_eur : tolleranzaDefault;

  let result;
  try {
    result = calcola(rulebook, caso.inputs);
  } catch (errore) {
    return { id: caso.id, label: caso.label, tax_year: caso.tax_year, pass: false, crashed: errore, tolleranza, righe: [], failures: [] };
  }

  const righe = costruisciConfronti(result, caso.expected, caso.inputs).map(([campo, punto, atteso, ottenuto]) => ({
    campo,
    punto,
    atteso,
    ottenuto,
    // Un valore atteso assente non è un confronto riuscito: è un caso
    // scritto male, e va rosso come uno scarto fuori tolleranza.
    ok: atteso != null && Math.abs(atteso - ottenuto) <= tolleranza,
    scarto: atteso == null ? null : Number((ottenuto - atteso).toFixed(4)),
  }));

  const failures = righe
    .filter((r) => !r.ok)
    .map((r) => ({ field: r.campo, hook: r.punto, expected: r.atteso, actual: r.ottenuto, scarto: r.scarto }));

  return {
    id: caso.id,
    label: caso.label,
    tax_year: caso.tax_year,
    pass: failures.length === 0,
    crashed: null,
    tolleranza,
    righe,
    failures,
  };
}

/*
 * Esegue tutti i casi di un `golden.json`.
 *
 * `rulebooks` è una mappa da anno d'imposta a rulebook: la stessa che usa
 * la pagina, e quella che il banco di prova costruisce leggendo i file. Un
 * caso il cui anno non è nella mappa non si dà per riuscito: risulta
 * fallito con il motivo scritto, altrimenti un anno dimenticato sparirebbe
 * dal conteggio invece di farsi notare.
 */
function eseguiGolden(rulebooks, golden) {
  const tolleranzaDefault = golden.tolerance ? golden.tolerance.default_eur : null;
  const casi = golden.cases.map((caso) => {
    const rulebook = rulebooks[caso.tax_year];
    if (!rulebook) {
      return {
        id: caso.id,
        label: caso.label,
        tax_year: caso.tax_year,
        pass: false,
        crashed: new Error(`Nessun rulebook caricato per l'anno d'imposta ${caso.tax_year}.`),
        tolleranza: tolleranzaDefault,
        righe: [],
        failures: [],
      };
    }
    return eseguiCaso(rulebook, caso, tolleranzaDefault);
  });

  return {
    totale: casi.length,
    passati: casi.filter((c) => c.pass).length,
    tutti_passati: casi.every((c) => c.pass),
    casi,
  };
}

module.exports = { eseguiGolden, eseguiCaso, costruisciConfronti };
