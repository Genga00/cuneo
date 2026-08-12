#!/usr/bin/env node
'use strict';

/*
 * Curva delle aliquote: quanto pesa il prelievo, e quanto pesa il prossimo
 * euro.
 *
 * Due numeri diversi che quasi tutti confondono. L'aliquota effettiva dice
 * quanta parte della RAL non arriva in tasca. L'aliquota marginale dice
 * quanta parte del prossimo aumento non arriverà in tasca. La seconda è
 * quella che conta in una trattativa, ed è quella che nessun calcolatore
 * mostra, perché richiede di interrogare il motore due volte e di sapere
 * spiegare la differenza.
 *
 * Come è misurata la marginale, e perché così. Non come derivata, ma come
 * quello che succede davvero: si prende la RAL, si aggiunge il passo, si
 * richiama il motore, si guarda quanto del passo è arrivato nel netto. È
 * la stessa domanda che si fa un lavoratore davanti a un aumento, e non
 * richiede di credere a un limite che il motore non ha: il netto è una
 * funzione a gradini di centesimi, e una derivata puntuale su una funzione
 * a gradini è una finzione. Il passo è dichiarato nell'output, perché una
 * marginale senza il suo passo non vuol dire niente.
 *
 * La parte che vale davvero: la scomposizione. Il netto è
 *
 *   netto = RAL − contributi − IRPEF netta − addizionali + importi aggiunti
 *
 * quindi, fra due RAL, la parte dell'aumento che non arriva in tasca è
 * esattamente la somma di quanto sono cresciute quelle voci. La marginale
 * si scompone in cinque addendi che tornano al totale per costruzione, e
 * ognuno porta il nome del punto della catena da cui viene. Dove un
 * istituto si sta spegnendo poco alla volta, il suo pezzo di marginale si
 * legge come una voce a sé, con la sua norma accanto.
 *
 * Le zone «un aumento rende meno del previsto» non sono un giudizio. Sono
 * i tratti in cui una parte della marginale non viene dagli scaglioni e
 * dai contributi, ma da un istituto che si ritira mentre il reddito sale.
 * Lì l'aliquota vera è più alta di quella scritta nella tabella
 * dell'IRPEF, e il modulo dice di quanto e per colpa di quale voce.
 *
 * Vincoli. V1: nessun numero di origine normativa, nessun anno, nessun
 * nome di istituto. Le costanti sono strutturali e commentate una per una.
 * V5: funzione pura, nessun DOM, nessuna formattazione, nessuna stampa.
 * V6-V7: ogni voce che entra nella marginale porta la sua fonte e il suo
 * stato di verifica, letti dall'audit trail del motore.
 */

const { calcola } = require('./motore.js');
const { costruisciMappaMonotona } = require('./inversa.js');
const { ETICHETTA_PUNTO } = require('./etichette.js');

/* ------------------------------------------------------------------ *
 * Costanti strutturali                                               *
 * ------------------------------------------------------------------ */

// Estremo superiore di default del disegno. Non è un limite del motore,
// che regge l'intero dominio: è la finestra in cui la curva si legge, e
// oltre la quale l'andamento è piatto e non ha più niente da mostrare.
const RAL_MAX_DEFAULT = 150000;

// Distanza fra due punti campionati. Con questo passo la curva ha qualche
// centinaio di punti su tutta la finestra, che è più di quanti pixel abbia
// in larghezza il disegno.
const PASSO_DEFAULT = 250;

// Il passo su cui si misura la marginale: cento euro di aumento lordo. È
// l'unità in cui la domanda ha senso per chi la fa, e sta sotto la
// larghezza di qualunque banda dichiarata nei rulebook, quindi non
// scavalca una fascia intera.
const PASSO_MARGINALE_DEFAULT = 100;

// Sotto questa quota di marginale, il contributo di un istituto è rumore
// di arrotondamento del motore e non un ritiro in corso. Un centesimo di
// euro su cento è un punto percentuale su diecimila.
const QUOTA_ISTITUTI_MINIMA = 0.005;

// Una marginale oltre questa soglia non è più una aliquota: è un gradino
// che il campionamento ha attraversato. Il modulo la dichiara come salto
// invece di disegnarla come pendenza.
const MARGINALE_MASSIMA_PLAUSIBILE = 1;

