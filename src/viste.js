#!/usr/bin/env node
'use strict';

/*
 * Viste CUNEO: le tre proiezioni che interrogano il motore unico.
 *
 * Jet HR ha nove calcolatori online che ricalcolano ciascuno un
 * pezzo della stessa catena. Questo file è la dimostrazione che un motore
 * solo basta per tutti loro. Non calcola nulla di suo: chiama `calcola`,
 * `invertiNetto`, `costruisciMappaMonotona` e `calcolaCostoAzienda`, e
 * dispone il loro risultato in tre forme diverse per tre lettori diversi.
 * Se una vista avesse bisogno di ricalcolare un pezzo di catena, la tesi
 * sarebbe già persa: il posto giusto per quel bisogno è una segnalazione
 * qui dentro, non una formula.
 *
 * Le tre viste.
 * `vistaDipendente` risponde al candidato: con questa RAL quanto prendo
 * netto, e cosa mi trattengono. `vistaAzienda` risponde al CFO: quanto mi
 * costa questa persona, e dov'è il cuneo. `vistaTrattativa` risponde al
 * recruiter: quale RAL serve per un netto obiettivo, e come si confrontano
 * due ipotesi sullo stesso schermo.
 *
 * Coerenza per costruzione, non per manutenzione. `vistaAzienda` non
 * calcola un proprio netto: lo prende da `calcolaCostoAzienda`, che a sua
 * volta lo prende chiamando `calcola` con lo stesso input che userebbe
 * `vistaDipendente`. Sullo stesso input, la stessa funzione pura restituisce
 * lo stesso numero: non è una promessa, è quello che significa "funzione
 * pura". `vistaTrattativa` chiude il cerchio nello stesso modo, chiamando
 * `invertiNetto` e poi `calcolaCostoAzienda` sulla RAL che l'inversa ha
 * trovato, senza mai toccare un'aliquota o uno scaglione.
 *
 * Il costo della mappa. `costruisciMappaMonotona` scansiona l'intero
 * dominio della RAL e costa secondi, non millisecondi. `vistaTrattativa`
 * non la ricostruisce mai da sola: la accetta già pronta in
 * `options.netMap`. Chi disegna l'interfaccia sopra questo file costruisce
 * la mappa una volta per combinazione di rulebook e template di input, con
 * `costruisciMappaTrattativa`, e la passa a ogni chiamata successiva.
 * `vistaDipendente` non importa nemmeno `inversa.js`: non può pagare quel
 * costo per definizione.
 *
 * Vincoli. V1: nessun numero di origine normativa qui dentro. V4: zero
 * dipendenze, gira in Node e nel browser senza build. V5: funzioni pure,
 * niente DOM, niente input da terminale, niente formattazione di valuta,
 * niente stampa. V6-V7: ogni numero porta la sua provenienza e il suo
 * stato di verifica fino all'output, nella stessa forma che usano già
 * `motore.js` e `datore.js`.
 *
 * La leva "a parità di costo come do più netto" passa da benefit_levers nel
 * rulebook, che il motore legge e non applica alla catena. Il campo che
 * `confrontaIpotesi` teneva dichiarato e vuoto ora lo riempie `leve.js`, che
 * porta a schermo le leve con le loro soglie e il motivo per cui nessuna
 * entra nel conto. Mostra e spiega, senza calcolare, come previsto da D-D.
 */

const { calcola } = require('./motore.js');
const { invertiNetto, costruisciMappaMonotona } = require('./inversa.js');
const { calcolaCostoAzienda } = require('./datore.js');
const { ETICHETTA_PUNTO } = require('./etichette.js');
const { leveFiscalitaAgevolata } = require('./leve.js');

/* ------------------------------------------------------------------ *
 * Vista Dipendente                                                    *
 * ------------------------------------------------------------------ */

function puntoCatena(motoreResult, hookName) {
  return motoreResult.chain.find((h) => h.hook === hookName);
}

