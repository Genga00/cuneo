#!/usr/bin/env node
'use strict';

/*
 * Registro delle assunzioni: le semplificazioni, raccolte dove già stanno.
 *
 * Il problema che risolve. Un calcolatore onesto dichiara i propri confini.
 * Questo progetto li dichiara da sempre, ma li dichiara sparsi: le assunzioni
 * del caso stanno nel `case_profile` del rulebook, le convenzioni di calcolo
 * nel nodo `conventions`, i parametri letti e lasciati fuori dentro l'audit
 * trail del motore e del costo azienda, il perimetro di ogni regola nella
 * nota del suo istituto. Chi legge il repository li trova. Chi apre la
 * pagina, no. Questo modulo li mette tutti in un posto solo.
 *
 * La regola che lo tiene onesto: qui non si scrive nessuna assunzione.
 * Il registro raccoglie testi che esistono già, per intero e senza
 * riscriverli, e li porta con la loro fonte e il punto della catena che
 * toccano. Se una semplificazione manca dal registro, il posto in cui
 * aggiungerla è il rulebook o l'audit trail, mai questo file. Un registro
 * che riscrive le assunzioni diventa una seconda verità, e due verità sulla
 * stessa cosa si scostano al primo aggiornamento.
 *
 * Come trova quello che raccoglie. Non per elenco di percorsi, ma per
 * forma: percorre i risultati del motore e del costo azienda e riconosce i
 * nodi `not_applied` e i parametri configurabili da come sono fatti. Se
 * domani un modulo dichiara un parametro in più, il registro lo trova senza
 * che nessuno venga qui ad aggiungere una riga. Il banco di prova verifica
 * esattamente questo: nessun nodo prodotto dai moduli resta fuori.
 *
 * Vincoli. V1: nessun numero di origine normativa, nessun anno, nessun nome
 * di istituto. Gli istituti si nominano con la chiave che porta il loro
 * trail, mai scritta qui. V5: funzione pura, nessun DOM, nessuna valuta
 * formattata, nessuna stampa. V7: ogni voce che ha una fonte la porta con
 * sé, con il suo stato di verifica, fino a schermo.
 */

const { ETICHETTA_PUNTO } = require('./etichette.js');

/* ------------------------------------------------------------------ *
 * Ambiti e gruppi                                                     *
 * ------------------------------------------------------------------ */

// Dove vive una voce. La catena del netto ha i suoi sei punti nominati; il
// costo azienda sta a monte della catena e non ne ha uno; il profilo del
// caso sta prima di entrambi e descrive chi stiamo calcolando.
const AMBITO_PROFILO = 'Profilo del caso';
const AMBITO_CATENA = 'Catena del netto';
const AMBITO_COSTO = 'Costo azienda';

// L'ordine è quello in cui il registro si legge: prima chi stiamo
// calcolando, poi come si è scelto di calcolarlo, poi cosa resta fuori.
const GRUPPI = [
  {
    id: 'profilo',
    titolo: 'Il profilo modellato',
    spiegazione:
      'Il caso che questo motore calcola, e i suoi confini. Ogni riga è dichiarata nel rulebook e vale per tutti gli anni d\'imposta.',
  },
  {
    id: 'convenzione',
    titolo: 'Le convenzioni di calcolo',
    spiegazione:
      'Scelte nostre, non lacune della norma. Dove la fonte primaria non fissa un dettaglio, il rulebook lo dichiara qui invece di lasciarlo implicito nel codice. Due implementazioni che scelgono in modo diverso producono numeri diversi, ed è lo scarto che queste righe chiudono.',
  },
  {
    id: 'configurabile',
    titolo: 'I parametri che si possono cambiare',
    spiegazione:
      'Un default preso da fonte dichiarata, modificabile in pagina, con lo stato di verifica accanto al numero. Un valore che si vede e si può correggere ha un altro peso di una stima nascosta nel codice.',
  },
  {
    id: 'non_applicato',
    titolo: 'I parametri letti e non applicati',
    spiegazione:
      'Il rulebook li contiene, il calcolo di questo caso non li usa. Ogni riga porta il valore e il motivo per cui resta fuori, così la differenza fra un dato assente e un dato inapplicabile si legge nel prodotto.',
  },
  {
    id: 'istituto',
    titolo: 'Il perimetro dei singoli istituti',
    spiegazione:
      'La nota che il rulebook porta accanto a ciascun istituto: cosa la regola copre, e dove la sua lettura è stata scelta fra due possibili. Gli istituti spenti in questo anno restano elencati, perché uno spento è una regola modellata e inerte.',
  },
];

/* ------------------------------------------------------------------ *
 * Lettura delle fonti                                                 *
 * ------------------------------------------------------------------ */

function informazioneFonte(source) {
  if (!source) return null;
  return { reference: source.reference, verification: source.verification, url: source.url, url_origin: source.url_origin, note: source.note };
}

function etichettaPunto(punto) {
  return punto ? ETICHETTA_PUNTO[punto] || punto : null;
}

