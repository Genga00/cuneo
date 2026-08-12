#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/tempo.js, la macchina del tempo.
 *
 * Uso: node test/run-tempo.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Non riverifica l'aritmetica del motore: quel lavoro lo fa run.js con i 39
 * casi golden. Qui si controlla che la differenza fra due anni sia vera e
 * che l'attribuzione regga.
 *
 * Sette blocchi.
 * 1. La somma degli effetti attribuiti torna alla differenza totale, e
 *    l'ultimo stato intermedio della sostituzione progressiva è il rulebook
 *    di arrivo per intero.
 * 2. I due estremi del confronto sono gli stessi numeri che il motore
 *    restituisce chiamato da solo: la macchina del tempo non produce un
 *    proprio netto.
 * 3. Il controllo che conta di più. Nove gruppi di casi golden hanno lo
 *    stesso input in anni diversi. La differenza fra due anni calcolata
 *    dalla macchina del tempo deve coincidere con la differenza fra due
 *    valori attesi scritti in Fase 2, prima che il motore esistesse. Se
 *    coincide, la differenza non è un'eco del codice.
 * 4. L'attribuzione punta all'istituto giusto sui due passaggi d'anno di
 *    cui il WORKLOG conosce già la causa.
 * 5. Ogni voce che sposta un numero porta la sua fonte e uno stato di
 *    verifica fra quelli che il rulebook dichiara (V7).
 * 6. Invertire i due anni ribalta il segno di ogni differenza, senza
 *    cambiarne il valore assoluto.
 * 7. V1 sul sorgente: nessun numero di origine normativa e nessun nome di
 *    istituto dentro src/tempo.js.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { confrontaAnni, unitaDiCambiamento } = require('../src/tempo.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

// Tolleranza di virgola mobile. Gli effetti sono differenze fra importi già
// arrotondati al centesimo dal motore: la somma telescopica deve tornare
// esatta, e questa soglia serve solo a non inseguire il residuo binario.
const EPS = 1e-9;

function loadRulebook(year) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${year}.json`), 'utf8'));
}

const RULEBOOK = {};
for (const year of YEARS) RULEBOOK[year] = loadRulebook(year);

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

function makeInput(RAL) {
  return Object.assign({}, TEMPLATE, { annual_gross_pay_RAL: RAL });
}

// Campione di RAL: i punti bassi, i gradini noti dal WORKLOG, i confini
// degli istituti sul cuneo, i punti alti oltre il massimale contributivo.
const RAL_SAMPLES = [0, 1, 8600, 8942, 9001, 15000, 15002, 20000, 23100, 25000, 28000, 30000, 35000, 40000, 45000, 60000, 80000, 120000, 211900, 300000];

const COPPIE = [];
for (const a of YEARS) for (const b of YEARS) if (a !== b) COPPIE.push([a, b]);

const GRANDEZZE = ['net_annual', 'net_monthly_average', 'total_cost_excluding_tfr', 'total_wedge'];

/* ------------------------------------------------------------------ *
 * Blocco 1: la somma torna, e la sostituzione arriva fino in fondo   *
 * ------------------------------------------------------------------ */

function checkSommaEChiusura(problems) {
  for (const [a, b] of COPPIE) {
    for (const RAL of RAL_SAMPLES) {
      const r = confrontaAnni(RULEBOOK[a], RULEBOOK[b], makeInput(RAL));

      for (const g of GRANDEZZE) {
        if (r.residuo[g] == null) continue;
        if (Math.abs(r.residuo[g]) > EPS) {
          problems.push({ kind: 'residuo_non_nullo', da: a, a: b, RAL, grandezza: g, residuo: r.residuo[g], differenza: r.differenza[g] });
        }
      }

      if (!r.chiusura.coincide) {
        problems.push({
          kind: 'chiusura_mancata',
          da: a,
          a: b,
          RAL,
          ultima_sostituzione: r.chiusura.netto_ultima_sostituzione,
          anno_b: r.chiusura.netto_anno_b,
        });
      }

      // Nessuna voce può restare senza effetto dichiarato: un campo nullo
      // dove il confronto è possibile sarebbe un buco silenzioso.
      for (const v of r.voci) {
        if (v.effetto.net_annual == null) problems.push({ kind: 'effetto_assente', da: a, a: b, RAL, voce: v.id });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 2: gli estremi coincidono col motore chiamato da solo        *
 * ------------------------------------------------------------------ */

function checkEstremi(problems) {
  for (const [a, b] of COPPIE) {
    for (const RAL of RAL_SAMPLES) {
      const input = makeInput(RAL);
      const r = confrontaAnni(RULEBOOK[a], RULEBOOK[b], input);
      const diretto = { a: calcola(RULEBOOK[a], input), b: calcola(RULEBOOK[b], input) };

      if (r.a.net_annual !== diretto.a.net_annual || r.b.net_annual !== diretto.b.net_annual) {
        problems.push({
          kind: 'estremi_diversi_dal_motore',
          da: a,
          a: b,
          RAL,
          tempo: [r.a.net_annual, r.b.net_annual],
          motore: [diretto.a.net_annual, diretto.b.net_annual],
        });
      }

      for (const punto of r.catena) {
        const totaleDiretto = diretto.b.chain.find((h) => h.hook === punto.hook).total;
        if (punto.totale_b !== totaleDiretto) {
          problems.push({ kind: 'punto_catena_diverso_dal_motore', da: a, a: b, RAL, hook: punto.hook, tempo: punto.totale_b, motore: totaleDiretto });
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 3: la differenza contro i valori attesi della Fase 2         *
 * ------------------------------------------------------------------ */

// I sei punti della catena come li scrive golden.json, che li elenca per
// nome di grandezza e non per nome di punto.
function totaliAttesi(atteso) {
  return {
    employee_contributions: atteso.employee_contributions.value,
    taxable_income: atteso.taxable_income,
    gross_tax: atteso.gross_tax,
    tax_credits: atteso.tax_credits.total,
    local_surtaxes: atteso.local_surtaxes.total,
    net_additions: atteso.net_additions.total,
  };
}

function chiaveInput(inputs) {
  return JSON.stringify([
    inputs.annual_gross_pay_RAL,
    inputs.region,
    inputs.municipality,
    inputs.days_worked_in_year,
    inputs.post_1996_pension_enrollment,
    inputs.dependents,
    inputs.other_income,
    inputs.monthly_installments_for_net_average,
  ]);
}

function checkControGolden(problems) {
  const gruppi = {};
  for (const caso of GOLDEN.cases) {
    const k = chiaveInput(caso.inputs);
    if (!gruppi[k]) gruppi[k] = [];
    gruppi[k].push(caso);
  }

  let coppieControllate = 0;

  for (const casi of Object.values(gruppi)) {
    if (casi.length < 2) continue;
    for (let i = 0; i < casi.length; i++) {
      for (let j = 0; j < casi.length; j++) {
        if (i === j || casi[i].tax_year === casi[j].tax_year) continue;
        const A = casi[i];
        const B = casi[j];
        const r = confrontaAnni(RULEBOOK[A.tax_year], RULEBOOK[B.tax_year], A.inputs);
        coppieControllate++;

        const tolleranza = Math.max(A.tolerance_eur || 0, B.tolerance_eur || 0, 0.01);

        const attesaNetto = B.expected.net_annual - A.expected.net_annual;
        if (Math.abs(r.differenza.net_annual - attesaNetto) > tolleranza) {
          problems.push({
            kind: 'differenza_diversa_dai_golden',
            da: A.id,
            a: B.id,
            atteso: attesaNetto,
            ottenuto: r.differenza.net_annual,
          });
        }

        const attesiA = totaliAttesi(A.expected);
        const attesiB = totaliAttesi(B.expected);
        for (const punto of r.catena) {
          if (attesiA[punto.hook] == null || attesiB[punto.hook] == null) continue;
          const atteso = attesiB[punto.hook] - attesiA[punto.hook];
          if (Math.abs(punto.delta - atteso) > tolleranza) {
            problems.push({ kind: 'delta_di_punto_diverso_dai_golden', da: A.id, a: B.id, hook: punto.hook, atteso, ottenuto: punto.delta });
          }
        }
      }
    }
  }

  return coppieControllate;
}

/* ------------------------------------------------------------------ *
 * Blocco 4: l'attribuzione punta all'istituto giusto                  *
 * ------------------------------------------------------------------ */

function voceCon(r, id) {
  return r.voci.find((v) => v.id === id) || null;
}

function vocePiuPesante(r) {
  let scelta = null;
  for (const v of r.voci) {
    if (v.effetto.net_annual == null) continue;
    if (scelta == null || Math.abs(v.effetto.net_annual) > Math.abs(scelta.effetto.net_annual)) scelta = v;
  }
  return scelta;
}

function checkAttribuzione(problems) {
  // Il taglio della seconda aliquota IRPEF dal 2026. Il WORKLOG del settimo
  // blocco lo ha già ricalcolato a mano su questa RAL: deve uscire come voce
  // più pesante, e il parametro responsabile deve essere l'aliquota del
  // secondo scaglione.
  const tagli = confrontaAnni(RULEBOOK[2025], RULEBOOK[2026], makeInput(60000));
  const pesante = vocePiuPesante(tagli);
  if (!pesante || pesante.id !== 'income_tax') {
    problems.push({ kind: 'taglio_aliquota_non_attribuito', voce: pesante ? pesante.id : null });
  } else {
    const rate = pesante.parametri.find((p) => /brackets\[\d+\]\.rate$/.test(p.percorso));
    if (!rate || !(rate.valore_a > rate.valore_b)) {
      problems.push({ kind: 'aliquota_scesa_non_trovata', parametri: pesante.parametri.map((p) => p.percorso) });
    }
    if (!rate || !rate.source || !rate.source.reference) {
      problems.push({ kind: 'aliquota_senza_norma' });
    }
  }

  // Il cambio di istituto fra 2024 e 2025: l'esonero contributivo si spegne,
  // la somma non imponibile e l'ulteriore detrazione si accendono. È la tesi
  // del progetto, e qui deve leggersi nelle transizioni.
  const cambio = confrontaAnni(RULEBOOK[2024], RULEBOOK[2025], makeInput(25000));
  const attese = {
    'institutes.employee_contribution_relief': 'spento',
    'institutes.low_income_exempt_allowance': 'acceso',
    'institutes.low_income_additional_tax_credit': 'acceso',
  };
  for (const [id, transizione] of Object.entries(attese)) {
    const v = voceCon(cambio, id);
    if (!v) {
      problems.push({ kind: 'voce_attesa_mancante', confronto: '2024_2025', voce: id });
      continue;
    }
    if (v.transizione !== transizione) {
      problems.push({ kind: 'transizione_inattesa', voce: id, attesa: transizione, ottenuta: v.transizione });
    }
    if (!v.stato_a || !v.stato_b) problems.push({ kind: 'stato_istituto_mancante', voce: id });
  }

  // Un anno confrontato con se stesso non ha nulla da dire: nessuna voce,
  // nessuna differenza. Il controllo esclude che il confronto inventi
  // movimenti dal nulla.
  for (const year of YEARS) {
    const nulla = confrontaAnni(RULEBOOK[year], RULEBOOK[year], makeInput(30000));
    if (nulla.voci.length !== 0 || nulla.differenza.net_annual !== 0) {
      problems.push({ kind: 'confronto_con_se_stesso_non_vuoto', anno: year, voci: nulla.voci.length, differenza: nulla.differenza.net_annual });
    }
  }

  // L'elenco delle unità si costruisce dai rulebook: ogni istituto
  // dichiarato in uno dei due anni deve comparire, altrimenti un
  // cambiamento potrebbe passare senza essere misurato.
  for (const [a, b] of COPPIE) {
    const unita = unitaDiCambiamento(RULEBOOK[a], RULEBOOK[b]);
    const idUnita = unita.map((u) => u.id);
    for (const chiave of Object.keys(RULEBOOK[a].institutes)) {
      if (idUnita.indexOf(`institutes.${chiave}`) === -1) problems.push({ kind: 'istituto_fuori_dalle_unita', da: a, a: b, istituto: chiave });
    }
    for (const chiave of Object.keys(RULEBOOK[b])) {
      if (chiave === 'institutes' || chiave === 'schema_version' || chiave === 'tax_year') continue;
      if (idUnita.indexOf(chiave) === -1) problems.push({ kind: 'sezione_fuori_dalle_unita', da: a, a: b, sezione: chiave });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 5: la provenienza arriva fino all'output (V7)                *
 * ------------------------------------------------------------------ */

function statiDiVerificaDichiarati() {
  const stati = new Set();
  const visita = (nodo) => {
    if (nodo == null || typeof nodo !== 'object') return;
    if (Array.isArray(nodo)) {
      for (const x of nodo) visita(x);
      return;
    }
    if (nodo.verification && typeof nodo.verification === 'string') stati.add(nodo.verification);
    for (const k of Object.keys(nodo)) visita(nodo[k]);
  };
  for (const year of YEARS) visita(RULEBOOK[year]);
  return stati;
}

function checkProvenienza(problems) {
  const stati = statiDiVerificaDichiarati();

  for (const [a, b] of COPPIE) {
    for (const RAL of [20000, 30000, 60000, 120000]) {
      const r = confrontaAnni(RULEBOOK[a], RULEBOOK[b], makeInput(RAL));
      for (const v of r.voci) {
        if (v.effetto.net_annual === 0) continue;
        if (!v.source || !v.source.reference) {
          problems.push({ kind: 'voce_con_effetto_senza_fonte', da: a, a: b, RAL, voce: v.id });
          continue;
        }
        if (!stati.has(v.verification)) {
          problems.push({ kind: 'stato_di_verifica_non_dichiarato', da: a, a: b, RAL, voce: v.id, stato: v.verification });
        }
      }
      // Nessuna spiegazione può contenere un importo: la formattazione
      // appartiene a chi disegna, e V5 vale anche per le parole.
      for (const v of r.voci) {
        if (/[€]|\d+[.,]\d{2}\b/.test(v.spiegazione)) {
          problems.push({ kind: 'spiegazione_con_importo', voce: v.id, spiegazione: v.spiegazione });
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 6: invertire gli anni ribalta il segno                       *
 * ------------------------------------------------------------------ */

function checkSimmetria(problems) {
  for (const [a, b] of COPPIE) {
    for (const RAL of RAL_SAMPLES) {
      const avanti = confrontaAnni(RULEBOOK[a], RULEBOOK[b], makeInput(RAL));
      const indietro = confrontaAnni(RULEBOOK[b], RULEBOOK[a], makeInput(RAL));
      for (const g of GRANDEZZE) {
        if (avanti.differenza[g] == null || indietro.differenza[g] == null) continue;
        if (Math.abs(avanti.differenza[g] + indietro.differenza[g]) > EPS) {
          problems.push({ kind: 'differenza_non_simmetrica', da: a, a: b, RAL, grandezza: g, avanti: avanti.differenza[g], indietro: indietro.differenza[g] });
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 7: V1 sul sorgente del modulo                                *
 * ------------------------------------------------------------------ */

// Toglie commenti di blocco e di riga. Serve a controllare il codice vero:
// nei commenti gli anni si nominano, ed è giusto che si nominino.
function soloCodice(sorgente) {
  return sorgente
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((riga) => !/^\s*\/\//.test(riga))
    .join('\n');
}

function checkVincoloV1(problems) {
  const sorgente = fs.readFileSync(path.join(ROOT, 'src', 'tempo.js'), 'utf8');
  const codice = soloCodice(sorgente);

  const anni = codice.match(/\b(19|20)\d{2}\b/g);
  if (anni) problems.push({ kind: 'anno_nel_codice', trovati: Array.from(new Set(anni)) });

  const istituti = new Set();
  for (const year of YEARS) for (const chiave of Object.keys(RULEBOOK[year].institutes)) istituti.add(chiave);
  for (const chiave of istituti) {
    if (codice.indexOf(chiave) !== -1) problems.push({ kind: 'nome_di_istituto_nel_codice', istituto: chiave });
  }

  // Le uniche costanti ammesse sono strutturali. In questo modulo non ce ne
  // sono altre: gli indici di lista e i confronti con -1 dell'indexOf.
  const numeri = codice.match(/(?<![\w.$])\d+(\.\d+)?/g) || [];
  const fuoriRegola = Array.from(new Set(numeri.filter((n) => n !== '0' && n !== '1')));
  if (fuoriRegola.length > 0) problems.push({ kind: 'costante_numerica_non_strutturale', trovate: fuoriRegola });

  if (/document\.|window\.|console\.|process\./.test(codice)) {
    problems.push({ kind: 'contatto_col_mondo_esterno', nota: 'V5: il modulo non tocca DOM, finestra, terminale' });
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problems = [];

  console.log('Banco di prova di src/tempo.js, la macchina del tempo\n');

  const t0 = Date.now();
  checkSommaEChiusura(problems);
  const msSomma = Date.now() - t0;
  const confronti = COPPIE.length * RAL_SAMPLES.length;
  console.log(`Somma telescopica e chiusura: ${confronti} confronti (${COPPIE.length} coppie di anni × ${RAL_SAMPLES.length} RAL) in ${msSomma} ms, ${(msSomma / confronti).toFixed(1)} ms a confronto`);

  checkEstremi(problems);
  const coppieGolden = checkControGolden(problems);
  console.log(`Differenze confrontate con i valori attesi della Fase 2: ${coppieGolden} coppie di casi golden con lo stesso input in anni diversi`);

  checkAttribuzione(problems);
  checkProvenienza(problems);
  checkSimmetria(problems);
  checkVincoloV1(problems);

  const unita = unitaDiCambiamento(RULEBOOK[2024], RULEBOOK[2026]);
  console.log(`Unità di cambiamento fra il primo e l'ultimo anno: ${unita.length}, di cui ${unita.filter((u) => u.tipo === 'istituto').length} istituti`);

  console.log(`\nControlli su src/tempo.js: ${problems.length === 0 ? 'tutti superati' : `${problems.length} problemi`}\n`);
  for (const p of problems.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problems.length > 30) console.log(`  ... e altri ${problems.length - 30}`);

  console.log(`\nEsito: ${problems.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main();
