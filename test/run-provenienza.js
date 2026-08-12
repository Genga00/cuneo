#!/usr/bin/env node
'use strict';

/*
 * Banco di prova della provenienza: il significato dei numeri, non i numeri.
 *
 * Uso: node test/run-provenienza.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Perché esiste. In Fase 7 tre mutazioni deliberate hanno attraversato
 * tutti e dieci i banchi senza che nessuno se ne accorgesse, e nessuna
 * toccava un numero:
 *
 * 1. uno stato di verifica promosso da «non confermato» a «fonte primaria
 *    letta» sull'unico nodo che nessuno aveva confermato;
 * 2. la norma citata sostituita con un'altra, accanto al valore giusto;
 * 3. due etichette della catena scambiate fra loro, così che la pagina
 *    avrebbe mostrato le addizionali sotto il nome «IRPEF lorda».
 *
 * Tutti e tre i casi producono un numero corretto con una spiegazione
 * falsa, e la spiegazione è ciò che questo progetto promette. I 39 casi
 * golden difendono l'aritmetica; da qui in poi qualcosa difende il resto.
 *
 * Le proprietà si provano sui dati e sull'output, mai setacciando il
 * sorgente: un setaccio non distingue un'etichetta giusta da una scambiata.
 */

const fs = require('fs');
const path = require('path');
const { ETICHETTA_PUNTO } = require('../src/etichette.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
}

/* ------------------------------------------------------------------ *
 * Controllo 1: le sei etichette della catena                         *
 * ------------------------------------------------------------------ */

// Ogni punto della catena ha una parola che gli appartiene e che non
// appartiene a nessuno degli altri cinque. L'ancoraggio è sulla parola e
// non sulla frase intera, così una riscrittura dell'etichetta resta
// possibile e uno scambio fra due punti no.
const PAROLA_DEL_PUNTO = {
  employee_contributions: /contribut/i,
  taxable_income: /imponibil/i,
  gross_tax: /irpef/i,
  tax_credits: /detrazion/i,
  local_surtaxes: /addizional/i,
  net_additions: /aggiunt/i,
};

