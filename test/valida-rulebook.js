#!/usr/bin/env node
'use strict';

/*
 * Validatore del rulebook CUNEO.
 *
 * Uso:   node test/valida-rulebook.js
 * Esce con codice 1 se anche un solo file è invalido, con 0 altrimenti.
 * Zero dipendenze: solo moduli nativi di Node.
 *
 * Cosa controlla, in ordine:
 *   1. sintassi JSON e presenza dei tre anni
 *   2. presenza e tipo di ogni campo previsto dallo schema
 *   3. nessun numero fuori da un nodo dotato di fonte (vincolo V2)
 *   4. fonti complete e non generiche, stato di verifica fra i quattro ammessi
 *   5. regola del buco dichiarato: valore nullo solo se lo stato è "non confermato" (vincolo V3)
 *   6. scaglioni e bande contigui, ordinati, con ultima fascia aperta
 *   7. ogni istituto attivo con i parametri che gli servono valorizzati
 *   8. cancello di spettanza ben formato e dichiarato negli stessi istituti in tutti gli anni
 *   9. coerenza strutturale fra i tre anni: stesse chiavi, stessa forma
 *
 * La documentazione dello schema sta in rulebook/schema.md.
 */

const fs = require('fs');
const path = require('path');

const RADICE = path.resolve(__dirname, '..');
const CARTELLA = path.join(RADICE, 'rulebook');
const ANNI = [2024, 2025, 2026];

/* ---------------------------------------------------------------- *
 * Costanti dello schema                                            *
 * ---------------------------------------------------------------- */

const STATI_VERIFICA = [
  'fonte primaria letta',
  'fonte primaria citata da secondarie concordanti',
  'non confermato',
  'inferenza di continuità'
];

const PROVENIENZE_URL = ['phase_0', 'constructed_urn', 'unavailable'];

const CHIAVI_RADICE = [
  'schema_version',
  'tax_year',
  'case_profile',
  'chain',
  'conventions',
  'employee_contributions',
  'income_tax',
  'local_surtaxes',
  'institutes',
  'employer_contributions',
  'tfr',
  'benefit_levers'
];

const GANCI_CATENA = [
  'employee_contributions',
  'taxable_income',
  'gross_tax',
  'tax_credits',
  'local_surtaxes',
  'net_additions'
];

const DIREZIONI = ['increase', 'decrease'];

const CAMPI_ISTITUTO = [
  'label', 'chain_hook', 'direction', 'input_variable', 'target_variable',
  'period', 'active', 'eligibility', 'entitlement_gate', 'bands', 'note'
];

// Il cancello di spettanza confronta due grandezze che il motore calcola durante la catena.
// Fuori da questo elenco il motore non saprebbe cosa mettere sui due lati del confronto.
const GRANDEZZE_CONFRONTO = [
  'gross_tax',
  'gross_tax_on_employment_income',
  'total_tax_credits',
  'employment_income_tax_credit'
];

const CAMPI_CANCELLO = [
  'quantity', 'must_exceed', 'reduction', 'reduction_prorated_by_days', 'applies_up_to'
];

// Il limite di capienza di una banda confronta due grandezze già calcolate dal
// motore, con lo stesso elenco chiuso usato dal cancello di spettanza.
const CAMPI_CREDIT_CAPACITY = ['quantity', 'reference'];

const CAMPI_LEVA = [
  'label', 'active', 'exemption_style', 'period', 'regime_in_force',
  'thresholds', 'rates', 'conditions', 'note'
];

const CAMPI_BANDA = [
  'up_to', 'constant', 'rate_on_input', 'rate_on_target',
  'linear_term', 'minimum', 'maximum', 'credit_capacity',
  'prorated_by_days', 'source'
];

const CAMPI_FONTE = ['reference', 'url', 'url_origin', 'verification', 'note'];

// Numeri ammessi fuori da un nodo con fonte, perché strutturali e non normativi.
const NUMERI_STRUTTURALI = ['tax_year'];

// Un riferimento normativo deve contenere almeno uno di questi appigli.
const APPIGLI_CITAZIONE = [
  'art.', 'artt.', 'comma', 'commi', 'L. ', 'L.R.', 'D.L.', 'D.Lgs.', 'D.P.R.',
  'D.M.', 'c.c.', 'codice civile', 'CCNL', 'circolare', 'Circolare',
  'delibera', 'Delibera', 'TUIR', 'legge', 'Legge'
];

// Riferimenti troppo vaghi per valere come fonte.
const RIFERIMENTI_GENERICI = [
  'fonte secondaria', 'fonte primaria', 'secondaria', 'primaria', 'n/d', 'n.d.',
  'da verificare', 'vari', 'varie', 'come sopra', 'vedi sopra', 'ibidem', 'idem'
];

