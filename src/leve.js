#!/usr/bin/env node
'use strict';

/*
 * Leve a fiscalità agevolata: mostra e spiega, senza calcolare.
 *
 * La domanda della vista Trattativa è: a parità di costo per l'azienda, come
 * si dà più netto al lavoratore. La risposta passa dalle componenti che il
 * fisco tratta in modo agevolato, e il rulebook le dichiara tutte con le loro
 * soglie e le loro fonti. Questo modulo le porta a schermo. Non ne calcola
 * l'effetto, e la decisione D-D del mandato prevedeva esattamente questa
 * possibilità.
 *
 * Perché non calcola, detto per intero. Non perché manchino le norme: il
 * rulebook ha le soglie, le aliquote e gli estremi degli atti. Per due
 * ragioni diverse, e nessuna delle due è una scorciatoia.
 *
 * La prima è il caso. Il `case_profile` assume nessun fringe benefit e
 * nessuna somma esclusa dall'imponibile fiscale. Accendere una leva significa
 * cambiare il caso che il motore calcola, non affinare il calcolo di questo.
 * L'assunzione è dichiarata nel rulebook e visibile nel registro.
 *
 * La seconda è il dato che manca all'ingresso. Quasi ogni leva ha più di una
 * soglia o più di una aliquota, e scegliere fra loro richiede un fatto che
 * questa pagina non chiede: quante soglie ci sono lo dice il rulebook, e il
 * modulo lo legge invece di affermarlo. Un motore che scegliesse da solo la
 * risposta mancante produrrebbe un numero verosimile e non verificabile, che
 * è la cosa che questo progetto rifiuta con più insistenza.
 *
 * Gli ostacoli di ogni leva sono derivati dai dati, mai decisi qui. Una
 * soglia senza valore, una scelta fra più valori, una condizione da
 * verificare, una leva che il rulebook non dichiara attiva: sono quattro
 * letture meccaniche del nodo, e il banco di prova le ricalcola per conto suo.
 *
 * Vincoli. V1: nessun numero di origine normativa, nessun anno, nessun nome
 * di istituto. I numeri che escono da qui sono quelli del rulebook, passati
 * senza toccarli, e il banco verifica che non ce ne sia nemmeno uno di nuovo.
 * V5: funzione pura, nessun DOM, nessuna formattazione. V7: ogni soglia e
 * ogni aliquota portano la propria fonte con il suo stato di verifica.
 */

const { ETICHETTA_PUNTO } = require('./etichette.js');

/* ------------------------------------------------------------------ *
 * Vocabolario dello schema                                            *
 * ------------------------------------------------------------------ */

// I modi in cui una leva sta fuori dal reddito. La differenza fra questi non
// è un dettaglio: con lo scalino secco, superata la soglia, tutto l'importo
// torna a fare reddito, mentre con la franchigia torna solo l'eccedenza.
// Sono le parole dello schema del rulebook, tradotte in un posto solo.
const ETICHETTA_MODO = {
  cliff: 'soglia a scalino secco: superata la soglia, l\'intero importo torna a fare reddito',
  franchise: 'franchigia: sopra la soglia fa reddito solo l\'eccedenza',
  full_exclusion: 'esclusione piena dal reddito, senza tetto quantitativo',
  substitute_tax: 'imposta sostitutiva al posto dell\'IRPEF, entro un tetto',
  deduction: 'deduzione dal reddito complessivo, entro un plafond',
  flat_rate_valuation: 'valore convenzionale forfetario al posto del costo reale',
};

const ETICHETTA_PERIODO = {
  annual: 'per anno',
  daily: 'per giorno',
};

// Le condizioni che dicono dove una leva morderebbe la catena. Sono le due
// sole del vocabolario dello schema che nominano una base di calcolo, e ogni
// altra condizione del rulebook è un requisito da verificare sul caso.
const CONDIZIONE_SULLA_BASE = {
  affects_contribution_base: 'employee_contributions',
  affects_tax_base: 'taxable_income',
};

/* ------------------------------------------------------------------ *
 * Lettura di un nodo                                                  *
 * ------------------------------------------------------------------ */