/* ------------------------------------------------------------------ *
 * Lettura del risultato del motore                                    *
 * ------------------------------------------------------------------ */

function inputConRAL(inputTemplate, RAL) {
  return Object.assign({}, inputTemplate, { annual_gross_pay_RAL: RAL });
}

// Le cinque grandezze che compongono il netto, lette dal risultato del
// motore così come sono. La somma con i segni dichiarati qui è il netto:
// è questa identità che rende esatta la scomposizione della marginale.
function grandezze(motore) {
  const detrazioni = motore.gross_tax - motore.net_irpef_due;
  return {
    contributi: motore.employee_contributions.value,
    irpef_lorda: motore.gross_tax,
    detrazioni,
    addizionali: motore.local_surtaxes.total,
    aggiunte: motore.net_additions.total,
  };
}

// Il segno con cui ogni grandezza entra nel prelievo. Le detrazioni e gli
// importi aggiunti al netto lo riducono, quindi entrano in negativo.
const SEGNO = { contributi: 1, irpef_lorda: 1, detrazioni: -1, addizionali: 1, aggiunte: -1 };

const COMPONENTI = ['contributi', 'irpef_lorda', 'detrazioni', 'addizionali', 'aggiunte'];

const ETICHETTA_COMPONENTE = {
  contributi: ETICHETTA_PUNTO.employee_contributions,
  irpef_lorda: ETICHETTA_PUNTO.gross_tax,
  detrazioni: ETICHETTA_PUNTO.tax_credits,
  addizionali: ETICHETTA_PUNTO.local_surtaxes,
  aggiunte: ETICHETTA_PUNTO.net_additions,
};

// Gli istituti che il motore ha applicato, con il loro valore e la loro
// fonte. Servono ad attribuire a una voce precisa il pezzo di marginale
// che non viene dalla struttura della catena.
function istitutiApplicati(motore) {
  const mappa = {};
  for (const punto of motore.chain) {
    for (const trail of punto.institutes) {
      mappa[trail.key] = {
        chiave: trail.key,
        etichetta: trail.label,
        hook: trail.chain_hook,
        applicato: trail.applied,
        valore: trail.value,
        direzione: trail.direction,
        source: trail.source || trail.active_source || null,
      };
    }
  }
  return mappa;
}

function misura(rulebook, inputTemplate, RAL) {
  const motore = calcola(rulebook, inputConRAL(inputTemplate, RAL));
  return {
    ral: RAL,
    netto: motore.net_annual,
    grandezze: grandezze(motore),
    istituti: istitutiApplicati(motore),
    motore,
  };
}

/* ------------------------------------------------------------------ *
 * Scomposizione della marginale fra due punti                         *
 * ------------------------------------------------------------------ */

/*
 * Fra `a` e `b`, quanta parte dell'aumento lordo non è arrivata nel netto,
 * e da dove viene quella parte.
 *
 * Il totale è esatto: `netto = RAL − contributi − IRPEF netta −
 * addizionali + aggiunte`, quindi la somma dei cinque addendi è la
 * marginale, senza residui da giustificare. Il residuo si calcola lo
 * stesso e viaggia nell'output: se un giorno il motore cambiasse quella
 * identità, questo numero smetterebbe di essere zero e lo si vedrebbe
 * subito invece di scoprirlo per caso.
 */
