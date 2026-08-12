#!/usr/bin/env node
'use strict';

/*
 * Risalita dal netto lavoratore al costo per l'azienda.
 *
 * Il rulebook non pubblica un'aliquota datoriale unica per il commercio:
 * `employer_contributions.total_employer_rate` e `employer_contributions.inail.rate`
 * sono default dichiarati, verificati sulla fonte primaria per un profilo di
 * riferimento preciso (azienda del commercio e terziario, CCNL Terziario
 * Distribuzione e Servizi Confcommercio, più di quindici dipendenti, CUAF
 * intera, soggetta a CIGS, categoria impiegatizia per malattia e maternità:
 * vedi la nota su `total_employer_rate` in rulebook/2026.json). Fuori da
 * quel profilo il numero non vale. Per questo il modulo li tratta come
 * parametri configurabili: il chiamante può passarli, e in ogni caso il
 * risultato dichiara se il valore usato è il default del rulebook o
 * un'imposizione del chiamante (vincolo V3 precisato).
 *
 * Il modulo non ricalcola la parte lavoratore. Chiama `calcola` del motore
 * e ne riusa i risultati (contributi trattenuti, base contributiva già
 * ridotta dal massimale, IRPEF netta, addizionali, netto) per costruire la
 * scomposizione del cuneo. Zero numeri di origine normativa nel codice
 * (V1), zero dipendenze (V4), funzione pura (V5).
 *
 * Il massimale e l'aliquota aggregata.
 * Fino alla Fase 7 questo modulo applicava il massimale della base
 * contributiva all'intera aliquota datoriale aggregata, all'INAIL e al
 * contributo aggiuntivo TFR. Era sbagliato: il massimale è il massimale
 * della base contributiva e pensionabile, quindi si ferma alla quota IVS,
 * mentre NASpI, CUAF, malattia, maternità, Fondo di Garanzia, CIGS, il
 * contributo art. 25 L. 845/1978, il contributo aggiuntivo TFR e il premio
 * INAIL restano dovuti su tutta la retribuzione. L'effetto era visibile
 * come un moltiplicatore del costo azienda che sopra la soglia crollava da
 * 1,3048 a 1,1491. Quali componenti il massimale tocchi lo dichiara il
 * rulebook in `employer_contributions.ceiling_applies_to_components`, e il
 * codice si limita a sommarne le aliquote: nessun numero e nessun nome di
 * istituto entra qui. Sotto il massimale la ripartizione non cambia un
 * centesimo di nessun risultato precedente, per costruzione della formula.
 */

const { calcola, roundToStep } = require('./motore.js');

/* ------------------------------------------------------------------ *
 * Fonte e parametri configurabili                                    *
 * ------------------------------------------------------------------ */

// Stessa forma usata da src/motore.js per l'audit trail (V6/V7).
function sourceInfo(source) {
  if (!source) return null;
  return { reference: source.reference, verification: source.verification, url: source.url, url_origin: source.url_origin, note: source.note };
}

// Un parametro configurabile con default dichiarato: se il chiamante passa
// un valore, il risultato dichiara che è stato imposto dal chiamante e non
// porta lo stato di verifica del rulebook, perché quello stato descrive il
// default, non il valore scelto da chi chiama. Se il chiamante non passa
// nulla, si usa il default del rulebook con la sua fonte e il suo stato di
// verifica. Se il rulebook non ha un valore e il chiamante non lo fornisce,
// il parametro resta assente e dichiarato: non si inventa (V3 precisato).
function resolveConfigurableParam(rulebookNode, overrideValue, parameterKey) {
  if (overrideValue != null) {
    return {
      parameter: parameterKey,
      value: overrideValue,
      origin: 'valore imposto dal chiamante',
      verification: 'imposto dal chiamante: non è un default del rulebook, questo modulo non ne verifica la fonte',
      source: null,
      rulebook_default: rulebookNode ? rulebookNode.value : null,
    };
  }
  const value = rulebookNode ? rulebookNode.value : null;
  return {
    parameter: parameterKey,
    value,
    origin: value == null ? 'nessun default nel rulebook e nessun valore dal chiamante' : 'default del rulebook',
    verification: rulebookNode ? rulebookNode.source.verification : 'non confermato',
    source: sourceInfo(rulebookNode ? rulebookNode.source : null),
  };
}