function checkEtichetteDellaCatena(problems) {
  const chiaviEtichette = Object.keys(ETICHETTA_PUNTO);

  // La catena la dichiara il rulebook: le etichette devono coprirla tutta
  // e non inventare punti che la catena non ha.
  for (const year of YEARS) {
    const chain = loadRulebook(year).chain;
    for (const punto of chain) {
      if (!Object.prototype.hasOwnProperty.call(ETICHETTA_PUNTO, punto)) {
        problems.push({ kind: 'punto_della_catena_senza_etichetta', year, punto });
      }
    }
    for (const chiave of chiaviEtichette) {
      if (!chain.includes(chiave)) {
        problems.push({ kind: 'etichetta_di_un_punto_inesistente', year, chiave });
      }
    }
  }

  // Nessuna etichetta vuota e nessuna ripetuta: due punti con lo stesso
  // nome sullo schermo sono indistinguibili per chi legge.
  const viste = new Map();
  for (const [chiave, etichetta] of Object.entries(ETICHETTA_PUNTO)) {
    if (typeof etichetta !== 'string' || etichetta.trim() === '') {
      problems.push({ kind: 'etichetta_vuota', chiave });
      continue;
    }
    if (viste.has(etichetta)) {
      problems.push({ kind: 'etichetta_ripetuta', etichetta, chiavi: [viste.get(etichetta), chiave] });
    }
    viste.set(etichetta, chiave);
  }

  // L'ancoraggio semantico: è questo che coglie uno scambio.
  for (const [chiave, parola] of Object.entries(PAROLA_DEL_PUNTO)) {
    const etichetta = ETICHETTA_PUNTO[chiave];
    if (etichetta === undefined) {
      problems.push({ kind: 'etichetta_mancante', chiave });
      continue;
    }
    if (!parola.test(etichetta)) {
      problems.push({ kind: 'etichetta_non_descrive_il_punto', chiave, etichetta, attesa: String(parola) });
    }
    // E non deve descrivere nessuno degli altri cinque.
    for (const [altra, altraParola] of Object.entries(PAROLA_DEL_PUNTO)) {
      if (altra === chiave) continue;
      if (altraParola.test(etichetta)) {
        problems.push({ kind: 'etichetta_descrive_un_altro_punto', chiave, etichetta, confusa_con: altra });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 2: nessuno stato smentito dalla propria nota             *
 * ------------------------------------------------------------------ */

// Trenta nodi dichiaravano «fonte primaria letta» portandosi appresso una
// nota che ammetteva di non aver aperto l'atto. Il validatore non se ne
// accorgeva, perché guarda lo stato e la nota separatamente.
const AMMISSIONE_DI_NON_LETTURA = /non è stat[oa] (?:lett[oa]|apert[ao]|consultat[oa])|la pagina non è stata|non è stato letto|manca la verifica|testo integrale non consultato/i;

function percorriFonti(nodo, percorso, visita) {
  if (nodo === null || typeof nodo !== 'object') return;
  if (nodo.source && typeof nodo.source === 'object' && nodo.source.verification) {
    visita(nodo.source, percorso);
  }
  for (const chiave of Object.keys(nodo)) {
    percorriFonti(nodo[chiave], percorso ? `${percorso}.${chiave}` : chiave, visita);
  }
}

function checkStatoCoerenteConLaNota(problems) {
  for (const year of YEARS) {
    percorriFonti(loadRulebook(year), '', (fonte, percorso) => {
      if (fonte.verification !== 'fonte primaria letta') return;
      if (AMMISSIONE_DI_NON_LETTURA.test(String(fonte.note || ''))) {
        problems.push({ kind: 'stato_smentito_dalla_nota', year, percorso, nota: String(fonte.note).slice(0, 90) });
      }
      // Un indirizzo costruito e mai aperto non può sostenere una lettura
      // diretta: è la stessa contraddizione, scritta nei metadati.
      if (fonte.url_origin === 'constructed_urn') {
        problems.push({ kind: 'lettura_diretta_su_indirizzo_costruito', year, percorso });
      }
    });
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 3: la norma accanto al numero è quella giusta            *
 * ------------------------------------------------------------------ */

// Il valore giusto con la norma sbagliata passa qualunque controllo
// aritmetico. Qui i nodi che il caso base attraversa portano la firma
// dell'atto che li fissa, scritta a mano da chi ha letto la fonte. Non è
// una copia del rulebook: è l'atto, non il valore.
//
// Un istituto può essere fissato da un atto e modificato da un altro:
// per questo la firma è un elenco, e basta che uno degli atti ammessi
// compaia. Aggiungere un atto a questo elenco è una decisione che si
// prende leggendo la norma, non per far passare il banco.
const ATTO_ATTESO = [
  ['income_tax.brackets', [/art\.?\s*11[^0-9]/i, /TUIR/i], 'art. 11 TUIR, scaglioni IRPEF'],
  ['institutes.employment_income_tax_credit', [/art\.?\s*13/i], 'art. 13 TUIR, detrazione da lavoro dipendente'],
  [
    'institutes.supplementary_treatment',
    [/D\.?\s*L\.?\s*5 febbraio 2020 n\.?\s*3/i, /D\.?\s*Lgs\.?\s*30 dicembre 2023 n\.?\s*216/i],
    'D.L. 3/2020 (trattamento integrativo) o il D.Lgs. 216/2023 che lo ha modificato per il 2024',
  ],
  ['institutes.low_income_additional_tax_credit', [/L\.?\s*30 dicembre 2024 n\.?\s*207/i], 'L. 207/2024, ulteriore detrazione'],
  ['institutes.low_income_exempt_allowance', [/L\.?\s*30 dicembre 2024 n\.?\s*207/i], 'L. 207/2024, somma non imponibile'],
  ['employee_contributions.annual_contribution_ceiling', [/L\.?\s*8 agosto 1995 n\.?\s*335/i], 'L. 335/1995, massimale'],
  ['employer_contributions.ceiling_applies_to_components', [/L\.?\s*8 agosto 1995 n\.?\s*335/i], 'L. 335/1995, perimetro del massimale'],
  ['local_surtaxes.regional.regions.lombardia', [/L\.?\s*R\.?\s*Lombardia/i], 'legge regionale lombarda, addizionale regionale'],
  ['tfr.annual_accrual_divisor', [/art\.?\s*2120/i], 'art. 2120 c.c., quota annua TFR'],
];

function checkNormaAccantoAlNumero(problems) {
  for (const year of YEARS) {
    const rulebook = loadRulebook(year);
    for (const [prefisso, firme, descrizione] of ATTO_ATTESO) {
      let trovati = 0;
      percorriFonti(rulebook, '', (fonte, percorso) => {
        if (percorso !== prefisso && !percorso.startsWith(prefisso + '.')) return;
        trovati += 1;
        const riferimento = String(fonte.reference || '');
        if (!firme.some((firma) => firma.test(riferimento))) {
          problems.push({ kind: 'norma_diversa_da_quella_attesa', year, percorso, atteso: descrizione, got: riferimento.slice(0, 80) });
        }
      });
      if (trovati === 0) {
        problems.push({ kind: 'nodo_atteso_assente_dal_rulebook', year, prefisso, atteso: descrizione });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Controllo 4: il censimento degli stati non si muove da solo        *
 * ------------------------------------------------------------------ */

// Il controllo 2 coglie solo le promozioni che una nota smentisce. Su un
// nodo senza nota, promuovere «non confermato» a «fonte primaria letta»
// non lascia traccia da nessuna parte, e fa sparire un avviso del
// validatore invece di risolverlo. Qui il censimento è congelato: una
// promozione legittima si vede in questo file, e chi la fa scrive di aver
// letto l'atto. La sola manutenzione richiesta è aggiornare i numeri
// quando una lettura è avvenuta davvero.
const CENSIMENTO_ATTESO = {
  2024: { 'fonte primaria letta': 30, 'fonte primaria citata da secondarie concordanti': 72, 'non confermato': 30 },
  2025: { 'fonte primaria letta': 31, 'fonte primaria citata da secondarie concordanti': 83, 'non confermato': 23 },
  2026: { 'fonte primaria letta': 39, 'fonte primaria citata da secondarie concordanti': 73, 'non confermato': 26, 'inferenza di continuità': 1 },
};

// I nodi che il progetto dichiara buchi aperti e che non vanno promossi
// per far sparire un avviso. La sesta banda della detrazione è l'unica
// voce di origine normativa non confermata che il motore attraversi.
const RESTANO_NON_CONFERMATI = [
  ['institutes.employment_income_tax_credit.bands.5', 'sesta banda della detrazione art. 13, sopra i 50.000 euro di reddito'],
  ['employer_contributions.total_employer_rate', 'aliquota datoriale aggregata, default dichiarato e configurabile'],
  ['employer_contributions.ceiling_applies_to_components', 'perimetro del massimale, regola introdotta in Fase 7 senza lettura diretta'],
  ['local_surtaxes.due_only_if_net_income_tax_due', 'debenza delle addizionali, regola introdotta in Fase 7 senza lettura diretta'],
];

function checkCensimentoDegliStati(problems) {
  for (const year of YEARS) {
    const conteggio = {};
    percorriFonti(loadRulebook(year), '', (fonte) => {
      conteggio[fonte.verification] = (conteggio[fonte.verification] || 0) + 1;
    });
    const atteso = CENSIMENTO_ATTESO[year];
    for (const stato of new Set([...Object.keys(atteso), ...Object.keys(conteggio)])) {
      const a = atteso[stato] || 0;
      const g = conteggio[stato] || 0;
      if (a !== g) {
        problems.push({ kind: 'censimento_degli_stati_cambiato', year, stato, atteso: a, got: g });
      }
    }

    for (const [percorso, descrizione] of RESTANO_NON_CONFERMATI) {
      let trovato = false;
      percorriFonti(loadRulebook(year), '', (fonte, p) => {
        if (p !== percorso) return;
        trovato = true;
        if (fonte.verification !== 'non confermato') {
          problems.push({ kind: 'buco_dichiarato_promosso', year, percorso, descrizione, got: fonte.verification });
        }
      });
      if (!trovato) {
        problems.push({ kind: 'buco_dichiarato_sparito_dal_rulebook', year, percorso, descrizione });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problems = [];
  checkEtichetteDellaCatena(problems);
  checkStatoCoerenteConLaNota(problems);
  checkNormaAccantoAlNumero(problems);
  checkCensimentoDegliStati(problems);

  console.log(`\nControlli sulla provenienza: ${problems.length === 0 ? 'tutti superati' : `${problems.length} problemi`}\n`);
  for (const p of problems.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problems.length > 30) console.log(`  ... e altri ${problems.length - 30}`);

  console.log(`\nEsito: ${problems.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main();