// Scompone un punto della catena in righe piane: la base strutturale, se
// esiste, più ogni istituto che si è applicato. Ogni riga porta la sua
// formula e la sua fonte così come il motore le ha già calcolate: questa
// funzione le legge, non le ricalcola.
function righeDelPunto(motoreResult, hookName) {
  const punto = puntoCatena(motoreResult, hookName);
  if (!punto) return [];
  const righe = [];
  if (punto.base && punto.base.value !== 0) {
    righe.push({
      hook: hookName,
      chiave: null,
      etichetta: `${ETICHETTA_PUNTO[hookName]}, componente strutturale`,
      valore: punto.base.value,
      direzione: 'base',
      // Una base a scaglioni (l'IRPEF lorda) non porta una fonte unica in
      // `source`: la porta fascia per fascia in `steps`. Quando c'è, viaggia
      // con la riga invece di lasciare la provenienza solo nel campo vuoto.
      source: punto.base.source,
      steps: punto.base.steps || null,
      formula: punto.base.formula,
      note: null,
    });
  }
  for (const istituto of punto.institutes) {
    if (!istituto.applied) continue;
    righe.push({
      hook: hookName,
      chiave: istituto.key,
      etichetta: istituto.label,
      valore: istituto.value,
      direzione: istituto.direction,
      source: istituto.source,
      formula: istituto.formula,
      note: istituto.note,
    });
  }
  return righe;
}

// Le due voci di addizionale locale non sono istituti del rulebook, sono
// componenti della base strutturale del punto local_surtaxes. La loro
// provenienza vive dentro chain.local_surtaxes.base.components: questa
// funzione la legge da lì invece di lasciarla scoperta.
function righeAddizionali(motoreResult) {
  const punto = puntoCatena(motoreResult, 'local_surtaxes');
  const componenti = punto.base.components;
  return [
    {
      hook: 'local_surtaxes',
      chiave: 'regional',
      etichetta: `Addizionale regionale (${motoreResult.local_surtaxes.regional.region})`,
      valore: motoreResult.local_surtaxes.regional.amount,
      direzione: 'decrease',
      // Un'addizionale a scaglioni porta la fonte fascia per fascia in
      // `steps`, non in `source`: la stessa ragione della base dell'IRPEF
      // lorda in `righeDelPunto`.
      source: componenti.regional.source,
      steps: componenti.regional.steps || null,
      formula: componenti.regional.formula,
      note: componenti.regional.note,
    },
    {
      hook: 'local_surtaxes',
      chiave: 'municipal',
      etichetta: `Addizionale comunale (${motoreResult.local_surtaxes.municipal.municipality})`,
      valore: motoreResult.local_surtaxes.municipal.amount,
      direzione: 'decrease',
      source: componenti.municipal.source,
      steps: componenti.municipal.steps || null,
      formula: componenti.municipal.formula,
      note: componenti.municipal.note,
    },
  ];
}

/*
 * Vista Dipendente: il netto, davanti, e il perché, dietro.
 *
 * `rulebook` è uno dei tre anni caricati dal chiamante. `input` è
 * l'input che `calcola` già accetta. Nessuna mappa costruita, nessun
 * modulo diverso da `motore.js` importato: questa vista non paga mai il
 * costo dell'inversa.
 */
function vistaDipendente(rulebook, input) {
  const motore = calcola(rulebook, input);

  return {
    tax_year: motore.tax_year,
    risultato: {
      annual_gross_pay_RAL: motore.inputs.annual_gross_pay_RAL,
      net_annual: motore.net_annual,
      net_monthly_average: motore.net_monthly_average,
      monthly_installments: motore.monthly_installments,
    },
    riepilogo_trattenute: {
      employee_contributions: motore.employee_contributions.value,
      net_irpef_due: motore.net_irpef_due,
      local_surtaxes: motore.local_surtaxes.total,
      net_additions: motore.net_additions.total,
    },
    dettaglio: {
      employee_contributions: righeDelPunto(motore, 'employee_contributions'),
      taxable_income: righeDelPunto(motore, 'taxable_income'),
      gross_tax: righeDelPunto(motore, 'gross_tax'),
      tax_credits: righeDelPunto(motore, 'tax_credits'),
      local_surtaxes: righeAddizionali(motore),
      net_additions: righeDelPunto(motore, 'net_additions'),
    },
    motore,
  };
}

/* ------------------------------------------------------------------ *
 * Vista Azienda                                                       *
 * ------------------------------------------------------------------ */

/*
 * Vista Azienda: il costo, davanti, la scomposizione e i parametri
 * imposti o di default, dietro.
 *
 * `params`, opzionale, è lo stesso oggetto che accetta
 * `calcolaCostoAzienda`: `{ total_employer_rate, inail_rate }`. Ogni
 * parametro configurabile arriva già con la dichiarazione se è il
 * default del rulebook o un valore imposto dal chiamante, letta da
 * `datore.js` senza modifiche.
 */
