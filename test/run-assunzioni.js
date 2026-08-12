#!/usr/bin/env node
'use strict';

/*
 * Banco di prova di src/assunzioni.js, il registro delle assunzioni.
 *
 * Uso: node test/run-assunzioni.js
 * Esce con codice 0 se tutto passa, 1 altrimenti.
 *
 * Cosa si vuole provare. Il registro non calcola niente, quindi non c'è un
 * numero da confrontare con una norma. La sua unica promessa è di essere
 * completo e di non riscrivere: tutto quello che il progetto dichiara
 * altrove arriva a schermo, e ci arriva con le stesse parole. Sono due
 * promesse che si rompono in silenzio, ed è per questo che servono i
 * controlli qui sotto.
 *
 * Sette blocchi.
 * 1. Forma del registro sui tre anni: campi presenti, id unici, gruppi
 *    coerenti con i conteggi.
 * 2. Completezza. Il banco raccoglie per conto proprio le assunzioni del
 *    rulebook, le convenzioni, i nodi `not_applied` prodotti dal motore e
 *    dal costo azienda, le note degli istituti e i parametri configurabili,
 *    poi pretende che nessuno di loro manchi dal registro. Nessun elenco
 *    scritto a mano: se un modulo dichiara qualcosa di nuovo, il banco lo
 *    trova prima ancora che il registro lo perda.
 * 3. Riconducibilità. Ogni voce che nomina un parametro deve puntare a un
 *    nodo che nel rulebook esiste davvero.
 * 4. Nessuna riscrittura. Il testo di ogni voce è identico, carattere per
 *    carattere, a quello della sua fonte. E il punto della catena a cui una
 *    voce è agganciata deve avere un sostegno nei dati, non essere una
 *    attribuzione plausibile decisa dal registro.
 * 5. Il registro non dipende dalla RAL: cambiando reddito cambiano gli
 *    importi e lo stato applicato, mai l'elenco delle assunzioni.
 * 6. Senza il costo azienda il registro resta valido e perde soltanto le
 *    voci di quell'ambito.
 * 7. V1 e V5 sul sorgente del modulo.
 */

const fs = require('fs');
const path = require('path');
const { calcola } = require('../src/motore.js');
const { calcolaCostoAzienda } = require('../src/datore.js');
const { registroAssunzioni, GRUPPI } = require('../src/assunzioni.js');
const { ETICHETTA_PUNTO } = require('../src/etichette.js');

const ROOT = path.resolve(__dirname, '..');
const YEARS = [2024, 2025, 2026];

// Gli stessi quattro stati che il validatore del rulebook ammette. Un quinto
// stato comparso in un registro sarebbe un'etichetta inventata a valle.
const STATI_VERIFICA = [
  'fonte primaria letta',
  'fonte primaria citata da secondarie concordanti',
  'non confermato',
  'inferenza di continuità',
];

const RULEBOOK = {};
for (const anno of YEARS) RULEBOOK[anno] = JSON.parse(fs.readFileSync(path.join(ROOT, 'rulebook', `${anno}.json`), 'utf8'));

const TEMPLATE = {
  region: 'lombardia',
  municipality: 'milano',
  days_worked_in_year: 365,
  post_1996_pension_enrollment: true,
  dependents: 0,
  other_income: 0,
  monthly_installments_for_net_average: 14,
};

const RAL_DI_PROVA = [12000, 30000, 55000, 120000, 250000];

function conRAL(ral) {
  return Object.assign({ annual_gross_pay_RAL: ral }, TEMPLATE);
}

function registroPer(anno, ral) {
  const input = conRAL(ral);
  const motore = calcola(RULEBOOK[anno], input);
  const datore = calcolaCostoAzienda(RULEBOOK[anno], input);
  return { registro: registroAssunzioni(RULEBOOK[anno], motore, datore), motore, datore };
}