// Un parametro del rulebook che questo modulo legge ma non applica al
// costo, per non contarlo due volte o perché il caso non lo prevede.
// Stessa idea di `unappliedParameterNode` in src/motore.js: un dato
// presente, dichiarato con il perché resta fuori.
function notAppliedNode(rulebookNode, parameter, reason) {
  return { parameter, value: rulebookNode.value, applied: false, reason, source: sourceInfo(rulebookNode.source) };
}

/* ------------------------------------------------------------------ *
 * Ripartizione dell'aggregato rispetto al massimale                  *
 * ------------------------------------------------------------------ */

// Ripulisce il residuo binario di una differenza fra aliquote. Non è un
// arrotondamento di importi: quello lo fa `round` con il passo del
// rulebook. Sei decimali bastano per aliquote scritte a quattro.
function aliquotaPulita(value) {
  return Math.round(value * 1e6) / 1e6;
}

// Il massimale è il massimale della base contributiva e pensionabile:
// non tocca l'intera aliquota datoriale aggregata, ma solo le componenti
// che il rulebook elenca in `ceiling_applies_to_components`. Questo modulo
// legge quei nomi, somma le aliquote corrispondenti e non sa quali siano:
// se domani il massimale coprisse un'altra voce, cambia il rulebook e non
// il codice (V1).
//
// Restituisce null quando la regola non è dichiarata o non è applicabile,
// e in quel caso il chiamante torna al comportamento senza ripartizione e
// lo dichiara nel risultato.
function ripartizionePerMassimale(ec, ceilingNode, aggregateRate, RAL, ceilingSubjectBase) {
  if (aggregateRate == null) return null;
  const regola = ec.ceiling_applies_to_components;
  if (!regola || !Array.isArray(regola.value) || regola.value.length === 0) return null;

  const componenti = [];
  let aliquotaSoggetta = 0;
  for (const nome of regola.value) {
    const nodo = ec[nome];
    if (!nodo || nodo.value == null) return null; // regola dichiarata ma senza il dato per applicarla
    aliquotaSoggetta += nodo.value;
    componenti.push({ parameter: 'employer_contributions.' + nome, value: nodo.value, source: sourceInfo(nodo.source) });
  }
  aliquotaSoggetta = aliquotaPulita(aliquotaSoggetta);

  // Un'aliquota aggregata imposta dal chiamante può essere più bassa della
  // somma delle componenti soggette al massimale. In quel caso la quota
  // soggetta non può eccedere l'aggregato, altrimenti la quota libera
  // diventerebbe negativa.
  if (aliquotaSoggetta > aggregateRate) aliquotaSoggetta = aggregateRate;

  return {
    rule: { parameter: 'employer_contributions.ceiling_applies_to_components', value: regola.value, source: sourceInfo(regola.source) },
    ceiling: ceilingNode ? { parameter: 'employee_contributions.annual_contribution_ceiling', value: ceilingNode.value, source: sourceInfo(ceilingNode.source) } : null,
    components_subject_to_ceiling: componenti,
    ceiling_subject_rate: aliquotaSoggetta,
    ceiling_free_rate: aliquotaPulita(aggregateRate - aliquotaSoggetta),
    base_ceiling_subject: ceilingSubjectBase,
    base_ceiling_free: RAL,
    pay_above_ceiling: aliquotaPulita(RAL - ceilingSubjectBase),
    applies: RAL - ceilingSubjectBase > 0,
  };
}