function vistaAzienda(rulebook, input, params) {
  const datore = calcolaCostoAzienda(rulebook, input, params);

  // Quota del costo che arriva davvero al lavoratore contro quota
  // trattenuta lungo la catena, datore e lavoratore insieme. Il confronto
  // esclude il TFR dal costo, per lo stesso motivo per cui lo esclude
  // `datore.js` nel calcolo del cuneo: il TFR è retribuzione differita, non
  // è nel netto dell'anno, e mescolarlo romperebbe l'identità.
  const costoBase = datore.total_cost_excluding_tfr;
  const quotaAlLavoratore = costoBase == null ? null : datore.employee_result.net_annual / costoBase;
  const quotaCuneo = quotaAlLavoratore == null ? null : 1 - quotaAlLavoratore;

  return {
    tax_year: datore.tax_year,
    risultato: {
      RAL: datore.RAL,
      total_cost_excluding_tfr: datore.total_cost_excluding_tfr,
      total_cost_including_tfr: datore.total_cost_including_tfr,
      net_pay: datore.employee_result.net_annual,
      total_wedge: datore.wedge ? datore.wedge.total_wedge : null,
    },
    ripartizione_costo: {
      quota_al_lavoratore: quotaAlLavoratore,
      quota_cuneo: quotaCuneo,
      nota: 'Quota calcolata sul costo esclusa la quota TFR. Il TFR è retribuzione differita e non entra nel netto dell\'anno in corso.',
    },
    parametri: {
      total_employer_rate: datore.employer_contributions.rate,
      inail_rate: datore.inail.rate,
    },
    composizione_costo: {
      RAL: datore.RAL,
      employer_contributions: datore.employer_contributions,
      employer_tfr_additional_contribution: datore.employer_tfr_additional_contribution,
      inail: datore.inail,
      tfr: datore.tfr,
    },
    cuneo: datore.wedge,
    datore,
  };
}

/* ------------------------------------------------------------------ *
 * Vista Trattativa                                                    *
 * ------------------------------------------------------------------ */

/*
 * Costruisce la mappa a tratti monotoni una volta sola, per una
 * combinazione di rulebook e template di input. Chi disegna l'interfaccia
 * la chiama una sola volta quando l'utente sceglie anno, regione e comune,
 * la tiene in una variabile o in una cache tenuta lì, e la passa come
 * `options.netMap` a ogni chiamata di `daNettoARAL` o `confrontaIpotesi`
 * che segue. Non chiamarla di nuovo a ogni ricalcolo del netto obiettivo:
 * è il passo che costa secondi, non millisecondi.
 */
function costruisciMappaTrattativa(rulebook, inputTemplate, options) {
  return costruisciMappaMonotona(rulebook, inputTemplate, options);
}

function inputConRAL(inputTemplate, RAL) {
  return Object.assign({}, inputTemplate, { annual_gross_pay_RAL: RAL });
}

// Il quadro completo di una RAL: netto lavoratore e costo azienda sullo
// stesso numero, letti da `calcolaCostoAzienda`, che a sua volta li legge
// da `calcola`. Nessun ricalcolo: solo la stessa chiamata che farebbe
// `vistaAzienda`, con l'input costruito per questa RAL.
function quadroPerRAL(rulebook, RAL, inputTemplate, params) {
  const datore = calcolaCostoAzienda(rulebook, inputConRAL(inputTemplate, RAL), params);
  return {
    RAL,
    net_annual: datore.employee_result.net_annual,
    net_monthly_average: datore.employee_result.net_monthly_average,
    total_cost_excluding_tfr: datore.total_cost_excluding_tfr,
    total_cost_including_tfr: datore.total_cost_including_tfr,
    total_wedge: datore.wedge ? datore.wedge.total_wedge : null,
    datore,
  };
}

/*
 * Dal netto obiettivo alla RAL, con la gestione onesta dell'irraggiungibile
 * che `invertiNetto` già produce.
 *
 * `options` accetta tutto quello che accetta `invertiNetto`
 * (`netMap`, `netField`, `ralMax`, `step`, `tolerance`, `maxIterations`)
 * più `employerParams`, lo stesso oggetto `{ total_employer_rate,
 * inail_rate }` che `calcolaCostoAzienda` accetta come terzo argomento, per
 * il quadro di costo che questa funzione aggancia alla RAL trovata.
 */