function scomponi(a, b) {
  const passo = b.ral - a.ral;
  const marginale = passo === 0 ? null : 1 - (b.netto - a.netto) / passo;

  const componenti = {};
  for (const nome of COMPONENTI) {
    const delta = b.grandezze[nome] - a.grandezze[nome];
    componenti[nome] = {
      nome,
      etichetta: ETICHETTA_COMPONENTE[nome],
      delta_euro: delta * SEGNO[nome],
      quota: passo === 0 ? null : (delta * SEGNO[nome]) / passo,
    };
  }

  const somma = COMPONENTI.reduce((tot, nome) => tot + componenti[nome].quota, 0);

  // Gli istituti che hanno cambiato valore fra i due punti, con quanto
  // hanno sottratto al netto. Un istituto che si ritira mentre il reddito
  // sale toglie euro al netto senza che nessuna aliquota sia cambiata: è
  // l'aliquota implicita che la tabella dell'IRPEF non contiene.
  const istituti = [];
  for (const chiave of Object.keys(b.istituti)) {
    const prima = a.istituti[chiave];
    const dopo = b.istituti[chiave];
    if (!prima) continue;
    const valorePrima = prima.applicato ? prima.valore : 0;
    const valoreDopo = dopo.applicato ? dopo.valore : 0;
    if (valorePrima === valoreDopo) continue;

    // Un istituto che riduce il prelievo (una detrazione, un importo
    // aggiunto al netto) pesa sulla marginale quando cala. Uno che lo
    // aumenta pesa quando cresce. La direzione la dichiara il rulebook.
    const versoNetto = dopo.direzione === 'decrease' ? -1 : 1;
    const effettoSulNetto = (valoreDopo - valorePrima) * versoNetto;
    istituti.push({
      chiave,
      etichetta: dopo.etichetta,
      hook: dopo.hook,
      etichetta_punto: ETICHETTA_PUNTO[dopo.hook] || dopo.hook,
      valore_prima: valorePrima,
      valore_dopo: valoreDopo,
      effetto_sul_netto: effettoSulNetto,
      quota: passo === 0 ? null : -effettoSulNetto / passo,
      source: dopo.source || prima.source || null,
      verification: (dopo.source || prima.source || {}).verification || null,
    });
  }

  istituti.sort((x, y) => y.quota - x.quota);
  const quotaIstituti = istituti.reduce((tot, i) => tot + Math.max(0, i.quota), 0);

  return {
    passo,
    marginale,
    componenti,
    istituti,
    quota_istituti: quotaIstituti,
    residuo: marginale == null ? null : marginale - somma,
  };
}

/* ------------------------------------------------------------------ *
 * Curva                                                               *
 * ------------------------------------------------------------------ */

/*
 * Costruisce la curva delle due aliquote sul dominio della RAL.
 *
 * `options`: `ralMax` (finestra del disegno), `passo` (distanza fra i
 * punti campionati), `passoMarginale` (l'aumento lordo su cui si misura la
 * marginale), `ralInteresse` (una RAL da campionare comunque, tipicamente
 * quella che l'utente ha appena inserito, così il punto sul disegno è il
 * suo e non il campione più vicino).
 */