/* ------------------------------------------------------------------ *
 * Attraversamento dei risultati                                       *
 * ------------------------------------------------------------------ */

/*
 * Percorre un risultato e raccoglie ogni nodo che soddisfa il predicato.
 * Il registro non tiene un elenco di percorsi verso i punti in cui motore e
 * costo azienda dichiarano qualcosa: un elenco scritto qui invecchia in
 * silenzio il giorno in cui un modulo aggiunge una dichiarazione e nessuno
 * se ne ricorda. Riconoscere per forma costa questa funzione e chiude quel
 * buco. `visti` protegge dai riferimenti condivisi, che nei risultati del
 * motore esistono: la stessa lista compare sia nella catena sia nel
 * riepilogo di testa.
 */
function raccogli(valore, predicato, trovati, visti) {
  if (valore == null || typeof valore !== 'object') return trovati;
  if (visti.has(valore)) return trovati;
  visti.add(valore);
  if (predicato(valore)) trovati.push(valore);
  for (const interno of Object.values(valore)) raccogli(interno, predicato, trovati, visti);
  return trovati;
}

// Le liste `not_applied` prodotte da motore.js e da datore.js. La stessa
// lista può comparire in due punti del risultato, e due moduli possono
// dichiarare lo stesso parametro: l'unica difesa che serve è quella sul nome
// del parametro, che sta dove le voci si costruiscono. Filtrare anche qui
// sarebbe una seconda difesa contro lo stesso caso, e una delle due
// smetterebbe di essere provata.
function listeNonApplicate(risultato) {
  return raccogli(risultato, (nodo) => Array.isArray(nodo.not_applied), [], new Set()).map((nodo) => nodo.not_applied);
}

// I parametri configurabili in interfaccia si riconoscono dalla forma che
// `datore.js` dà loro: portano il proprio percorso nel rulebook e dicono da
// dove viene il valore in uso. Un parametro che non è configurabile non ha
// quel campo, e resta fuori.
function parametriConfigurabili(risultato) {
  return raccogli(risultato, (nodo) => typeof nodo.parameter === 'string' && typeof nodo.origin === 'string', [], new Set());
}

/* ------------------------------------------------------------------ *
 * I cinque gruppi                                                     *
 * ------------------------------------------------------------------ */

function vociProfilo(rulebook) {
  return rulebook.case_profile.assumptions.map((testo, indice) => ({
    id: `profilo/${indice}`,
    gruppo: 'profilo',
    // Queste voci non hanno un parametro da nominare: l'assunzione è la
    // frase stessa, e un titolo ripetuto sopra sei righe sarebbe rumore.
    titolo: null,
    testo,
    parametro: 'case_profile.assumptions',
    valore: null,
    punto: null,
    punto_etichetta: null,
    ambito: AMBITO_PROFILO,
    attivo: null,
    applicato: true,
    source: null,
  }));
}

// Una convenzione porta o un valore singolo, o una struttura di campi. Nel
// secondo caso il registro riporta la struttura senza la fonte, che viaggia
// già per conto suo nel campo `source`.
function valoreConvenzione(nodo) {
  if ('value' in nodo) return nodo.value;
  const resto = {};
  for (const [chiave, valore] of Object.entries(nodo)) {
    if (chiave === 'source') continue;
    resto[chiave] = valore;
  }
  return Object.keys(resto).length === 0 ? null : resto;
}

function vociConvenzioni(rulebook) {
  return Object.entries(rulebook.conventions).map(([chiave, nodo]) => {
    // Una convenzione che riguarda un punto solo della catena porta il nome
    // di quel punto in testa alla propria chiave. È l'unico legame che i
    // dati dichiarano, e il registro non ne inventa altri: le convenzioni
    // che valgono su tutta la catena restano senza punto.
    const punto = rulebook.chain.find((hook) => chiave.indexOf(hook) === 0) || null;
    return {
      id: `convenzione/${chiave}`,
      gruppo: 'convenzione',
      titolo: `conventions.${chiave}`,
      testo: nodo.source ? nodo.source.reference : null,
      parametro: `conventions.${chiave}`,
      valore: valoreConvenzione(nodo),
      punto,
      punto_etichetta: etichettaPunto(punto),
      ambito: AMBITO_CATENA,
      attivo: null,
      applicato: true,
      source: informazioneFonte(nodo.source),
    };
  });
}

function vociConfigurabili(risultatoDatore) {
  if (!risultatoDatore) return [];
  return parametriConfigurabili(risultatoDatore).map((nodo) => ({
    id: `configurabile/${nodo.parameter}`,
    gruppo: 'configurabile',
    titolo: nodo.parameter,
    testo: nodo.origin,
    parametro: nodo.parameter,
    valore: nodo.value,
    punto: null,
    punto_etichetta: null,
    ambito: AMBITO_COSTO,
    attivo: null,
    applicato: nodo.value != null,
    source: informazioneFonte(nodo.source),
  }));
}