/* ------------------------------------------------------------------ *
 * Costo per l'azienda                                                *
 * ------------------------------------------------------------------ */

// rulebook: uno dei tre anni. input: stesso input che il motore accetta
// (annual_gross_pay_RAL, region, municipality, days_worked_in_year, ecc.).
// params, opzionale: { total_employer_rate, inail_rate }, entrambi numeri
// o assenti. Restituisce il costo azienda con la scomposizione del cuneo,
// componendo il netto lavoratore chiamando il motore invece di ricalcolarlo.
function calcolaCostoAzienda(rulebook, input, params) {
  const cfg = params || {};
  const ec = rulebook.employer_contributions;
  const tfr = rulebook.tfr;
  const round = (value) => roundToStep(value, rulebook.conventions.rounding_step.value, rulebook.conventions.rounding_tie_break.value);

  // La parte lavoratore, sempre dal motore: stesso input, stesso anno.
  const employeeResult = calcola(rulebook, input);
  const RAL = employeeResult.inputs.annual_gross_pay_RAL;
  const contributionBaseUsed = employeeResult.employee_contributions.contribution_base_used;

  /* -- Contributi datore aggregati -------------------------------- */
  // total_employer_rate è già la somma di IVS, NASpI ordinario, contributo
  // art. 25 L. 845/1978, CUAF, Fondo di Garanzia TFR, malattia, maternità e
  // quota datore CIGS per il profilo di riferimento (vedi nota del nodo nel
  // rulebook). Le voci elencate sotto in `not_applied` non si sommano di
  // nuovo: sarebbe un doppio conteggio della stessa componente.
  const aggregateRateParam = resolveConfigurableParam(ec.total_employer_rate, cfg.total_employer_rate, 'employer_contributions.total_employer_rate');

  // Il massimale taglia solo le componenti che il rulebook dichiara sue.
  // L'importo si scrive come "aggregato su tutta la RAL, meno l'aliquota
  // soggetta al massimale sulla parte di retribuzione che lo supera": una
  // moltiplicazione e un arrotondamento soli, così sotto il massimale il
  // risultato coincide al centesimo con quello di prima della ripartizione.
  const ripartizione = ripartizionePerMassimale(
    ec,
    rulebook.employee_contributions.annual_contribution_ceiling,
    aggregateRateParam.value,
    RAL,
    contributionBaseUsed
  );
  const aggregateBaseUsed = ripartizione ? RAL : contributionBaseUsed;
  const aggregateContributionsValue =
    aggregateRateParam.value == null
      ? null
      : ripartizione
        ? round(RAL * aggregateRateParam.value - ripartizione.pay_above_ceiling * ripartizione.ceiling_subject_rate)
        : round(contributionBaseUsed * aggregateRateParam.value);

  const aggregateNotApplied = [
    notAppliedNode(ec.ivs_rate, 'employer_contributions.ivs_rate', 'Componente già sommata dentro total_employer_rate. Applicarla di nuovo raddoppierebbe la voce.'),
    notAppliedNode(ec.unemployment_naspi_rate, 'employer_contributions.unemployment_naspi_rate', 'Componente già sommata dentro total_employer_rate.'),
    notAppliedNode(ec.training_fund_rate, 'employer_contributions.training_fund_rate', 'Componente già sommata dentro total_employer_rate. La nota del rulebook segnala che va sommata all\'1,31% NASpI e non compresa in esso: la somma è già fatta a monte, dentro l\'aggregato.'),
    notAppliedNode(ec.family_allowance_cuaf_rate, 'employer_contributions.family_allowance_cuaf_rate', 'Componente già sommata dentro total_employer_rate, con l\'aliquota CUAF intera. Il rulebook non determina se al profilo spetti quella ridotta.'),
    notAppliedNode(ec.tfr_guarantee_fund_rate, 'employer_contributions.tfr_guarantee_fund_rate', 'Componente già sommata dentro total_employer_rate, nonostante il nome richiami il TFR: la nota del rulebook la elenca fra gli addendi dell\'aggregato.'),
    notAppliedNode(ec.sickness_rate, 'employer_contributions.sickness_rate', 'Valore nullo nel rulebook (non confermato come voce singola). La sua stima è comunque dentro l\'aggregato total_employer_rate, per coincidenza aritmetica con una fonte di mercato dichiarata non probante nel rulebook.'),
    notAppliedNode(ec.maternity_rate, 'employer_contributions.maternity_rate', 'Stesso motivo di sickness_rate: valore nullo come voce singola, stimato solo dentro l\'aggregato.'),
  ];
  aggregateNotApplied.push({
    parameter: 'employer_contributions.wage_guarantee (FIS/CIGS)',
    value: ec.wage_guarantee,
    applied: false,
    reason: 'Per il profilo di riferimento (più di quindici dipendenti, soggetta a CIGS) la quota datore CIGS dello 0,60% è già sommata dentro total_employer_rate. Le altre fasce dimensionali del rulebook restano non confermate e comunque fuori dal profilo del caso base.',
    source: null,
  });

  if (!ripartizione) {
    aggregateNotApplied.push({
      parameter: 'employer_contributions.ceiling_applies_to_components',
      value: ec.ceiling_applies_to_components ? ec.ceiling_applies_to_components.value : null,
      applied: false,
      reason:
        'Il rulebook non dichiara quali componenti dell\'aggregato siano soggette al massimale, oppure non ne fornisce le aliquote. In assenza della regola il massimale è applicato all\'intera aliquota aggregata: sopra la soglia il costo azienda risulta sottostimato, e questa riga lo dichiara.',
      source: ec.ceiling_applies_to_components ? sourceInfo(ec.ceiling_applies_to_components.source) : null,
    });
  }

  const employerAggregate = {
    rate: aggregateRateParam,
    base_used: aggregateBaseUsed,
    ceiling_split: ripartizione,
    formula:
      aggregateRateParam.value == null
        ? 'non calcolabile: nessun valore per total_employer_rate'
        : ripartizione && ripartizione.applies
          ? `${RAL} × ${aggregateRateParam.value} − ${ripartizione.pay_above_ceiling} × ${ripartizione.ceiling_subject_rate}`
          : `${aggregateBaseUsed} × ${aggregateRateParam.value}`,
    value: aggregateContributionsValue,
    not_applied: aggregateNotApplied,
  };

  /* -- Contributo aggiuntivo TFR (art. 3 ultimo comma L. 297/1982) - */
  // Non entra in total_employer_rate: la nota del rulebook lo esclude
  // esplicitamente dalla somma e segnala che per le aziende che versano il
  // TFR al Fondo di Tesoreria è oggetto di conguaglio e il costo netto
  // tende a zero, mentre per le aziende sotto la soglia resta un costo
  // pieno. Il case_profile fissa solo "più di quindici dipendenti", un dato
  // che non basta a collocare l'azienda sopra o sotto la soglia del Fondo
  // di Tesoreria (tfr.treasury_fund_employee_threshold). In assenza di
  // quel dato questo modulo lo applica per intero, come costo pieno, e lo
  // tiene su una riga separata perché un'azienda sopra soglia possa
  // azzerarlo in sede di lettura senza toccare il resto del costo.
  // Non è fra le componenti che il rulebook dichiara soggette al massimale,
  // quindi la base è l'intera RAL quando quella regola è dichiarata.
  const additionalTfrContributionRate = ec.tfr_additional_contribution_rate;
  const additionalTfrBase = aggregateBaseUsed;
  const additionalTfrContributionValue =
    additionalTfrContributionRate.value == null ? null : round(additionalTfrBase * additionalTfrContributionRate.value);
  const employerAdditionalTfrContribution = {
    rate: { parameter: 'employer_contributions.tfr_additional_contribution_rate', value: additionalTfrContributionRate.value, source: sourceInfo(additionalTfrContributionRate.source) },
    base_used: additionalTfrBase,
    formula: additionalTfrContributionRate.value == null ? 'non calcolabile: valore assente nel rulebook' : `${additionalTfrBase} × ${additionalTfrContributionRate.value}`,
    value: additionalTfrContributionValue,
    note:
      'Applicato per intero in assenza di un dato che collochi l\'azienda del case_profile sopra o sotto la soglia del Fondo di Tesoreria (rulebook tfr.treasury_fund_employee_threshold). Un\'azienda sopra soglia lo vede conguagliato verso zero: riga separabile per questo.',
  };

  /* -- Premio INAIL -------------------------------------------------- */
  // Il premio INAIL non è contribuzione previdenziale: il massimale della
  // base pensionabile non lo tocca, e il rulebook non lo elenca fra le
  // componenti soggette. Base piena, quindi, con il minimale e il massimale
  // convenzionali INAIL che restano assenti e dichiarati qui sotto.
  const inailRateParam = resolveConfigurableParam(ec.inail.rate, cfg.inail_rate, 'employer_contributions.inail.rate');
  const inailBase = aggregateBaseUsed;
  const inailValue = inailRateParam.value == null ? null : round(inailBase * inailRateParam.value);
  const inail = {
    rate: inailRateParam,
    base_used: inailBase,
    formula: inailRateParam.value == null ? 'non calcolabile: nessun valore per inail.rate' : `${inailBase} × ${inailRateParam.value}`,
    value: inailValue,
    not_applied: [
      notAppliedNode(ec.inail.annual_minimum_pay, 'employer_contributions.inail.annual_minimum_pay', 'Valore assente nel rulebook (non confermato). Il premio è calcolato sulla retribuzione senza applicare un minimale convenzionale.'),
      notAppliedNode(ec.inail.annual_maximum_pay, 'employer_contributions.inail.annual_maximum_pay', 'Valore assente nel rulebook (non confermato). Il premio è calcolato sulla retribuzione senza applicare un massimale convenzionale.'),
    ],
  };

  /* -- TFR: retribuzione differita, un costo dell'anno --------------- */
  // La quota che matura quest'anno è un costo dell'anno anche se il
  // lavoratore non la incassa ora (art. 2120 c.c.): il datore accantona
  // RAL / 13,5. Il rulebook non modella una "retribuzione utile TFR"
  // diversa dalla RAL, e il case_profile esclude fringe benefit e altri
  // elementi retributivi: questo modulo usa la RAL annua come base.
  const accrualDivisor = tfr.annual_accrual_divisor;
  const tfrAnnualAccrual = accrualDivisor.value == null ? null : round(RAL / accrualDivisor.value);
  const tfrAccrual = {
    base_used: RAL,
    divisor: { parameter: 'tfr.annual_accrual_divisor', value: accrualDivisor.value, source: sourceInfo(accrualDivisor.source) },
    formula: accrualDivisor.value == null ? 'non calcolabile: divisore assente nel rulebook' : `${RAL} / ${accrualDivisor.value}`,
    value: tfrAnnualAccrual,
  };

  // La rivalutazione dell'art. 2120 c.c. si applica al fondo TFR già
  // accantonato negli anni precedenti, non alla quota che matura
  // quest'anno. Questo modulo lavora su un solo anno e non riceve in
  // ingresso il fondo pregresso: non è un dato che manca nel rulebook, è
  // un dato che il caso base non definisce. La rivalutazione resta letta
  // dal rulebook e dichiarata, non applicata al costo.
  const tfrRevaluation = {
    applied: false,
    reason: 'La rivalutazione si applica al fondo TFR accantonato negli anni precedenti, non disponibile come input di questo modulo a periodo singolo.',
    not_applied: [
      notAppliedNode(tfr.revaluation_fixed_component, 'tfr.revaluation_fixed_component', 'Rivalutazione del fondo pregresso, fuori dal perimetro di un calcolo a periodo singolo.'),
      notAppliedNode(tfr.revaluation_istat_share, 'tfr.revaluation_istat_share', 'Stesso motivo: si applica al fondo pregresso, non alla quota maturata nell\'anno in corso.'),
    ],
  };

  const tfrSection = { annual_accrual: tfrAccrual, revaluation: tfrRevaluation };

  /* -- Totali ---------------------------------------------------------- */
  const componentValues = [aggregateContributionsValue, additionalTfrContributionValue, inailValue];
  const anyMissingComponent = componentValues.some((v) => v == null);

  const totalCostExcludingTfr = anyMissingComponent
    ? null
    : round(RAL + aggregateContributionsValue + additionalTfrContributionValue + inailValue);
  const totalCostIncludingTfr =
    totalCostExcludingTfr == null || tfrAnnualAccrual == null ? null : round(totalCostExcludingTfr + tfrAnnualAccrual);

  /* -- Il cuneo: dov'è la differenza fra costo e netto ----------------- */
  // Il confronto con il netto usa il costo SENZA il TFR: il TFR è
  // retribuzione differita, non è nel netto che il lavoratore incassa
  // quest'anno, quindi non entra nell'identità che lega costo e netto.
  // Includerlo romperebbe la riconciliazione e confonderebbe due domande
  // diverse: "quanto costa quest'anno in cassa" e "quanto costa in tutto,
  // TFR compreso".
  const netAnnual = employeeResult.net_annual;
  const wedge =
    totalCostExcludingTfr == null
      ? null
      : {
          company_cost: totalCostExcludingTfr,
          net_pay: netAnnual,
          total_wedge: round(totalCostExcludingTfr - netAnnual),
          breakdown: {
            employer_aggregate_contributions: aggregateContributionsValue,
            employer_tfr_additional_contribution: additionalTfrContributionValue,
            employer_inail: inailValue,
            employee_contributions: employeeResult.employee_contributions.value,
            net_irpef_due: employeeResult.net_irpef_due,
            local_surtaxes: employeeResult.local_surtaxes.total,
            net_additions_credit: employeeResult.net_additions.total,
          },
          identity:
            'company_cost − (employer_aggregate_contributions + employer_tfr_additional_contribution + employer_inail) = RAL; ' +
            'RAL − employee_contributions − net_irpef_due − local_surtaxes + net_additions_credit = net_pay; ' +
            'quindi company_cost − net_pay = employer_aggregate_contributions + employer_tfr_additional_contribution + employer_inail ' +
            '+ employee_contributions + net_irpef_due + local_surtaxes − net_additions_credit.',
        };

  return {
    tax_year: rulebook.tax_year,
    inputs: {
      annual_gross_pay_RAL: RAL,
      total_employer_rate_override: cfg.total_employer_rate != null ? cfg.total_employer_rate : null,
      inail_rate_override: cfg.inail_rate != null ? cfg.inail_rate : null,
    },
    RAL,
    contribution_base_used: contributionBaseUsed,
    employer_contributions: employerAggregate,
    employer_tfr_additional_contribution: employerAdditionalTfrContribution,
    inail,
    tfr: tfrSection,
    total_cost_excluding_tfr: totalCostExcludingTfr,
    total_cost_including_tfr: totalCostIncludingTfr,
    wedge,
    employee_result: {
      net_annual: employeeResult.net_annual,
      net_monthly_average: employeeResult.net_monthly_average,
      employee_contributions: employeeResult.employee_contributions.value,
      net_irpef_due: employeeResult.net_irpef_due,
      local_surtaxes_total: employeeResult.local_surtaxes.total,
      net_additions_total: employeeResult.net_additions.total,
    },
  };
}

module.exports = { calcolaCostoAzienda };