function curvaAliquote(rulebook, inputTemplate, options = {}) {
  const ralMax = options.ralMax != null ? options.ralMax : RAL_MAX_DEFAULT;
  const passo = options.passo != null ? options.passo : PASSO_DEFAULT;
  const passoMarginale = options.passoMarginale != null ? options.passoMarginale : PASSO_MARGINALE_DEFAULT;

  const ascisse = [];
  for (let ral = 0; ral <= ralMax; ral += passo) ascisse.push(ral);
  if (ascisse[ascisse.length - 1] !== ralMax) ascisse.push(ralMax);
  if (options.ralInteresse != null && options.ralInteresse >= 0 && options.ralInteresse <= ralMax) {
    if (ascisse.indexOf(options.ralInteresse) === -1) {
      ascisse.push(options.ralInteresse);
      ascisse.sort((a, b) => a - b);
    }
  }

  // La mappa a tratti dell'inversa è la sola fonte completa sulla posizione
  // dei gradini. Il chiamante che ne ha già una per lo stesso anno e lo
  // stesso profilo la passa e non si paga la scansione una seconda volta.
  const netMap = options.netMap || costruisciMappaMonotona(rulebook, inputTemplate, { ralMax });
  const salti = trovaSalti(rulebook, inputTemplate, netMap, ralMax);

  const punti = [];
  let valutazioni = 0;

  for (const ral of ascisse) {
    // Se dentro i cento euro di aumento cade un gradino, la marginale
    // misurata lì dentro sarebbe il gradino diviso per il passo, cioè un
    // numero senza significato. La finestra si accorcia e si ferma un euro
    // prima della soglia: quello che si legge diventa la pendenza vera del
    // tratto, e l'aumento che scavalca la soglia lo racconta il gradino,
    // che ha una voce tutta sua.
    const gradino = salti.find((s) => s.ral_prima >= ral && s.ral_prima < ral + passoMarginale) || null;
    const finestra = gradino ? gradino.ral_prima - ral : passoMarginale;

    const qui = misura(rulebook, inputTemplate, ral);
    valutazioni += 1;

    let scomposizione = null;
    if (finestra > 0) {
      const oltre = misura(rulebook, inputTemplate, ral + finestra);
      valutazioni += 1;
      scomposizione = scomponi(qui, oltre);
    }

    const prelievo = ral - qui.netto;
    const marginale = scomposizione ? scomposizione.marginale : null;
    const fuoriScala = marginale == null || marginale > MARGINALE_MASSIMA_PLAUSIBILE || marginale < 0;

    punti.push({
      ral,
      netto: qui.netto,
      prelievo,
      // A RAL zero non c'è niente da dividere: l'aliquota effettiva non
      // esiste, e dichiararla zero sarebbe un numero inventato.
      aliquota_effettiva: ral === 0 ? null : prelievo / ral,
      aliquota_marginale: fuoriScala ? null : marginale,
      finestra_marginale: finestra,
      // Vero quando il punto sta a ridosso di una soglia: la marginale qui
      // sopra vale per un aumento che non la scavalca, e chi legge deve
      // saperlo.
      soglia_vicina: gradino ? { ral: gradino.ral_prima, delta_netto: gradino.delta_netto } : null,
      componenti: scomposizione ? scomposizione.componenti : null,
      istituti_in_ritiro: scomposizione ? scomposizione.istituti.filter((i) => i.quota > QUOTA_ISTITUTI_MINIMA) : [],
      quota_istituti: scomposizione ? scomposizione.quota_istituti : 0,
      residuo: scomposizione ? scomposizione.residuo : null,
      attraversa_un_salto: fuoriScala,
    });
  }

  const zone = trovaZone(punti);

  let marginaleMassima = null;
  let effettivaMassima = null;
  for (const p of punti) {
    if (!p.attraversa_un_salto && p.aliquota_marginale != null && (marginaleMassima == null || p.aliquota_marginale > marginaleMassima.valore)) {
      marginaleMassima = { ral: p.ral, valore: p.aliquota_marginale };
    }
    if (p.aliquota_effettiva != null && (effettivaMassima == null || p.aliquota_effettiva > effettivaMassima.valore)) {
      effettivaMassima = { ral: p.ral, valore: p.aliquota_effettiva };
    }
  }

  return {
    tax_year: rulebook.tax_year,
    ral_min: 0,
    ral_max: ralMax,
    passo,
    passo_marginale: passoMarginale,
    punti,
    salti,
    zone,
    marginale_massima: marginaleMassima,
    effettiva_massima: effettivaMassima,
    valutazioni,
    nota_metodo:
      'L\'aliquota effettiva è la parte di RAL che non arriva nel netto. La marginale è la parte che non arriva nel netto del prossimo aumento lordo, misurata aumentando davvero la RAL del passo dichiarato e richiamando il motore. La somma delle cinque componenti torna alla marginale per costruzione, perché il netto è la RAL meno quelle voci.',
  };
}

/*
 * I gradini: i punti in cui il netto scende, o sale più del lordo che lo
 * alimenta. Un netto che scende quando il lordo sale è la cosa più
 * controintuitiva che questo motore produca, e va mostrata con la RAL
 * esatta a cui capita, non con una zona sfumata.
 *
 * Vengono dalla mappa a tratti dell'inversa, che percorre il dominio a un
 * euro e chiude un tratto ogni volta che il netto fa qualcosa che la
 * pendenza non spiega. I confini dei suoi tratti sono le posizioni esatte
 * dei gradini, e questo modulo le legge invece di cercarle di nuovo.
 *
 * Un rilevatore proprio, che guardasse solo i punti campionati, sarebbe
 * incompleto e in modo silenzioso: a RAL 16.518 il netto scende di 129
 * euro, ma dentro un intervallo di campionamento largo 250 la salita
 * ordinaria copre la discesa e il totale resta positivo. Il gradino
 * sparirebbe dal disegno senza che niente lo segnali. Per questo la mappa
 * è un ingresso di questa funzione e non una comodità: se il chiamante non
 * la passa, il modulo se la costruisce.
 */