const LUNGHEZZA_MINIMA_RIFERIMENTO = 30;

/* ---------------------------------------------------------------- *
 * Raccolta degli esiti                                             *
 * ---------------------------------------------------------------- */

const errori = [];
const avvisi = [];
const conteggi = {
  parametri: 0,
  fonti: 0,
  per_stato: Object.fromEntries(STATI_VERIFICA.map((s) => [s, 0])),
  url_costruiti: 0,
  url_assenti: 0,
  valori_nulli: 0
};

function errore(dove, messaggio) {
  errori.push({ dove, messaggio });
}

function avviso(dove, messaggio) {
  avvisi.push({ dove, messaggio });
}

/* ---------------------------------------------------------------- *
 * Utilità                                                          *
 * ---------------------------------------------------------------- */

function eOggetto(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function eNodoConFonte(x) {
  return eOggetto(x) && Object.prototype.hasOwnProperty.call(x, 'source');
}

function chiaviUguali(a, b) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

function tipoDi(x) {
  if (x === null) return 'null';
  if (Array.isArray(x)) return 'array';
  return typeof x;
}

/* ---------------------------------------------------------------- *
 * 1. Caricamento                                                   *
 * ---------------------------------------------------------------- */

function carica() {
  const documenti = {};
  for (const anno of ANNI) {
    const file = path.join(CARTELLA, anno + '.json');
    if (!fs.existsSync(file)) {
      errore('rulebook/' + anno + '.json', 'file assente');
      continue;
    }
    let testo;
    try {
      testo = fs.readFileSync(file, 'utf8');
    } catch (e) {
      errore('rulebook/' + anno + '.json', 'lettura fallita: ' + e.message);
      continue;
    }
    try {
      documenti[anno] = JSON.parse(testo);
    } catch (e) {
      errore('rulebook/' + anno + '.json', 'JSON non valido: ' + e.message);
    }
  }
  return documenti;
}

/* ---------------------------------------------------------------- *
 * 2. Fonti                                                         *
 * ---------------------------------------------------------------- */

// buco_dichiarato: il parametro non porta alcun valore ed è marcato "non confermato".
// In quel caso non si pretende una citazione puntuale, perché non c'è nulla da certificare:
// il riferimento serve solo a dire dove andrebbe cercato il dato mancante.
function controllaFonte(fonte, dove, buco_dichiarato) {
  if (!eOggetto(fonte)) {
    errore(dove, 'campo fonte assente o non è un oggetto');
    return null;
  }
  conteggi.fonti += 1;

  if (!chiaviUguali(fonte, Object.fromEntries(CAMPI_FONTE.map((k) => [k, null])))) {
    errore(dove + '.source', 'campi attesi ' + CAMPI_FONTE.join(', ') +
      '; trovati ' + Object.keys(fonte).join(', '));
  }

  // riferimento normativo
  const rif = fonte.reference;
  if (typeof rif !== 'string' || rif.trim() === '') {
    errore(dove + '.source.reference', 'riferimento normativo vuoto o assente');
  } else {
    const pulito = rif.trim();
    if (RIFERIMENTI_GENERICI.includes(pulito.toLowerCase().replace(/[.]$/, ''))) {
      errore(dove + '.source.reference', 'riferimento generico: "' + pulito + '"');
    } else if (pulito.length < LUNGHEZZA_MINIMA_RIFERIMENTO) {
      errore(dove + '.source.reference', 'riferimento troppo breve per essere puntuale: "' + pulito + '"');
    } else if (fonte.url_origin !== 'unavailable' && !buco_dichiarato &&
               !APPIGLI_CITAZIONE.some((a) => pulito.includes(a))) {
      errore(dove + '.source.reference', 'riferimento senza citazione puntuale di una norma o di un atto');
    }
  }

  // provenienza dell'indirizzo
  if (!PROVENIENZE_URL.includes(fonte.url_origin)) {
    errore(dove + '.source.url_origin', 'valore "' + fonte.url_origin +
      '" fuori dai tre ammessi: ' + PROVENIENZE_URL.join(', '));
  }

  // stato di verifica
  if (!STATI_VERIFICA.includes(fonte.verification)) {
    errore(dove + '.source.verification', 'stato "' + fonte.verification +
      '" fuori dai quattro ammessi');
  } else {
    conteggi.per_stato[fonte.verification] += 1;
  }

  // indirizzo
  if (fonte.url_origin === 'unavailable') {
    conteggi.url_assenti += 1;
    if (fonte.url !== null) {
      errore(dove + '.source.url', 'url_origin "unavailable" richiede url nullo');
    }
    if (fonte.verification !== 'non confermato') {
      errore(dove + '.source', 'un parametro senza indirizzo deve avere stato "non confermato", trovato "' +
        fonte.verification + '"');
    }
    if (typeof fonte.note !== 'string' || fonte.note.trim() === '') {
      errore(dove + '.source.note', 'un parametro senza indirizzo deve spiegare in nota cosa manca');
    }
    avviso(dove, 'nessun indirizzo raccolto in Fase 0 per questa fonte');
  } else {
    if (typeof fonte.url !== 'string' || !/^https?:\/\/\S+$/.test(fonte.url)) {
      errore(dove + '.source.url', 'indirizzo assente o non valido');
    }
    if (fonte.url_origin === 'constructed_urn') {
      conteggi.url_costruiti += 1;
      avviso(dove, 'indirizzo costruito dallo schema URN e mai aperto, da riscontrare');
    }
  }

  if (fonte.note !== null && typeof fonte.note !== 'string') {
    errore(dove + '.source.note', 'la nota deve essere testo oppure nulla');
  }

  return fonte.verification;
}

function controllaNodoConFonte(nodo, dove) {
  conteggi.parametri += 1;
  const buco_dichiarato =
    Object.prototype.hasOwnProperty.call(nodo, 'value') &&
    nodo.value === null &&
    eOggetto(nodo.source) &&
    nodo.source.verification === 'non confermato';
  const stato = controllaFonte(nodo.source, dove, buco_dichiarato);

  if (Object.prototype.hasOwnProperty.call(nodo, 'value')) {
    if (nodo.value === null) {
      conteggi.valori_nulli += 1;
      if (stato !== 'non confermato') {
        errore(dove, 'valore nullo con stato "' + stato +
          '": un buco va dichiarato "non confermato", mai lasciato implicito');
      }
    }
  }

  if (stato === 'non confermato') {
    avviso(dove, 'non confermato' + (nodo.value === null ? ', valore assente' : ''));
  } else if (stato === 'inferenza di continuità') {
    avviso(dove, 'inferenza di continuità: valore riportato uguale all\'anno precedente senza conferma');
  }
}

/* ---------------------------------------------------------------- *
 * 3. Percorrenza dell'albero                                       *
 * ---------------------------------------------------------------- */

function percorri(nodo, dove, copertoDaFonte) {
  if (nodo === null || nodo === undefined) return;

  if (Array.isArray(nodo)) {
    // gli elementi di uno stesso vettore devono avere la stessa forma
    const oggetti = nodo.filter(eOggetto);
    if (oggetti.length > 1) {
      for (let i = 1; i < oggetti.length; i += 1) {
        if (!chiaviUguali(oggetti[0], oggetti[i])) {
          errore(dove, 'elementi del vettore con chiavi diverse fra loro');
          break;
        }
      }
    }
    nodo.forEach((el, i) => percorri(el, dove + '[' + i + ']', copertoDaFonte));
    return;
  }

  if (typeof nodo === 'number') {
    const foglia = dove.split('.').pop();
    if (!copertoDaFonte && !NUMERI_STRUTTURALI.includes(foglia)) {
      errore(dove, 'numero fuori da un nodo dotato di fonte');
    }
    return;
  }

  if (!eOggetto(nodo)) return;

  if (eNodoConFonte(nodo)) {
    controllaNodoConFonte(nodo, dove);
    for (const k of Object.keys(nodo)) {
      if (k === 'source') continue;
      percorri(nodo[k], dove + '.' + k, true);
    }
    return;
  }

  for (const k of Object.keys(nodo)) {
    percorri(nodo[k], dove + '.' + k, copertoDaFonte);
  }
}

/* ---------------------------------------------------------------- *
 * 4. Scaglioni e bande                                             *
 * ---------------------------------------------------------------- */

function controllaSoglieCrescenti(elenco, dove, etichetta) {
  if (!Array.isArray(elenco)) {
    errore(dove, etichetta + ': atteso un vettore');
    return;
  }
  if (elenco.length === 0) return;

  const ultimo = elenco[elenco.length - 1];
  if (ultimo.up_to !== null) {
    errore(dove, etichetta + ': l\'ultima fascia deve essere aperta, con up_to nullo');
  }
  let precedente = null;
  for (let i = 0; i < elenco.length; i += 1) {
    const s = elenco[i];
    const ultimo_indice = i === elenco.length - 1;
    if (s.up_to === null && !ultimo_indice) {
      errore(dove + '[' + i + ']', etichetta + ': fascia aperta prima della fine, le successive sarebbero irraggiungibili');
      return;
    }
    if (!ultimo_indice) {
      if (typeof s.up_to !== 'number') {
        errore(dove + '[' + i + ']', etichetta + ': limite superiore non numerico');
        return;
      }
      if (precedente !== null && s.up_to <= precedente) {
        errore(dove + '[' + i + ']', etichetta + ': limite ' + s.up_to +
          ' non superiore al precedente ' + precedente + ', c\'è una sovrapposizione o un doppione');
        return;
      }
      precedente = s.up_to;
    }
  }
}

function controllaScaglioni(scaglioni, dove) {
  controllaSoglieCrescenti(scaglioni, dove, 'scaglioni');
  if (!Array.isArray(scaglioni)) return;
  scaglioni.forEach((s, i) => {
    if (!chiaviUguali(s, { up_to: null, rate: null, source: null })) {
      errore(dove + '[' + i + ']', 'uno scaglione deve avere esattamente up_to, rate e source');
    }
    if (typeof s.rate !== 'number') {
      errore(dove + '[' + i + ']', 'aliquota non numerica');
    }
  });
}

function controllaBande(bande, dove, attivo) {
  if (!Array.isArray(bande)) {
    errore(dove, 'bands: atteso un vettore');
    return;
  }
  if (attivo === true && bande.length === 0) {
    errore(dove, 'istituto attivo senza alcuna banda: mancano i parametri che gli servono');
    return;
  }
  controllaSoglieCrescenti(bande, dove, 'bande');
  bande.forEach((b, i) => {
    const q = dove + '[' + i + ']';
    if (!chiaviUguali(b, Object.fromEntries(CAMPI_BANDA.map((k) => [k, null])))) {
      errore(q, 'campi attesi ' + CAMPI_BANDA.join(', ') + '; trovati ' + Object.keys(b).join(', '));
      return;
    }
    for (const campo of ['constant', 'rate_on_input', 'rate_on_target']) {
      if (typeof b[campo] !== 'number') {
        errore(q + '.' + campo, 'atteso un numero, trovato ' + tipoDi(b[campo]));
      }
    }
    for (const campo of ['minimum', 'maximum']) {
      if (b[campo] !== null && typeof b[campo] !== 'number') {
        errore(q + '.' + campo, 'atteso un numero oppure nullo');
      }
    }
    if (typeof b.prorated_by_days !== 'boolean') {
      errore(q + '.prorated_by_days', 'atteso un valore booleano');
    }
    controllaCreditCapacity(b.credit_capacity, q + '.credit_capacity');
    if (b.linear_term !== null) {
      if (!chiaviUguali(b.linear_term, { multiplier: null, anchor: null, divisor: null })) {
        errore(q + '.linear_term', 'attesi esattamente multiplier, anchor e divisor');
      } else {
        for (const campo of ['multiplier', 'anchor', 'divisor']) {
          if (typeof b.linear_term[campo] !== 'number') {
            errore(q + '.linear_term.' + campo, 'atteso un numero');
          }
        }
        if (b.linear_term.divisor === 0) {
          errore(q + '.linear_term.divisor', 'divisore nullo');
        }
      }
    }
  });
}

/* ---------------------------------------------------------------- *
 * 4-bis. Il cancello di spettanza                                  *
 * ---------------------------------------------------------------- */

// Il cancello apre o chiude il diritto all'intero istituto. Vive sull'istituto e non
// sulla banda. Nullo significa che quell'istituto non ha alcuna condizione di questo tipo.
function controllaCancello(cancello, dove, attivo) {
  if (cancello === null) return;

  if (!eOggetto(cancello)) {
    errore(dove, 'atteso un oggetto oppure nullo quando l\'istituto non ha alcun cancello');
    return;
  }
  if (!chiaviUguali(cancello, Object.fromEntries(CAMPI_CANCELLO.map((k) => [k, null])))) {
    errore(dove, 'campi attesi ' + CAMPI_CANCELLO.join(', ') +
      '; trovati ' + Object.keys(cancello).join(', '));
    return;
  }

  for (const campo of ['quantity', 'must_exceed']) {
    if (!GRANDEZZE_CONFRONTO.includes(cancello[campo])) {
      errore(dove + '.' + campo, 'grandezza "' + cancello[campo] +
        '" fuori da quelle che il motore calcola: ' + GRANDEZZE_CONFRONTO.join(', '));
    }
  }
  if (cancello.quantity === cancello.must_exceed) {
    errore(dove, 'il confronto ha la stessa grandezza sui due lati, quindi non decide nulla');
  }

  if (typeof cancello.reduction_prorated_by_days !== 'boolean') {
    errore(dove + '.reduction_prorated_by_days', 'atteso un valore booleano, trovato ' +
      tipoDi(cancello.reduction_prorated_by_days));
  }

  // il correttivo è un numero di origine normativa, quindi porta la sua fonte come ogni altro
  if (!eNodoConFonte(cancello.reduction)) {
    errore(dove + '.reduction', 'il correttivo deve essere un valore con fonte');
  } else {
    if (cancello.reduction.value !== null && typeof cancello.reduction.value !== 'number') {
      errore(dove + '.reduction.value', 'atteso un numero oppure nullo');
    }
    if (attivo === true && cancello.reduction.value === null) {
      errore(dove + '.reduction', 'istituto attivo con il correttivo del cancello non valorizzato');
    }
  }

  // soglia oltre la quale il cancello non opera. Nulla quando vale per l'istituto intero.
  if (cancello.applies_up_to !== null) {
    if (!eNodoConFonte(cancello.applies_up_to)) {
      errore(dove + '.applies_up_to', 'la soglia di validità del cancello deve essere un valore con fonte, oppure nulla');
    } else {
      if (cancello.applies_up_to.value !== null && typeof cancello.applies_up_to.value !== 'number') {
        errore(dove + '.applies_up_to.value', 'atteso un numero oppure nullo');
      }
      if (attivo === true && cancello.applies_up_to.value === null) {
        errore(dove + '.applies_up_to', 'istituto attivo con la soglia del cancello dichiarata e non valorizzata');
      }
    }
  }
}

// Il limite di capienza vive sulla banda: dentro lo stesso istituto una banda
// può averlo e un'altra no. Nullo significa che quella banda non ha alcun
// limite di questo tipo. Nessun correttivo numerico da dichiarare: il limite
// dipende solo dal confronto fra due grandezze che il motore ha già calcolato.
function controllaCreditCapacity(cc, dove) {
  if (cc === null) return;

  if (!eOggetto(cc)) {
    errore(dove, 'atteso un oggetto oppure nullo quando la banda non ha limite di capienza');
    return;
  }
  if (!chiaviUguali(cc, Object.fromEntries(CAMPI_CREDIT_CAPACITY.map((k) => [k, null])))) {
    errore(dove, 'campi attesi ' + CAMPI_CREDIT_CAPACITY.join(', ') +
      '; trovati ' + Object.keys(cc).join(', '));
    return;
  }
  for (const campo of CAMPI_CREDIT_CAPACITY) {
    if (!GRANDEZZE_CONFRONTO.includes(cc[campo])) {
      errore(dove + '.' + campo, 'grandezza "' + cc[campo] +
        '" fuori da quelle che il motore calcola: ' + GRANDEZZE_CONFRONTO.join(', '));
    }
  }
  if (cc.quantity === cc.reference) {
    errore(dove, 'il limite di capienza ha la stessa grandezza sui due lati, quindi non decide nulla');
  }
}

/* ---------------------------------------------------------------- *
 * 5. Controlli di forma su un singolo anno                         *
 * ---------------------------------------------------------------- */

function controllaAnno(doc, anno) {
  const dove = anno + '.json';

  if (!chiaviUguali(doc, Object.fromEntries(CHIAVI_RADICE.map((k) => [k, null])))) {
    const mancanti = CHIAVI_RADICE.filter((k) => !(k in doc));
    const in_piu = Object.keys(doc).filter((k) => !CHIAVI_RADICE.includes(k));
    errore(dove, 'chiavi di radice non conformi' +
      (mancanti.length ? '; mancano: ' + mancanti.join(', ') : '') +
      (in_piu.length ? '; in più: ' + in_piu.join(', ') : ''));
  }

  if (typeof doc.schema_version !== 'string' || doc.schema_version.trim() === '') {
    errore(dove + '.schema_version', 'versione dello schema assente');
  }
  if (doc.tax_year !== anno) {
    errore(dove + '.tax_year', 'anno dichiarato ' + doc.tax_year + ', atteso ' + anno);
  }

  // profilo del caso
  if (!eOggetto(doc.case_profile) || typeof doc.case_profile.description !== 'string' ||
      !Array.isArray(doc.case_profile.assumptions)) {
    errore(dove + '.case_profile', 'attesi description testuale e assumptions come vettore');
  }

  // catena
  if (!Array.isArray(doc.chain) || doc.chain.length === 0) {
    errore(dove + '.chain', 'la catena di calcolo deve essere un vettore non vuoto');
  } else {
    doc.chain.forEach((g, i) => {
      if (!GANCI_CATENA.includes(g)) {
        errore(dove + '.chain[' + i + ']', 'gancio "' + g + '" non previsto dallo schema');
      }
    });
  }

  // IRPEF
  if (!eOggetto(doc.income_tax) || !Array.isArray(doc.income_tax.brackets)) {
    errore(dove + '.income_tax.brackets', 'scaglioni IRPEF assenti');
  } else {
    controllaScaglioni(doc.income_tax.brackets, dove + '.income_tax.brackets');
  }

  // addizionali locali
  const reg = doc.local_surtaxes && doc.local_surtaxes.regional;
  const com = doc.local_surtaxes && doc.local_surtaxes.municipal;
  if (!eOggetto(reg) || !eOggetto(reg.regions)) {
    errore(dove + '.local_surtaxes.regional.regions', 'registro delle regioni assente');
  } else {
    if (!(reg.default_region in reg.regions)) {
      errore(dove + '.local_surtaxes.regional.default_region',
        'regione predefinita "' + reg.default_region + '" non presente nel registro');
    }
    for (const [k, r] of Object.entries(reg.regions)) {
      controllaScaglioni(r.brackets, dove + '.local_surtaxes.regional.regions.' + k + '.brackets');
    }
  }
  if (!eOggetto(com) || !eOggetto(com.municipalities)) {
    errore(dove + '.local_surtaxes.municipal.municipalities', 'registro dei comuni assente');
  } else {
    if (!(com.default_municipality in com.municipalities)) {
      errore(dove + '.local_surtaxes.municipal.default_municipality',
        'comune predefinito "' + com.default_municipality + '" non presente nel registro');
    }
    for (const [k, m] of Object.entries(com.municipalities)) {
      controllaScaglioni(m.brackets, dove + '.local_surtaxes.municipal.municipalities.' + k + '.brackets');
      if (m.region && reg && reg.regions && !(m.region in reg.regions)) {
        errore(dove + '.local_surtaxes.municipal.municipalities.' + k + '.region',
          'regione "' + m.region + '" non presente nel registro delle regioni');
      }
    }
  }

  // istituti
  if (!eOggetto(doc.institutes)) {
    errore(dove + '.institutes', 'sezione degli istituti assente');
  } else {
    for (const [nome, ist] of Object.entries(doc.institutes)) {
      const q = dove + '.institutes.' + nome;
      if (!chiaviUguali(ist, Object.fromEntries(CAMPI_ISTITUTO.map((k) => [k, null])))) {
        errore(q, 'campi attesi ' + CAMPI_ISTITUTO.join(', ') + '; trovati ' + Object.keys(ist).join(', '));
        continue;
      }
      if (!doc.chain.includes(ist.chain_hook)) {
        errore(q + '.chain_hook', 'gancio "' + ist.chain_hook + '" non presente nella catena dichiarata');
      }
      if (!DIREZIONI.includes(ist.direction)) {
        errore(q + '.direction', 'direzione "' + ist.direction + '" fuori da increase e decrease');
      }
      if (!eNodoConFonte(ist.active)) {
        errore(q + '.active', 'lo stato di attivazione deve essere un valore con fonte');
        continue;
      }
      const attivo = ist.active.value;
      if (attivo !== true && attivo !== false && attivo !== null) {
        errore(q + '.active.value', 'atteso un valore booleano oppure nullo');
      }
      if (attivo === null) {
        avviso(q, 'stato di attivazione indeterminato: l\'istituto non è calcolabile');
      }
      controllaBande(ist.bands, q + '.bands', attivo);
      if (ist.eligibility !== null) {
        if (!eOggetto(ist.eligibility) || typeof ist.eligibility.variable !== 'string' ||
            !eNodoConFonte(ist.eligibility.up_to)) {
          errore(q + '.eligibility', 'attesi variable testuale e up_to come valore con fonte');
        } else if (attivo === true && ist.eligibility.up_to.value === null) {
          errore(q + '.eligibility.up_to', 'istituto attivo con soglia di accesso non valorizzata');
        }
      }
      controllaCancello(ist.entitlement_gate, q + '.entitlement_gate', attivo);
      if (attivo === true) {
        ist.bands.forEach((b, i) => {
          if (b.up_to === null && i !== ist.bands.length - 1) return;
          if (typeof b.constant !== 'number') {
            errore(q + '.bands[' + i + ']', 'istituto attivo con parametro non valorizzato');
          }
        });
      }
    }
  }

  // leve
  if (!eOggetto(doc.benefit_levers)) {
    errore(dove + '.benefit_levers', 'sezione delle leve assente');
  } else {
    for (const [nome, leva] of Object.entries(doc.benefit_levers)) {
      const q = dove + '.benefit_levers.' + nome;
      if (!chiaviUguali(leva, Object.fromEntries(CAMPI_LEVA.map((k) => [k, null])))) {
        errore(q, 'campi attesi ' + CAMPI_LEVA.join(', ') + '; trovati ' + Object.keys(leva).join(', '));
        continue;
      }
      if (!eNodoConFonte(leva.active)) {
        errore(q + '.active', 'lo stato di attivazione deve essere un valore con fonte');
        continue;
      }
      if (leva.active.value === null) {
        avviso(q, 'stato di attivazione indeterminato: la leva va mostrata e spiegata, non calcolata');
      }
      for (const gruppo of ['thresholds', 'rates', 'conditions']) {
        if (!eOggetto(leva[gruppo])) {
          errore(q + '.' + gruppo, 'atteso un oggetto, anche vuoto');
          continue;
        }
        for (const [k, v] of Object.entries(leva[gruppo])) {
          if (!eNodoConFonte(v)) {
            errore(q + '.' + gruppo + '.' + k, 'ogni voce deve essere un valore con fonte');
          }
        }
      }
    }
  }

  // percorrenza generale
  percorri(doc, dove, false);
}

/* ---------------------------------------------------------------- *
 * 6. Coerenza strutturale fra i tre anni                           *
 * ---------------------------------------------------------------- */

function raccogliPercorsi(nodo, corrente, mappa) {
  if (Array.isArray(nodo)) {
    const chiave = corrente.concat(['[]']).join('.');
    if (!mappa.has(chiave)) mappa.set(chiave, new Set());
    nodo.forEach((el) => {
      mappa.get(chiave).add(tipoDi(el));
      raccogliPercorsi(el, corrente.concat(['[]']), mappa);
    });
    return;
  }
  if (!eOggetto(nodo)) return;
  for (const k of Object.keys(nodo)) {
    const percorso = corrente.concat([k]);
    const chiave = percorso.join('.');
    if (!mappa.has(chiave)) mappa.set(chiave, new Set());
    mappa.get(chiave).add(tipoDi(nodo[k]));
    raccogliPercorsi(nodo[k], percorso, mappa);
  }
}

// Vero se il percorso non esiste nell'altro anno per una ragione ammessa:
// un antenato nullo, oppure un vettore vuoto.
function assenzaTollerata(doc, chiave) {
  let corrente = doc;
  const passi = chiave.split('.');
  for (const passo of passi) {
    if (corrente === null || corrente === undefined) return true;
    if (passo === '[]') {
      if (!Array.isArray(corrente)) return true;
      if (corrente.length === 0) return true;
      corrente = corrente[0];
    } else {
      if (!eOggetto(corrente)) return true;
      if (!Object.prototype.hasOwnProperty.call(corrente, passo)) return false;
      corrente = corrente[passo];
    }
  }
  return false;
}

function controllaCoerenzaStrutturale(documenti) {
  const anni = ANNI.filter((a) => documenti[a]);
  if (anni.length < 2) {
    errore('coerenza', 'servono almeno due anni caricati per confrontare la struttura');
    return;
  }

  const mappe = {};
  for (const a of anni) {
    mappe[a] = new Map();
    raccogliPercorsi(documenti[a], [], mappe[a]);
  }

  const riferimento = anni[0];

  for (const a of anni.slice(1)) {
    // chiavi presenti nell'anno di riferimento e assenti nell'altro
    for (const chiave of mappe[riferimento].keys()) {
      if (!mappe[a].has(chiave) && !assenzaTollerata(documenti[a], chiave)) {
        errore('coerenza ' + riferimento + ' / ' + a,
          'la chiave "' + chiave + '" esiste nel ' + riferimento + ' e manca nel ' + a);
      }
    }
    // e viceversa
    for (const chiave of mappe[a].keys()) {
      if (!mappe[riferimento].has(chiave) && !assenzaTollerata(documenti[riferimento], chiave)) {
        errore('coerenza ' + riferimento + ' / ' + a,
          'la chiave "' + chiave + '" esiste nel ' + a + ' e manca nel ' + riferimento);
      }
    }
    // stessa chiave, forma diversa
    for (const [chiave, tipiA] of mappe[riferimento]) {
      if (!mappe[a].has(chiave)) continue;
      const tipiB = mappe[a].get(chiave);
      const soloA = [...tipiA].filter((t) => t !== 'null');
      const soloB = [...tipiB].filter((t) => t !== 'null');
      if (soloA.length && soloB.length) {
        const comuni = soloA.filter((t) => soloB.includes(t));
        if (comuni.length === 0) {
          errore('coerenza ' + riferimento + ' / ' + a,
            'la chiave "' + chiave + '" è ' + soloA.join('/') + ' nel ' + riferimento +
            ' e ' + soloB.join('/') + ' nel ' + a);
        }
      }
    }
  }

  // la catena deve essere identica, non solo compatibile
  const catena = JSON.stringify(documenti[riferimento].chain);
  for (const a of anni.slice(1)) {
    if (JSON.stringify(documenti[a].chain) !== catena) {
      errore('coerenza ' + riferimento + ' / ' + a, 'la catena di calcolo differisce fra i due anni');
    }
  }

  // stessi istituti e stesse leve, accesi o spenti che siano
  for (const sezione of ['institutes', 'benefit_levers']) {
    const attese = Object.keys(documenti[riferimento][sezione] || {}).sort().join(',');
    for (const a of anni.slice(1)) {
      const trovate = Object.keys(documenti[a][sezione] || {}).sort().join(',');
      if (trovate !== attese) {
        errore('coerenza ' + riferimento + ' / ' + a,
          'la sezione ' + sezione + ' non contiene le stesse voci nei due anni');
      }
    }
  }

  // Il cancello di spettanza va dichiarato negli stessi istituti in tutti gli anni.
  // Il confronto dei percorsi non basta: un cancello nullo è un antenato nullo,
  // e l'assenza sotto di lui verrebbe tollerata.
  const conCancello = (doc) => Object.entries(doc.institutes || {})
    .filter(([, ist]) => eOggetto(ist) && eOggetto(ist.entitlement_gate))
    .map(([nome]) => nome)
    .sort()
    .join(',');

  const cancelli_attesi = conCancello(documenti[riferimento]);
  for (const a of anni.slice(1)) {
    const cancelli_trovati = conCancello(documenti[a]);
    if (cancelli_trovati !== cancelli_attesi) {
      errore('coerenza ' + riferimento + ' / ' + a,
        'il cancello di spettanza è dichiarato in istituti diversi nei due anni: [' +
        cancelli_attesi + '] nel ' + riferimento + ', [' + cancelli_trovati + '] nel ' + a);
    }
  }
}

/* ---------------------------------------------------------------- *
 * 7. Rapporto                                                      *
 * ---------------------------------------------------------------- */

function riga(x) {
  return '  ' + x.dove + '\n      ' + x.messaggio;
}

// Gli avvisi si ripetono su molti parametri della stessa fonte.
// Raggruppati per messaggio il rapporto resta leggibile e nessuna voce sparisce.
function stampaRaggruppati(voci) {
  const gruppi = new Map();
  for (const v of voci) {
    if (!gruppi.has(v.messaggio)) gruppi.set(v.messaggio, []);
    gruppi.get(v.messaggio).push(v.dove);
  }
  const ordinati = [...gruppi.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [messaggio, luoghi] of ordinati) {
    console.log('  ' + messaggio + '  (' + luoghi.length + ')');
    for (const l of luoghi) console.log('      ' + l);
    console.log('');
  }
}

function stampaRapporto(documenti) {
  const larghezza = 76;
  console.log('='.repeat(larghezza));
  console.log('CUNEO, validazione del rulebook');
  console.log('='.repeat(larghezza));
  console.log('Cartella: ' + (path.relative(process.cwd(), CARTELLA) || CARTELLA));
  console.log('Anni caricati: ' + ANNI.filter((a) => documenti[a]).join(', '));
  console.log('');

  console.log('Copertura');
  console.log('-'.repeat(larghezza));
  console.log('  parametri con fonte      ' + conteggi.parametri);
  console.log('  fonti controllate        ' + conteggi.fonti);
  for (const stato of STATI_VERIFICA) {
    console.log('    ' + stato.padEnd(50) + String(conteggi.per_stato[stato]).padStart(4));
  }
  console.log('  valori dichiarati assenti ' + conteggi.valori_nulli);
  console.log('  indirizzi costruiti       ' + conteggi.url_costruiti);
  console.log('  parametri senza indirizzo ' + conteggi.url_assenti);
  console.log('');

  if (errori.length) {
    console.log('Errori bloccanti (' + errori.length + ')');
    console.log('-'.repeat(larghezza));
    errori.forEach((e) => console.log(riga(e)));
    console.log('');
  }

  if (avvisi.length) {
    console.log('Avvisi (' + avvisi.length + ')');
    console.log('-'.repeat(larghezza));
    stampaRaggruppati(avvisi);
  }

  console.log('='.repeat(larghezza));
  console.log('Errori bloccanti: ' + errori.length + '    Avvisi: ' + avvisi.length);
  if (errori.length === 0) {
    console.log('Esito: rulebook valido. Gli avvisi elencano i buchi dichiarati,');
    console.log('che restano tali per scelta: un buco dichiarato vale più di un numero plausibile.');
  } else {
    console.log('Esito: rulebook non valido.');
  }
  console.log('='.repeat(larghezza));
}

/* ---------------------------------------------------------------- *
 * Esecuzione                                                       *
 * ---------------------------------------------------------------- */

function principale() {
  const documenti = carica();
  for (const anno of ANNI) {
    if (documenti[anno]) controllaAnno(documenti[anno], anno);
  }
  controllaCoerenzaStrutturale(documenti);
  stampaRapporto(documenti);
  process.exit(errori.length > 0 ? 1 : 0);
}

principale();
