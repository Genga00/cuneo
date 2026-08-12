#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/leve.js, le leve a fiscalità agevolata.
 *
 * Uso: node test/run-leve.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Un modulo che dichiara di non calcolare va provato al contrario di tutti
 * gli altri. Non si verifica che i numeri siano giusti: si verifica che non
 * ce ne siano di nuovi. Il controllo che regge questo file è il blocco 3,
 * che percorre l'intero output e pretende che ogni numero compaia identico
 * dentro il nodo del rulebook da cui la voce dice di venire. Se un giorno
 * qualcuno moltiplicasse una soglia per qualcosa, anche solo per mostrare
 * un ordine di grandezza, quel blocco lo direbbe.
 *
 * Sette blocchi.
 * 1. Forma: ogni leva del rulebook compare, nessuna in più, campi presenti.
 * 2. Il registro non calcola finché nessun istituto aggancia una leva alla
 *    catena. Provato anche al rovescio, su un rulebook in copia dove un
 *    istituto la aggancia: lì il modulo deve accorgersene e dirlo.
 * 3. Nessun numero nuovo. Ogni valore numerico dell'output sta nel rulebook.
 * 4. Gli ostacoli sono derivati dai dati: il banco li ricalcola per conto
 *    proprio e confronta, in entrambe le direzioni.
 * 5. I punti della catena toccati vengono dalle condizioni sulla base, e
 *    sono punti veri della catena.
 * 6. Le fonti: ogni soglia e ogni aliquota porta la sua, con uno dei quattro
 *    stati di verifica ammessi.
 * 7. V1 e V5 sul sorgente.
 */