function trovaSalti(rulebook, inputTemplate, netMap, ralMax) {
  const salti = [];
  const segmenti = netMap.segments;
  for (let i = 1; i < segmenti.length; i++) {
    const prima = segmenti[i - 1];
    const dopo = segmenti[i];
    if (prima.ralHigh > ralMax) break;
    salti.push(descriviSalto(rulebook, inputTemplate, prima.ralHigh, dopo.ralLow));
  }
  return salti;
}

// Un gradino raccontato per intero: le due RAL che lo delimitano, i due
// netti, e gli istituti che hanno cambiato stato nel mezzo, con la norma.
function descriviSalto(rulebook, inputTemplate, ralPrima, ralDopo) {
  const a = misura(rulebook, inputTemplate, ralPrima);
  const b = misura(rulebook, inputTemplate, ralDopo);
  const scomposizione = scomponi(a, b);
  return {
    ral_prima: ralPrima,
    ral_dopo: ralDopo,
    netto_prima: a.netto,
    netto_dopo: b.netto,
    delta_netto: b.netto - a.netto,
    delta_ral: ralDopo - ralPrima,
    // Un gradino verso il basso è quello che sorprende: più lordo, meno
    // netto. Uno verso l'alto lascia scoperti dei netti che nessuna RAL
    // produce, ed è il buco che l'inversa dichiara irraggiungibile.
    verso: b.netto < a.netto ? 'in giù' : 'in su',
    istituti: scomposizione.istituti,
    componenti: scomposizione.componenti,
  };
}

/*
 * Le zone in cui un aumento rende meno del previsto.
 *
 * Non è un giudizio e non è una soglia scelta a occhio: è il tratto in cui
 * una parte della marginale non viene dagli scaglioni e dai contributi, ma
 * da un istituto che si ritira mentre il reddito sale. Lì l'aliquota vera
 * è più alta di quella scritta nella tabella dell'IRPEF, e il tratto si
 * chiude quando l'istituto ha finito di ritirarsi.
 */
function trovaZone(punti) {
  const zone = [];
  let corrente = null;

  for (const p of punti) {
    const dentro = !p.attraversa_un_salto && p.quota_istituti > QUOTA_ISTITUTI_MINIMA;
    if (dentro) {
      if (!corrente) corrente = { da: p.ral, a: p.ral, punti: [] };
      corrente.a = p.ral;
      corrente.punti.push(p);
      continue;
    }
    if (corrente) {
      zone.push(chiudiZona(corrente));
      corrente = null;
    }
  }
  if (corrente) zone.push(chiudiZona(corrente));

  return zone;
}

function chiudiZona(zona) {
  const marginali = zona.punti.map((p) => p.aliquota_marginale).filter((m) => m != null);
  const quote = zona.punti.map((p) => p.quota_istituti);

  // Gli istituti responsabili della zona, sommando quanto ciascuno pesa in
  // ogni punto e tenendo la fonte che il motore ha già allegato.
  const perIstituto = {};
  for (const p of zona.punti) {
    for (const i of p.istituti_in_ritiro) {
      if (!perIstituto[i.chiave]) {
        perIstituto[i.chiave] = {
          chiave: i.chiave,
          etichetta: i.etichetta,
          etichetta_punto: i.etichetta_punto,
          quota_massima: 0,
          source: i.source,
          verification: i.verification,
        };
      }
      perIstituto[i.chiave].quota_massima = Math.max(perIstituto[i.chiave].quota_massima, i.quota);
    }
  }

  const istituti = Object.values(perIstituto).sort((a, b) => b.quota_massima - a.quota_massima);

  return {
    da: zona.da,
    a: zona.a,
    marginale_minima: marginali.length ? Math.min(...marginali) : null,
    marginale_massima: marginali.length ? Math.max(...marginali) : null,
    quota_istituti_massima: Math.max(...quote),
    istituti,
    spiegazione:
      istituti.length === 0
        ? 'In questo tratto la marginale supera la somma di contributi e scaglione senza che un istituto dichiarato lo spieghi.'
        : `In questo tratto la marginale è più alta di quella di scaglione, perché ${istituti.length === 1 ? 'un istituto si ritira' : 'più istituti si ritirano'} mentre il reddito sale.`,
  };
}

module.exports = { curvaAliquote, scomponi, trovaZone };