// Il punto della catena da cui viene ogni parametro non applicato, letto
// dalla catena stessa. I nodi che la catena non contiene vengono dal costo
// azienda, che sta fuori dai sei punti.
function puntiDeiNonApplicati(risultatoMotore) {
  const mappa = {};
  for (const punto of risultatoMotore.chain) {
    const lista = punto.base ? punto.base.not_applied : null;
    if (!Array.isArray(lista)) continue;
    for (const nodo of lista) mappa[nodo.parameter] = punto.hook;
  }
  return mappa;
}

function vociNonApplicate(risultatoMotore, risultatoDatore) {
  const punti = puntiDeiNonApplicati(risultatoMotore);
  const voci = [];
  const visti = new Set();
  for (const risultato of [risultatoMotore, risultatoDatore]) {
    if (!risultato) continue;
    for (const lista of listeNonApplicate(risultato)) {
      for (const nodo of lista) {
        if (visti.has(nodo.parameter)) continue;
        visti.add(nodo.parameter);
        const punto = punti[nodo.parameter] || null;
        voci.push({
          id: `non_applicato/${nodo.parameter}`,
          gruppo: 'non_applicato',
          titolo: nodo.parameter,
          testo: nodo.reason,
          parametro: nodo.parameter,
          valore: nodo.value,
          punto,
          punto_etichetta: etichettaPunto(punto),
          ambito: punto ? AMBITO_CATENA : AMBITO_COSTO,
          attivo: null,
          applicato: false,
          source: informazioneFonte(nodo.source),
        });
      }
    }
  }
  return voci;
}

function vociIstituti(risultatoMotore) {
  const voci = [];
  for (const punto of risultatoMotore.chain) {
    for (const trail of punto.institutes) {
      if (!trail.note) continue;
      voci.push({
        id: `istituto/${trail.key}`,
        gruppo: 'istituto',
        titolo: trail.label,
        testo: trail.note,
        parametro: `institutes.${trail.key}`,
        // Un istituto non porta un valore in questo registro. L'importo che
        // produce dipende dalla RAL e sta già nella riga di dettaglio della
        // vista Dipendente, con la sua formula e i suoi valori sostituiti.
        // Qui la voce è il perimetro della regola, che dalla RAL non dipende.
        valore: null,
        punto: punto.hook,
        punto_etichetta: etichettaPunto(punto.hook),
        ambito: AMBITO_CATENA,
        // Due modi diversi di valere zero, che il registro tiene distinti.
        // Un istituto spento non esiste in questo anno d'imposta. Un istituto
        // acceso e non applicato esiste, e questo profilo non ci rientra.
        attivo: trail.active,
        applicato: trail.applied,
        // Un istituto spento non ha la fonte di una banda applicata, ma ha
        // quella che ne dichiara lo spegnimento in questo anno.
        source: informazioneFonte(trail.source) || informazioneFonte(trail.active_source),
      });
    }
  }
  return voci;
}

/* ------------------------------------------------------------------ *
 * Registro                                                            *
 * ------------------------------------------------------------------ */

const SENZA_FONTE = 'senza fonte dichiarata';

function conteggi(voci) {
  const perGruppo = {};
  const perStato = {};
  for (const gruppo of GRUPPI) perGruppo[gruppo.id] = 0;
  for (const voce of voci) {
    perGruppo[voce.gruppo] += 1;
    const stato = voce.source && voce.source.verification ? voce.source.verification : SENZA_FONTE;
    perStato[stato] = (perStato[stato] || 0) + 1;
  }
  return { totale: voci.length, per_gruppo: perGruppo, per_stato: perStato };
}

/*
 * rulebook: uno degli anni. risultatoMotore: l'output di `calcola`.
 * risultatoDatore, opzionale: l'output di `calcolaCostoAzienda` sullo stesso
 * input. Senza il secondo il registro resta valido e perde le voci che
 * riguardano il costo azienda, che è la parte che quel modulo dichiara.
 */
function registroAssunzioni(rulebook, risultatoMotore, risultatoDatore) {
  const perGruppo = {
    profilo: vociProfilo(rulebook),
    convenzione: vociConvenzioni(rulebook),
    configurabile: vociConfigurabili(risultatoDatore),
    non_applicato: vociNonApplicate(risultatoMotore, risultatoDatore),
    istituto: vociIstituti(risultatoMotore),
  };

  const gruppi = GRUPPI.map((gruppo) => ({
    id: gruppo.id,
    titolo: gruppo.titolo,
    spiegazione: gruppo.spiegazione,
    voci: perGruppo[gruppo.id],
  }));

  const voci = gruppi.reduce((tutte, gruppo) => tutte.concat(gruppo.voci), []);

  return {
    tax_year: rulebook.tax_year,
    profilo: { descrizione: rulebook.case_profile.description },
    gruppi,
    voci,
    conteggi: conteggi(voci),
  };
}

module.exports = { registroAssunzioni, GRUPPI };