function informazioneFonte(source) {
  if (!source) return null;
  return { reference: source.reference, verification: source.verification, url: source.url, url_origin: source.url_origin, note: source.note };
}

function valoreDichiarato(nodo) {
  return nodo && typeof nodo === 'object' && 'value' in nodo ? nodo.value : null;
}

// Le voci numeriche di una leva: soglie e aliquote hanno la stessa forma nel
// rulebook, quindi si leggono con la stessa funzione.
function vociNumeriche(gruppo) {
  if (!gruppo) return [];
  return Object.entries(gruppo).map(([nome, nodo]) => ({
    nome,
    valore: valoreDichiarato(nodo),
    source: informazioneFonte(nodo ? nodo.source : null),
  }));
}

function condizioni(leva) {
  if (!leva.conditions) return [];
  return Object.entries(leva.conditions).map(([nome, nodo]) => ({
    nome,
    valore: valoreDichiarato(nodo),
    sulla_base: Object.prototype.hasOwnProperty.call(CONDIZIONE_SULLA_BASE, nome),
    source: informazioneFonte(nodo ? nodo.source : null),
  }));
}

// I punti della catena che la leva toccherebbe, letti dalle condizioni che
// nominano una base di calcolo. Una leva esclusa da entrambe le basi non
// tocca nessuno dei sei punti, ed è una risposta, non un buco.
function puntiToccati(leva) {
  const punti = [];
  for (const [nome, hook] of Object.entries(CONDIZIONE_SULLA_BASE)) {
    const nodo = leva.conditions ? leva.conditions[nome] : null;
    if (valoreDichiarato(nodo) === true) punti.push({ punto: hook, etichetta: ETICHETTA_PUNTO[hook], condizione: nome });
  }
  return punti;
}

/* ------------------------------------------------------------------ *
 * Ostacoli: perché questa leva non si calcola                         *
 * ------------------------------------------------------------------ */

/*
 * Quattro letture meccaniche del nodo, nessun giudizio. Il motivo per cui una
 * leva resta ferma deve venire dai dati, altrimenti è un'opinione scritta nel
 * codice e chi legge non ha modo di controllarla.
 */
function ostacoli(leva, soglie, aliquote, requisiti) {
  const elenco = [];

  if (valoreDichiarato(leva.active) !== true) {
    elenco.push({
      tipo: 'non_dichiarata_attiva',
      spiegazione: 'Il rulebook non dichiara questa leva attiva per questo anno d\'imposta.',
      voci: [],
    });
  }

  const senzaValore = soglie.concat(aliquote).filter((voce) => voce.valore == null);
  if (senzaValore.length > 0) {
    elenco.push({
      tipo: 'parametro_senza_valore',
      spiegazione: 'Il rulebook dichiara il parametro e non il suo valore. Un buco dichiarato resta un buco: qui non si ragiona per analogia.',
      voci: senzaValore.map((voce) => voce.nome),
    });
  }

  // Soglie e aliquote si contano separate. Una leva con una soglia e una
  // aliquota le applica tutte e due, e metterle nello stesso conto direbbe
  // che sono alternative quando non lo sono.
  for (const [gruppo, voci] of [['soglia', soglie], ['aliquota', aliquote]]) {
    const conValore = voci.filter((voce) => voce.valore != null);
    if (conValore.length > 1) {
      elenco.push({
        tipo: 'piu_valori_dichiarati',
        spiegazione: `Il rulebook dichiara più di una ${gruppo} per questa leva. Quale si applica dipende da un fatto che il caso modellato non dichiara.`,
        voci: conValore.map((voce) => voce.nome),
      });
    }
  }

  const daVerificare = requisiti.filter((voce) => !voce.sulla_base && voce.valore === true);
  if (daVerificare.length > 0) {
    elenco.push({
      tipo: 'requisito_da_verificare',
      spiegazione: 'La leva vale solo se il caso soddisfa questi requisiti, e il caso non li dichiara.',
      voci: daVerificare.map((voce) => voce.nome),
    });
  }

  return elenco;
}

/* ------------------------------------------------------------------ *
 * Aggancio alla catena                                                *
 * ------------------------------------------------------------------ */