/* ------------------------------------------------------------------ *
 * Blocco 1: forma del registro                                        *
 * ------------------------------------------------------------------ */

const CAMPI = ['id', 'gruppo', 'titolo', 'testo', 'parametro', 'valore', 'punto', 'punto_etichetta', 'ambito', 'attivo', 'applicato', 'source'];

function checkForma(registro, anno, problemi) {
  if (registro.tax_year !== anno) problemi.push({ kind: 'anno_sbagliato', anno, trovato: registro.tax_year });
  if (typeof registro.profilo.descrizione !== 'string' || registro.profilo.descrizione.length === 0) {
    problemi.push({ kind: 'descrizione_del_profilo_assente', anno });
  }

  const idGruppi = registro.gruppi.map((g) => g.id);
  if (JSON.stringify(idGruppi) !== JSON.stringify(GRUPPI.map((g) => g.id))) {
    problemi.push({ kind: 'gruppi_inattesi', anno, trovati: idGruppi });
  }
  for (const gruppo of registro.gruppi) {
    if (!gruppo.titolo || !gruppo.spiegazione) problemi.push({ kind: 'gruppo_senza_testo', anno, gruppo: gruppo.id });
  }

  const visti = new Set();
  for (const voce of registro.voci) {
    for (const campo of CAMPI) {
      if (!(campo in voce)) problemi.push({ kind: 'campo_mancante', anno, voce: voce.id, campo });
    }
    if (visti.has(voce.id)) problemi.push({ kind: 'id_ripetuto', anno, voce: voce.id });
    visti.add(voce.id);
    if (typeof voce.testo !== 'string' || voce.testo.length === 0) {
      problemi.push({ kind: 'voce_senza_testo', anno, voce: voce.id });
    }
    if (voce.punto != null && !(voce.punto in ETICHETTA_PUNTO)) {
      problemi.push({ kind: 'punto_non_della_catena', anno, voce: voce.id, punto: voce.punto });
    }
    if (voce.punto != null && voce.punto_etichetta !== ETICHETTA_PUNTO[voce.punto]) {
      problemi.push({ kind: 'etichetta_del_punto_scostata', anno, voce: voce.id });
    }
    if (voce.source && !STATI_VERIFICA.includes(voce.source.verification)) {
      problemi.push({ kind: 'stato_di_verifica_inventato', anno, voce: voce.id, stato: voce.source.verification });
    }
  }

  // I conteggi sono un riepilogo, non una seconda contabilità: devono
  // tornare esattamente con le voci che il registro porta.
  if (registro.conteggi.totale !== registro.voci.length) {
    problemi.push({ kind: 'totale_scostato', anno, dichiarato: registro.conteggi.totale, reale: registro.voci.length });
  }
  for (const gruppo of registro.gruppi) {
    if (registro.conteggi.per_gruppo[gruppo.id] !== gruppo.voci.length) {
      problemi.push({ kind: 'conteggio_di_gruppo_scostato', anno, gruppo: gruppo.id });
    }
  }
  const sommaStati = Object.values(registro.conteggi.per_stato).reduce((a, b) => a + b, 0);
  if (sommaStati !== registro.voci.length) {
    problemi.push({ kind: 'conteggio_per_stato_scostato', anno, somma: sommaStati, voci: registro.voci.length });
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 2: completezza, raccolta indipendente dal modulo             *
 * ------------------------------------------------------------------ */

/*
 * Il banco riscopre da solo quello che il progetto dichiara, senza chiedere
 * niente al modulo che sta provando. Le due raccolte devono coincidere: se
 * il registro perde una dichiarazione, o se ne inventa una che nessuno ha
 * scritto, il confronto lo dice.
 */
function nodiNonApplicatiAttesi(risultato, trovati, visti) {
  if (risultato == null || typeof risultato !== 'object') return trovati;
  if (visti.has(risultato)) return trovati;
  visti.add(risultato);
  if (Array.isArray(risultato.not_applied)) for (const nodo of risultato.not_applied) trovati.set(nodo.parameter, nodo);
  for (const interno of Object.values(risultato)) nodiNonApplicatiAttesi(interno, trovati, visti);
  return trovati;
}

function checkCompletezza(anno, registro, motore, datore, problemi) {
  const rulebook = RULEBOOK[anno];
  const perGruppo = {};
  for (const gruppo of registro.gruppi) perGruppo[gruppo.id] = gruppo.voci;

  // Le assunzioni del case_profile.
  const testiProfilo = perGruppo.profilo.map((v) => v.testo);
  for (const attesa of rulebook.case_profile.assumptions) {
    if (!testiProfilo.includes(attesa)) problemi.push({ kind: 'assunzione_del_profilo_mancante', anno, testo: attesa.slice(0, 60) });
  }
  if (testiProfilo.length !== rulebook.case_profile.assumptions.length) {
    problemi.push({ kind: 'conteggio_assunzioni_del_profilo', anno, registro: testiProfilo.length, rulebook: rulebook.case_profile.assumptions.length });
  }

  // Le convenzioni di calcolo.
  const parametriConvenzione = new Set(perGruppo.convenzione.map((v) => v.parametro));
  for (const chiave of Object.keys(rulebook.conventions)) {
    if (!parametriConvenzione.has(`conventions.${chiave}`)) problemi.push({ kind: 'convenzione_mancante', anno, chiave });
  }
  if (parametriConvenzione.size !== Object.keys(rulebook.conventions).length) {
    problemi.push({ kind: 'conteggio_convenzioni', anno, registro: parametriConvenzione.size });
  }

  // I parametri letti e non applicati, da entrambi i moduli.
  const attesiNonApplicati = nodiNonApplicatiAttesi(motore, new Map(), new Set());
  nodiNonApplicatiAttesi(datore, attesiNonApplicati, new Set());
  const parametriNonApplicati = new Set(perGruppo.non_applicato.map((v) => v.parametro));
  for (const parametro of attesiNonApplicati.keys()) {
    if (!parametriNonApplicati.has(parametro)) problemi.push({ kind: 'parametro_non_applicato_fuori_dal_registro', anno, parametro });
  }
  for (const parametro of parametriNonApplicati) {
    if (!attesiNonApplicati.has(parametro)) problemi.push({ kind: 'parametro_non_applicato_inventato', anno, parametro });
  }

  // Le note degli istituti. Un istituto con una nota nel rulebook deve
  // comparire, che sia acceso o spento in questo anno.
  const parametriIstituto = new Set(perGruppo.istituto.map((v) => v.parametro));
  for (const [chiave, istituto] of Object.entries(rulebook.institutes)) {
    if (!istituto.note) continue;
    if (!parametriIstituto.has(`institutes.${chiave}`)) problemi.push({ kind: 'nota_di_istituto_mancante', anno, istituto: chiave });
  }
  for (const parametro of parametriIstituto) {
    const chiave = parametro.split('.')[1];
    if (!rulebook.institutes[chiave] || !rulebook.institutes[chiave].note) {
      problemi.push({ kind: 'nota_di_istituto_inventata', anno, parametro });
    }
  }

  // Spento e non applicato sono due cose diverse, e il registro le distingue
  // perché la pagina lo dice a schermo con due frasi diverse. Lo stato acceso
  // deve essere quello del rulebook, non una deduzione fatta dall'importo:
  // un istituto acceso che vale zero resta acceso.
  for (const voce of perGruppo.istituto) {
    const chiave = voce.parametro.split('.')[1];
    if (voce.attivo !== rulebook.institutes[chiave].active.value) {
      problemi.push({ kind: 'stato_acceso_scostato_dal_rulebook', anno, istituto: chiave, registro: voce.attivo });
    }
    if (voce.applicato && !voce.attivo) {
      problemi.push({ kind: 'istituto_spento_e_applicato', anno, istituto: chiave });
    }
  }

  // I parametri configurabili in interfaccia, decisione D-A. Il banco li
  // riconosce dalla stessa forma che usa il registro, e ne pretende almeno
  // uno: se il costo azienda smettesse di esporli, la vista Azienda
  // tornerebbe a calcolare su valori nascosti.
  if (perGruppo.configurabile.length === 0) {
    problemi.push({ kind: 'nessun_parametro_configurabile', anno });
  }
  for (const voce of perGruppo.configurabile) {
    if (voce.ambito !== 'Costo azienda') problemi.push({ kind: 'ambito_inatteso_per_configurabile', anno, voce: voce.id });
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 3: riconducibilità al rulebook                               *
 * ------------------------------------------------------------------ */

// Risolve un percorso puntato dentro il rulebook. Alcuni parametri portano
// in coda una precisazione fra parentesi per chi legge: si taglia al primo
// spazio, il resto è il percorso vero.
function nodoDelRulebook(rulebook, percorso) {
  let nodo = rulebook;
  for (const pezzo of percorso.split(' ')[0].split('.')) {
    if (nodo == null || typeof nodo !== 'object' || !(pezzo in nodo)) return undefined;
    nodo = nodo[pezzo];
  }
  return nodo;
}

function checkRiconducibilita(anno, registro, problemi) {
  for (const voce of registro.voci) {
    if (voce.parametro == null) continue;
    if (nodoDelRulebook(RULEBOOK[anno], voce.parametro) === undefined) {
      problemi.push({ kind: 'parametro_non_risolve_nel_rulebook', anno, voce: voce.id, parametro: voce.parametro });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 4: nessuna riscrittura                                       *
 * ------------------------------------------------------------------ */

/*
 * È il controllo che protegge la regola del modulo: il registro raccoglie,
 * non redige. Ogni testo deve comparire da qualche parte fra le fonti
 * dichiarate, identico. Una parafrasi, un taglio, una maiuscola cambiata
 * fanno fallire il banco, ed è quello che si vuole: il giorno in cui il
 * registro comincia a spiegare a modo suo, ha creato una seconda verità.
 */
function testiDichiarati(rulebook, motore, datore) {
  const testi = new Set();
  for (const assunzione of rulebook.case_profile.assumptions) testi.add(assunzione);
  for (const nodo of Object.values(rulebook.conventions)) if (nodo.source) testi.add(nodo.source.reference);
  for (const istituto of Object.values(rulebook.institutes)) if (istituto.note) testi.add(istituto.note);
  for (const nodo of nodiNonApplicatiAttesi(motore, new Map(), new Set()).values()) testi.add(nodo.reason);
  for (const nodo of nodiNonApplicatiAttesi(datore, new Map(), new Set()).values()) testi.add(nodo.reason);
  raccogliOrigini(datore, testi, new Set());
  return testi;
}

function raccogliOrigini(valore, testi, visti) {
  if (valore == null || typeof valore !== 'object') return;
  if (visti.has(valore)) return;
  visti.add(valore);
  if (typeof valore.parameter === 'string' && typeof valore.origin === 'string') testi.add(valore.origin);
  for (const interno of Object.values(valore)) raccogliOrigini(interno, testi, visti);
}

function checkNessunaRiscrittura(anno, registro, motore, datore, problemi) {
  const dichiarati = testiDichiarati(RULEBOOK[anno], motore, datore);
  for (const voce of registro.voci) {
    if (typeof voce.testo !== 'string') continue; // già segnalato dal blocco 1
    if (!dichiarati.has(voce.testo)) {
      problemi.push({ kind: 'testo_riscritto_dal_registro', anno, voce: voce.id, inizio: voce.testo.slice(0, 70) });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 4-bis: l'aggancio alla catena è derivato, non deciso         *
 * ------------------------------------------------------------------ */

/*
 * Dire a quale punto della catena appartiene una voce è un'affermazione, e
 * il registro può farla solo dove i dati la sostengono. Per una convenzione
 * il sostegno è il nome del punto in testa alla chiave. Per un parametro non
 * applicato è il punto della catena che lo ha dichiarato, che il banco
 * ritrova per conto suo. Senza questo controllo un'attribuzione plausibile e
 * sbagliata passerebbe, ed è il tipo di errore che in interview costa caro:
 * il numero è giusto, la spiegazione no.
 */
function checkAttribuzioneAllaCatena(anno, registro, motore, problemi) {
  const dichiarati = {};
  for (const punto of motore.chain) {
    const lista = punto.base ? punto.base.not_applied : null;
    if (!Array.isArray(lista)) continue;
    for (const nodo of lista) dichiarati[nodo.parameter] = punto.hook;
  }

  for (const voce of registro.voci) {
    if (voce.gruppo === 'convenzione' && voce.punto != null) {
      const chiave = voce.parametro.split('.').slice(1).join('.');
      if (chiave.indexOf(voce.punto) !== 0) {
        problemi.push({ kind: 'punto_attribuito_senza_sostegno_nei_dati', anno, voce: voce.id, punto: voce.punto });
      }
    }
    if (voce.gruppo === 'non_applicato') {
      const atteso = dichiarati[voce.parametro] || null;
      if (voce.punto !== atteso) {
        problemi.push({ kind: 'punto_scostato_da_chi_lo_ha_dichiarato', anno, voce: voce.id, registro: voce.punto, atteso });
      }
    }
    if (voce.gruppo === 'istituto' && voce.punto == null) {
      problemi.push({ kind: 'istituto_senza_punto_della_catena', anno, voce: voce.id });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 5: il registro non dipende dalla RAL                         *
 * ------------------------------------------------------------------ */

/*
 * Un'assunzione vale per il caso, non per il reddito. Al variare della RAL
 * possono cambiare gli importi e lo stato applicato di un istituto, mai
 * l'elenco di quello che il registro dichiara. Se cambiasse, vorrebbe dire
 * che una semplificazione è visibile solo a certi redditi, che è il modo
 * più efficace di nasconderla.
 */
function checkIndipendenzaDallaRal(anno, problemi) {
  let riferimento = null;
  for (const ral of RAL_DI_PROVA) {
    const { registro } = registroPer(anno, ral);
    const impronta = registro.voci.map((v) => `${v.id}|${v.gruppo}|${String(v.testo).length}|${v.punto}`).join('\n');
    if (riferimento == null) {
      riferimento = { ral, impronta };
      continue;
    }
    if (impronta !== riferimento.impronta) {
      problemi.push({ kind: 'registro_diverso_al_variare_della_ral', anno, ral, riferimento: riferimento.ral });
    }
  }
}

/* ------------------------------------------------------------------ *
 * Blocco 6: registro senza il costo azienda                           *
 * ------------------------------------------------------------------ */

function checkSenzaCostoAzienda(anno, problemi) {
  const input = conRAL(30000);
  const motore = calcola(RULEBOOK[anno], input);
  const ridotto = registroAssunzioni(RULEBOOK[anno], motore);
  const completo = registroAssunzioni(RULEBOOK[anno], motore, calcolaCostoAzienda(RULEBOOK[anno], input));

  if (ridotto.voci.length >= completo.voci.length) {
    problemi.push({ kind: 'il_costo_azienda_non_aggiunge_niente', anno });
  }
  for (const voce of ridotto.voci) {
    if (voce.ambito === 'Costo azienda') problemi.push({ kind: 'voce_del_costo_azienda_senza_il_modulo', anno, voce: voce.id });
  }
  const idRidotto = new Set(ridotto.voci.map((v) => v.id));
  for (const voce of completo.voci) {
    if (voce.ambito !== 'Costo azienda' && !idRidotto.has(voce.id)) {
      problemi.push({ kind: 'voce_persa_senza_il_costo_azienda', anno, voce: voce.id });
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
  const codice = soloCodice(fs.readFileSync(path.join(ROOT, 'src', 'assunzioni.js'), 'utf8'));

  const anni = codice.match(/\b(19|20)\d{2}\b/g);
  if (anni) problemi.push({ kind: 'anno_nel_codice', trovati: Array.from(new Set(anni)) });

  const istituti = new Set();
  for (const anno of YEARS) for (const chiave of Object.keys(RULEBOOK[anno].institutes)) istituti.add(chiave);
  for (const chiave of istituti) {
    if (codice.indexOf(chiave) !== -1) problemi.push({ kind: 'nome_di_istituto_nel_codice', istituto: chiave });
  }

  if (/document\.|window\.|console\.|process\./.test(codice)) {
    problemi.push({ kind: 'contatto_col_mondo_esterno' });
  }

  // Nessuna costante numerica dentro il corpo delle funzioni: il registro
  // non fa aritmetica, quindi qui non ne serve nemmeno una.
  const corpo = codice.slice(codice.indexOf('function informazioneFonte'));
  const numeri = (corpo.match(/(?<![\w.$])\d+(\.\d+)?/g) || []).filter((n) => n !== '0' && n !== '1');
  if (numeri.length > 0) problemi.push({ kind: 'costante_numerica_nel_corpo', trovate: Array.from(new Set(numeri)) });

  // V5: il registro porta i valori grezzi e non li veste. Un simbolo di
  // valuta o un separatore delle migliaia qui dentro vorrebbe dire che la
  // formattazione è scivolata dal confine della pagina dentro il motore.
  if (/toFixed|toLocaleString|€/.test(codice)) {
    problemi.push({ kind: 'formattazione_dentro_il_modulo' });
  }
}

/* ------------------------------------------------------------------ *
 * Esecuzione                                                          *
 * ------------------------------------------------------------------ */

function main() {
  const problemi = [];

  console.log('Banco di prova di src/assunzioni.js, il registro delle assunzioni\n');

  for (const anno of YEARS) {
    const { registro, motore, datore } = registroPer(anno, 30000);

    checkForma(registro, anno, problemi);
    checkCompletezza(anno, registro, motore, datore, problemi);
    checkRiconducibilita(anno, registro, problemi);
    checkNessunaRiscrittura(anno, registro, motore, datore, problemi);
    checkAttribuzioneAllaCatena(anno, registro, motore, problemi);
    checkIndipendenzaDallaRal(anno, problemi);
    checkSenzaCostoAzienda(anno, problemi);

    const perGruppo = registro.gruppi.map((g) => `${g.id} ${g.voci.length}`).join(', ');
    const conFonte = registro.voci.filter((v) => v.source).length;
    console.log(`Anno ${anno}: ${registro.voci.length} assunzioni (${perGruppo}). ${conFonte} portano una fonte con il suo stato di verifica.`);
  }

  const { registro } = registroPer(YEARS[YEARS.length - 1], 30000);
  const stati = Object.entries(registro.conteggi.per_stato)
    .map(([stato, quante]) => `${quante} ${stato}`)
    .join(', ');
  console.log(`\nStati di verifica nell'anno più recente: ${stati}.`);
  console.log(`Voci agganciate a un punto della catena: ${registro.voci.filter((v) => v.punto).length} su ${registro.voci.length}.`);

  checkVincoli(problemi);

  console.log(`\nControlli su src/assunzioni.js: ${problemi.length === 0 ? 'tutti superati' : `${problemi.length} problemi`}\n`);
  for (const p of problemi.slice(0, 30)) console.log(`  ${JSON.stringify(p)}`);
  if (problemi.length > 30) console.log(`  ... e altri ${problemi.length - 30}`);

  console.log(`\nEsito: ${problemi.length === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(problemi.length === 0 ? 0 : 1);
}

main();