function daNettoARAL(rulebook, targetNet, inputTemplate, options = {}) {
  const inversa = invertiNetto(rulebook, targetNet, inputTemplate, options);
  const params = options.employerParams;

  if (inversa.status === 'irraggiungibile') {
    return {
      status: inversa.status,
      target_net: inversa.target_net,
      net_field: inversa.net_field,
      tolerance_eur: inversa.tolerance_eur,
      raggiungibile_sotto: inversa.achievable_below
        ? { ral: inversa.achievable_below.ral, quadro: quadroPerRAL(rulebook, inversa.achievable_below.ral, inputTemplate, params) }
        : null,
      raggiungibile_sopra: inversa.achievable_above
        ? { ral: inversa.achievable_above.ral, quadro: quadroPerRAL(rulebook, inversa.achievable_above.ral, inputTemplate, params) }
        : null,
      inversa,
    };
  }

  return {
    status: inversa.status,
    ambiguous: inversa.ambiguous,
    target_net: inversa.target_net,
    net_field: inversa.net_field,
    ral: inversa.ral,
    net_ottenuto: inversa.net_ottenuto,
    scarto: inversa.scarto,
    quadro: quadroPerRAL(rulebook, inversa.ral, inputTemplate, params),
    alternative: inversa.alternative_matches.map((m) => ({
      ral: m.ral,
      net_ottenuto: m.net_ottenuto,
      quadro: quadroPerRAL(rulebook, m.ral, inputTemplate, params),
    })),
    inversa,
  };
}

// Un'ipotesi è o una RAL diretta o un netto obiettivo. Questa funzione le
// tratta allo stesso modo: ne ricava un quadro comparabile, con la RAL
// diretta se c'è già, o passando da `daNettoARAL` se serve trovarla.
function risolviIpotesi(rulebook, ipotesi, inputTemplate, options) {
  if (ipotesi.RAL != null) {
    return {
      origine: 'RAL_diretta',
      RAL: ipotesi.RAL,
      target_net: null,
      quadro: quadroPerRAL(rulebook, ipotesi.RAL, inputTemplate, options.employerParams),
      dettaglio_inversione: null,
    };
  }
  if (ipotesi.targetNet != null) {
    const opzioniInversione = ipotesi.netField ? Object.assign({}, options, { netField: ipotesi.netField }) : options;
    const risultato = daNettoARAL(rulebook, ipotesi.targetNet, inputTemplate, opzioniInversione);
    return {
      origine: 'netto_obiettivo',
      RAL: risultato.status === 'irraggiungibile' ? null : risultato.ral,
      target_net: ipotesi.targetNet,
      quadro: risultato.status === 'irraggiungibile' ? null : risultato.quadro,
      dettaglio_inversione: risultato,
    };
  }
  throw new Error('Ogni ipotesi deve avere RAL oppure targetNet.');
}

/*
 * Confronta due ipotesi sullo stesso schermo di dati: due RAL, o una RAL
 * e un netto obiettivo, in qualunque combinazione. `ipotesiA` e
 * `ipotesiB` sono oggetti `{ RAL }` oppure `{ targetNet, netField? }`.
 * `options` è la stessa di `daNettoARAL`, condivisa fra le due ipotesi
 * incluso `options.netMap` se una delle due passa da un'inversione.
 *
 * Il campo `leve_fiscalita_agevolata` porta il registro di `leve.js`: le
 * leve dichiarate in `rulebook.benefit_levers` con le loro soglie, i punti
 * della catena che toccherebbero e il motivo per cui nessuna entra nel
 * conto. Il campo `disponibile` resta il nome con cui questo posto era
 * dichiarato dalla Fase 3, e diventa vero da solo il giorno in cui un
 * istituto aggancia una leva alla catena.
 */
function confrontaIpotesi(rulebook, ipotesiA, ipotesiB, inputTemplate, options = {}) {
  const A = risolviIpotesi(rulebook, ipotesiA, inputTemplate, options);
  const B = risolviIpotesi(rulebook, ipotesiB, inputTemplate, options);

  const differenza =
    A.quadro && B.quadro
      ? {
          RAL: B.RAL - A.RAL,
          net_annual: B.quadro.net_annual - A.quadro.net_annual,
          total_cost_excluding_tfr:
            A.quadro.total_cost_excluding_tfr != null && B.quadro.total_cost_excluding_tfr != null
              ? B.quadro.total_cost_excluding_tfr - A.quadro.total_cost_excluding_tfr
              : null,
          total_wedge:
            A.quadro.total_wedge != null && B.quadro.total_wedge != null ? B.quadro.total_wedge - A.quadro.total_wedge : null,
        }
      : null;

  return {
    A,
    B,
    differenza,
    leve_fiscalita_agevolata: leveFiscalitaAgevolata(rulebook),
  };
}

module.exports = {
  vistaDipendente,
  vistaAzienda,
  costruisciMappaTrattativa,
  quadroPerRAL,
  daNettoARAL,
  confrontaIpotesi,
};