/*
 * Il motore esegue gli istituti agganciati ai sei punti della catena. Una
 * leva entrerebbe nel calcolo solo se un istituto la nominasse fra le proprie
 * grandezze. Nessuno lo fa, e questa funzione lo verifica sul rulebook invece
 * di darlo per scontato: il giorno in cui qualcuno aggancia una leva, il
 * modulo se ne accorge da solo e lo dichiara.
 */
function agganciAllaCatena(rulebook) {
  const chiavi = Object.keys(rulebook.benefit_levers);
  const riferimenti = [];
  for (const [chiave, istituto] of Object.entries(rulebook.institutes)) {
    for (const variabile of [istituto.input_variable, istituto.target_variable]) {
      if (variabile && chiavi.indexOf(variabile) !== -1) riferimenti.push({ istituto: chiave, variabile });
    }
  }
  return riferimenti;
}

/* ------------------------------------------------------------------ *
 * Registro delle leve                                                 *
 * ------------------------------------------------------------------ */

const NOTA_DI_METODO =
  'Il rulebook dichiara queste leve con le loro soglie, le loro aliquote e gli estremi degli atti che le fissano. ' +
  'Questa vista le mostra e non ne calcola l\'effetto, per due ragioni. La prima è il caso: il profilo modellato assume ' +
  'nessun fringe benefit e nessuna somma esclusa dall\'imponibile fiscale, quindi accendere una leva vorrebbe dire cambiare ' +
  'il caso invece di affinare il calcolo. La seconda è il dato che manca all\'ingresso: ogni leva qui sotto porta l\'elenco ' +
  'di quello che servirebbe sapere per metterci un numero. Un motore che scegliesse da solo la risposta mancante ' +
  'produrrebbe un valore verosimile e non verificabile.';

function levaInRegistro(chiave, leva) {
  const soglie = vociNumeriche(leva.thresholds);
  const aliquote = vociNumeriche(leva.rates);
  const requisiti = condizioni(leva);
  const modo = valoreDichiarato(leva.exemption_style);
  const periodo = valoreDichiarato(leva.period);

  return {
    chiave,
    etichetta: leva.label,
    attiva: valoreDichiarato(leva.active),
    modo,
    modo_etichetta: modo ? ETICHETTA_MODO[modo] || modo : null,
    periodo,
    periodo_etichetta: periodo ? ETICHETTA_PERIODO[periodo] || periodo : null,
    regime: valoreDichiarato(leva.regime_in_force),
    punti: puntiToccati(leva),
    soglie,
    aliquote,
    condizioni: requisiti,
    ostacoli: ostacoli(leva, soglie, aliquote, requisiti),
    nota: leva.note || null,
    source: informazioneFonte(leva.active ? leva.active.source : null),
  };
}

/*
 * rulebook: uno degli anni. Restituisce il registro delle leve dichiarate,
 * con il motivo per cui nessuna entra nel calcolo. Il campo `disponibile`
 * resta il nome con cui `viste.js` dichiarava questo posto fin dalla Fase 3,
 * e diventa vero solo se un istituto aggancia una leva alla catena.
 */
function leveFiscalitaAgevolata(rulebook) {
  const agganci = agganciAllaCatena(rulebook);
  const leve = Object.entries(rulebook.benefit_levers).map(([chiave, leva]) => levaInRegistro(chiave, leva));

  const conteggi = {
    totale: leve.length,
    attive: leve.filter((voce) => voce.attiva === true).length,
    con_ostacoli: leve.filter((voce) => voce.ostacoli.length > 0).length,
    parametri_senza_valore: leve.reduce(
      (somma, voce) => somma + voce.soglie.concat(voce.aliquote).filter((n) => n.valore == null).length,
      0
    ),
  };

  return {
    tax_year: rulebook.tax_year,
    disponibile: agganci.length > 0,
    nota: NOTA_DI_METODO,
    aggancio: {
      istituti_che_nominano_una_leva: agganci,
      catena: rulebook.chain,
    },
    leve,
    conteggi,
  };
}

module.exports = { leveFiscalitaAgevolata, ETICHETTA_MODO };