const fs = require('fs');
const path = require('path');
const { leveFiscalitaAgevolata } = require('../src/leve.js');
const { ETICHETTA_PUNTO } = require('../src/etichette.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

const STATI_VERIFICA = [
  'fonte primaria letta',
  'fonte primaria citata da secondarie concordanti',
  'non confermato',
  'inferenza di continuità',
];

const RULEBOOK = {};
for (const anno of YEARS) RULEBOOK[anno] = JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${anno}.json`), 'utf8'));

/* ------------------------------------------------------------------ *
 * Blocco 1: forma                                                     *
 * ------------------------------------------------------------------ */

const CAMPI = [
  'chiave',
  'etichetta',
  'attiva',
  'modo',
  'modo_etichetta',
  'periodo',
  'periodo_etichetta',
  'regime',
  'punti',
  'soglie',
  'aliquote',
  'condizioni',
  'ostacoli',
  'nota',
  'source',
];

function checkForma(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];

  if (registro.tax_year !== anno) problemi.push({ kind: 'anno_sbagliato', anno, trovato: registro.tax_year });
  if (typeof registro.nota !== 'string' || registro.nota.length === 0) problemi.push({ kind: 'nota_di_metodo_assente', anno });

  const attese = Object.keys(rulebook.benefit_levers);
  const trovate = registro.leve.map((leva) => leva.chiave);
  for (const chiave of attese) if (trovate.indexOf(chiave) === -1) problemi.push({ kind: 'leva_mancante', anno, chiave });
  for (const chiave of trovate) if (attese.indexOf(chiave) === -1) problemi.push({ kind: 'leva_inventata', anno, chiave });

  for (const leva of registro.leve) {
    for (const campo of CAMPI) if (!(campo in leva)) problemi.push({ kind: 'campo_mancante', anno, leva: leva.chiave, campo });
    const nodo = rulebook.benefit_levers[leva.chiave];
    if (!nodo) continue;
    if (leva.etichetta !== nodo.label) problemi.push({ kind: 'etichetta_riscritta', anno, leva: leva.chiave });
    if (leva.nota !== (nodo.note || null)) problemi.push({ kind: 'nota_riscritta', anno, leva: leva.chiave });
    // Le soglie e le aliquote sono quelle del nodo, tutte e nello stesso numero.
    for (const [gruppo, campo] of [['soglie', 'thresholds'], ['aliquote', 'rates']]) {
      const attesi = Object.keys(nodo[campo] || {});
      const presenti = leva[gruppo].map((voce) => voce.nome);
      if (JSON.stringify(attesi.slice().sort()) !== JSON.stringify(presenti.slice().sort())) {
        problemi.push({ kind: 'voci_numeriche_scostate', anno, leva: leva.chiave, gruppo, attesi, presenti });
      }
    }
  }

  if (registro.conteggi.totale !== registro.leve.length) {
    problemi.push({ kind: 'totale_scostato', anno, dichiarato: registro.conteggi.totale, reale: registro.leve.length });
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 2: l'aggancio alla catena, nei due versi                     *
 * ------------------------------------------------------------------ */

/*
 * Che il modulo non calcoli non è una costante scritta dentro: è la
 * conseguenza di un fatto del rulebook, cioè che nessun istituto nomina una
 * leva fra le proprie grandezze. Un controllo che verificasse solo
 * `disponibile === false` passerebbe anche su un modulo che quel campo lo
 * scrive a mano. Qui si prova anche il verso opposto, su una copia del
 * rulebook in cui un istituto aggancia davvero una leva.
 */
function checkAggancio(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];

  if (registro.disponibile !== false) {
    problemi.push({ kind: 'dichiarato_calcolabile_senza_aggancio', anno });
  }
  if (registro.aggancio.istituti_che_nominano_una_leva.length !== 0) {
    problemi.push({ kind: 'aggancio_inatteso', anno, trovati: registro.aggancio.istituti_che_nominano_una_leva });
  }
  if (JSON.stringify(registro.aggancio.catena) !== JSON.stringify(rulebook.chain)) {
    problemi.push({ kind: 'catena_scostata', anno });
  }

  const copia = JSON.parse(JSON.stringify(rulebook));
  const primaLeva = Object.keys(copia.benefit_levers)[0];
  const primoIstituto = Object.keys(copia.institutes)[0];
  copia.institutes[primoIstituto].input_variable = primaLeva;

  const conAggancio = leveFiscalitaAgevolata(copia);
  if (conAggancio.disponibile !== true) {
    problemi.push({ kind: 'aggancio_non_rilevato', anno, leva: primaLeva, istituto: primoIstituto });
  }
  if (conAggancio.aggancio.istituti_che_nominano_una_leva.length !== 1) {
    problemi.push({ kind: 'aggancio_contato_male', anno, trovati: conAggancio.aggancio.istituti_che_nominano_una_leva.length });
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 3: nessun numero nuovo                                       *
 * ------------------------------------------------------------------ */

function numeriDi(valore, raccolti) {
  if (typeof valore === 'number') {
    raccolti.push(valore);
    return raccolti;
  }
  if (valore == null || typeof valore !== 'object') return raccolti;
  for (const interno of Object.values(valore)) numeriDi(interno, raccolti);
  return raccolti;
}

function checkNessunNumeroNuovo(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];
  for (const leva of registro.leve) {
    const nelRulebook = new Set(numeriDi(rulebook.benefit_levers[leva.chiave], []));
    for (const numero of numeriDi(leva, [])) {
      if (!nelRulebook.has(numero)) {
        problemi.push({ kind: 'numero_non_presente_nel_rulebook', anno, leva: leva.chiave, numero });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 4: gli ostacoli sono derivati                                *
 * ------------------------------------------------------------------ */

/*
 * Il banco ricalcola gli ostacoli leggendo il rulebook con le stesse regole
 * dichiarate dal modulo, e confronta i due elenchi in entrambe le direzioni.
 * Un ostacolo che il modulo aggiunge senza che i dati lo giustifichino è un
 * giudizio scritto nel codice, e vale quanto una stima.
 */
function ostacoliAttesi(nodo) {
  const attesi = [];
  const soglie = Object.entries(nodo.thresholds || {});
  const aliquote = Object.entries(nodo.rates || {});
  const condizioni = Object.entries(nodo.conditions || {});

  if (!nodo.active || nodo.active.value !== true) attesi.push('non_dichiarata_attiva');
  if (soglie.concat(aliquote).some(([, v]) => v.value == null)) attesi.push('parametro_senza_valore');
  if (soglie.filter(([, v]) => v.value != null).length > 1) attesi.push('piu_valori_dichiarati');
  if (aliquote.filter(([, v]) => v.value != null).length > 1) attesi.push('piu_valori_dichiarati');
  if (condizioni.some(([nome, v]) => nome.indexOf('affects_') !== 0 && v.value === true)) attesi.push('requisito_da_verificare');

  return attesi.sort();
}

function checkOstacoli(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];
  for (const leva of registro.leve) {
    const attesi = ostacoliAttesi(rulebook.benefit_levers[leva.chiave]);
    const trovati = leva.ostacoli.map((o) => o.tipo).sort();
    if (JSON.stringify(attesi) !== JSON.stringify(trovati)) {
      problemi.push({ kind: 'ostacoli_scostati_dai_dati', anno, leva: leva.chiave, attesi, trovati });
    }
    for (const ostacolo of leva.ostacoli) {
      if (typeof ostacolo.spiegazione !== 'string' || ostacolo.spiegazione.length === 0) {
        problemi.push({ kind: 'ostacolo_senza_spiegazione', anno, leva: leva.chiave, tipo: ostacolo.tipo });
      }
      const nomi = leva.soglie.concat(leva.aliquote, leva.condizioni).map((v) => v.nome);
      for (const voce of ostacolo.voci) {
        if (nomi.indexOf(voce) === -1) {
          problemi.push({ kind: 'ostacolo_su_una_voce_che_non_esiste', anno, leva: leva.chiave, voce });
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 5: i punti della catena                                      *
 * ------------------------------------------------------------------ */

function checkPunti(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];
  for (const leva of registro.leve) {
    const nodo = rulebook.benefit_levers[leva.chiave];
    const attesi = [];
    if (nodo.conditions && nodo.conditions.affects_contribution_base && nodo.conditions.affects_contribution_base.value === true) {
      attesi.push('employee_contributions');
    }
    if (nodo.conditions && nodo.conditions.affects_tax_base && nodo.conditions.affects_tax_base.value === true) {
      attesi.push('taxable_income');
    }
    const trovati = leva.punti.map((p) => p.punto);
    if (JSON.stringify(attesi.slice().sort()) !== JSON.stringify(trovati.slice().sort())) {
      problemi.push({ kind: 'punti_scostati_dalle_condizioni', anno, leva: leva.chiave, attesi, trovati });
    }
    for (const punto of leva.punti) {
      if (rulebook.chain.indexOf(punto.punto) === -1) {
        problemi.push({ kind: 'punto_fuori_dalla_catena', anno, leva: leva.chiave, punto: punto.punto });
      }
      if (punto.etichetta !== ETICHETTA_PUNTO[punto.punto]) {
        problemi.push({ kind: 'etichetta_del_punto_scostata', anno, leva: leva.chiave, punto: punto.punto });
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 6: le fonti arrivano fino in fondo (V7)                      *
 * ------------------------------------------------------------------ */

function checkFonti(anno, registro, problemi) {
  const rulebook = RULEBOOK[anno];
  for (const leva of registro.leve) {
    const nodo = rulebook.benefit_levers[leva.chiave];
    for (const [gruppo, campo] of [['soglie', 'thresholds'], ['aliquote', 'rates']]) {
      for (const voce of leva[gruppo]) {
        const atteso = nodo[campo][voce.nome];
        if (voce.valore !== atteso.value) {
          problemi.push({ kind: 'valore_scostato_dal_rulebook', anno, leva: leva.chiave, voce: voce.nome });
        }
        if (!voce.source) {
          problemi.push({ kind: 'voce_senza_fonte', anno, leva: leva.chiave, voce: voce.nome });
          continue;
        }
        if (voce.source.reference !== atteso.source.reference) {
          problemi.push({ kind: 'riferimento_riscritto', anno, leva: leva.chiave, voce: voce.nome });
        }
        if (!STATI_VERIFICA.includes(voce.source.verification)) {
          problemi.push({ kind: 'stato_di_verifica_inventato', anno, leva: leva.chiave, voce: voce.nome, stato: voce.source.verification });
        }
      }
    }
  }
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
  const codice = soloCodice(fs.readFileSync(path.join(ROOT, 'src', 'leve.js'), 'utf8'));

  const anni = codice.match(/\b(19|20)\d{2}\b/g);
  if (anni) problemi.push({ kind: 'anno_nel_codice', trovati: Array.from(new Set(anni)) });

  const istituti = new Set();
  for (const anno of YEARS) for (const chiave of Object.keys(RULEBOOK[anno].institutes)) istituti.add(chiave);
  for (const chiave of istituti) {
    if (codice.indexOf(chiave) !== -1) problemi.push({ kind: 'nome_di_istituto_nel_codice', istituto: chiave });
  }

  // Le chiavi delle singole leve non vanno scritte nel codice più dei nomi
  // degli istituti: il modulo deve valere per qualunque leva il rulebook
  // dichiari, anche una che oggi non c'è.
  const leve = new Set();
  for (const anno of YEARS) for (const chiave of Object.keys(RULEBOOK[anno].benefit_levers)) leve.add(chiave);
  for (const chiave of leve) {
    if (codice.indexOf(chiave) !== -1) problemi.push({ kind: 'nome_di_leva_nel_codice', leva: chiave });
  }

  if (/document\.|window\.|console\.|process\./.test(codice)) {
    problemi.push({ kind: 'contatto_col_mondo_esterno' });
  }

  // Nessuna costante numerica dentro il corpo delle funzioni. Che il modulo
  // non calcoli lo prova il blocco 3 sull'output, non un setaccio di operatori
  // aritmetici sul sorgente: un setaccio del genere inciampa sulla somma di un
  // conteggio e dichiara colpevole il codice giusto. Si prova la proprietà,
  // non la sintassi.
  const corpo = codice.slice(codice.indexOf('function informazioneFonte'));
  const numeri = (corpo.match(/(?<![\w.$])\d+(\.\d+)?/g) || []).filter((n) => n !== '0' && n !== '1');
  if (numeri.length > 0) problemi.push({ kind: 'costante_numerica_nel_corpo', trovate: Array.from(new Set(numeri)) });

  if (/toFixed|toLocaleString|€/.test(codice)) {
    problemi.push({ kind: 'formattazione_dentro_il_modulo' });
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problemi = [];

  console.log('Banco di prova di src/leve.js, le leve a fiscalità agevolata\n');

  for (const anno of YEARS) {
    const registro = leveFiscalitaAgevolata(RULEBOOK[anno]);

    checkForma(anno, registro, problemi);
    checkAggancio(anno, registro, problemi);
    checkNessunNumeroNuovo(anno, registro, problemi);
    checkOstacoli(anno, registro, problemi);
    checkPunti(anno, registro, problemi);
    checkFonti(anno, registro, problemi);

    const c = registro.conteggi;
    const parametri = registro.leve.reduce((somma, leva) => somma + leva.soglie.length + leva.aliquote.length, 0);
    console.log(
      `Anno ${anno}: ${c.totale} leve dichiarate, ${c.attive} attive, ${c.con_ostacoli} con almeno un ostacolo nei dati. ` +
        `${parametri} fra soglie e aliquote, di cui ${c.parametri_senza_valore} senza valore. Calcolabile: ${registro.disponibile}.`
    );
  }

  const ultimo = leveFiscalitaAgevolata(RULEBOOK[YEARS[YEARS.length - 1]]);
  const perTipo = {};
  for (const leva of ultimo.leve) for (const o of leva.ostacoli) perTipo[o.tipo] = (perTipo[o.tipo] || 0) + 1;
  console.log(`\nOstacoli nell'anno più recente: ${Object.entries(perTipo).map(([t, n]) => `${n} ${t}`).join(', ')}.`);
  const senzaOstacoli = ultimo.leve.filter((leva) => leva.ostacoli.length === 0).map((leva) => leva.chiave);
  console.log(`Leve senza ostacoli nei dati, ferme per l'assunzione del caso: ${senzaOstacoli.join(', ') || 'nessuna'}.`);

  checkVincoli(problemi);

  console.log(`\nControlli su src/leve.js: ${problemi.length === 0 ? 'tutti superati' : `${problemi.length} problemi`}\n`);
  for (const p of problemi.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problemi.length > 30) console.log(`  ... e altri ${problemi.length - 30}`);

  console.log(`\nEsito: ${problemi.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problemi.length === 0 ? 0 : 1);
}

main();
