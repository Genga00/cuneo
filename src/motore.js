#!/usr/bin/env node
'use strict';

/*
 * Motore fiscale CUNEO.
 *
 * Prende il rulebook di un anno e gli input di un caso, esegue la catena
 * dichiarata in `chain` e restituisce il netto con l'audit trail nativo.
 * Il motore non conosce alcun numero di origine normativa: aliquote,
 * scaglioni, soglie e correttivi arrivano tutti dal rulebook. Le uniche
 * costanti qui dentro sono strutturali: 12 mesi in un anno solare, una
 * tolleranza numerica per ripulire l'errore di virgola mobile.
 *
 * Il motore non tocca il DOM, non legge input da terminale, non formatta
 * valuta, non stampa. Prende dati, restituisce dati (vincolo V5).
 *
 * Architettura in breve.
 * La catena ha sei punti fissi (employee_contributions, taxable_income,
 * gross_tax, tax_credits, local_surtaxes, net_additions). Ad ogni punto il
 * motore calcola una "base" strutturale, quando esiste (il contributo IVS
 * ordinario, l'IRPEF a scaglioni, le addizionali locali), poi applica gli
 * istituti del rulebook agganciati a quel punto con un unico valutatore di
 * bande. La somma di base e istituti, arrotondata una volta sola, diventa
 * il totale del punto e l'ingresso del punto successivo. Non c'è alcun
 * `if` sull'anno né sul nome di un istituto: il motore legge `chain_hook`,
 * `active`, `bands`, `entitlement_gate` e `eligibility` dal rulebook e li
 * esegue così come sono scritti.
 */

const MONTHS_PER_YEAR = 12; // fatto di calendario: un anno ha sempre 12 mesi ordinari, non un dato normativo
const EPS = 1e-9; // tolleranza di convergenza per ripulire l'errore di virgola mobile

/* ------------------------------------------------------------------ *
 * Arrotondamento                                                     *
 * ------------------------------------------------------------------ */

// Arrotonda al passo dichiarato in conventions.rounding_step, con il
// pareggio a metà passo dichiarato in conventions.rounding_tie_break.
// Gli importi della catena sono sempre non negativi: "verso l'alto" per
// round_half_up coincide con l'arrotondamento in valore assoluto.
function roundToStep(value, step, tieBreak) {
  if (value == null || Number.isNaN(value)) return value;
  const factor = 1 / step;
  let scaled = value * factor;
  scaled = Math.round(scaled * 1e6) / 1e6; // ripulisce il residuo binario prima di decidere il pareggio
  const rounded = tieBreak === 'round_half_up' ? Math.floor(scaled + 0.5 + EPS) : Math.round(scaled);
  return rounded / factor;
}

/* ------------------------------------------------------------------ *
 * Scaglioni progressivi (income_tax, local_surtaxes progressive)     *
 * ------------------------------------------------------------------ */

// Applica una serie di scaglioni in modo marginale: ogni fascia paga la
// propria aliquota solo sulla quota di base che le appartiene. Usata per
// l'IRPEF e per le addizionali regionali a scaglioni.
function progressiveTax(base, brackets) {
  let tax = 0;
  let lower = 0;
  const steps = [];
  for (const bracket of brackets) {
    const upper = bracket.up_to == null ? Infinity : bracket.up_to;
    if (base > lower + EPS) {
      const width = Math.min(base, upper) - lower;
      const amount = width * bracket.rate;
      tax += amount;
      steps.push({ from: lower, to: Math.min(base, upper), rate: bracket.rate, amount, source: sourceInfo(bracket.source) });
    }
    lower = upper;
    if (base <= upper + EPS) break;
  }
  const formula = steps.map((s) => `(${s.to}−${s.from})×${s.rate}`).join(' + ') || '0';
  return { value: tax, formula, steps };
}

/* ------------------------------------------------------------------ *
 * Addizionali locali (local_surtaxes)                                *
 * ------------------------------------------------------------------ */

// Una voce di regione o comune può avere un'esenzione a scalino secco o a
// franchigia, un regime agevolato sotto soglia, e infine un'aliquota unica
// (flat_rate) o scaglioni progressivi (progressive_brackets).
function computeSurtaxEntry(entry, base) {
  const trail = { label: entry.label, mode: entry.mode, base, exempt: false, formula: null, source: null, note: null };

  let effectiveBase = base;
  if (entry.exemption && entry.exemption.threshold && entry.exemption.threshold.value != null) {
    const threshold = entry.exemption.threshold.value;
    const cliff = entry.exemption.cliff.value;
    trail.exemption = { threshold, cliff, source: sourceInfo(entry.exemption.threshold.source) };
    if (base <= threshold + EPS) {
      trail.exempt = true;
      trail.amount = 0;
      trail.formula = `esente: imponibile ${base} ≤ soglia ${threshold}`;
      return trail;
    }
    if (!cliff) {
      effectiveBase = base - threshold;
      trail.note = 'Regime a franchigia: tassata solo l\'eccedenza sulla soglia.';
    }
  }

  if (entry.reduced_regime && effectiveBase <= entry.reduced_regime.applies_up_to.value + EPS) {
    const rr = entry.reduced_regime;
    trail.amount = effectiveBase * rr.rate.value;
    trail.formula = `regime agevolato: ${effectiveBase}×${rr.rate.value}`;
    trail.source = sourceInfo(rr.rate.source);
    return trail;
  }

  if (entry.mode === 'flat_rate') {
    const rate = entry.brackets[0].rate;
    trail.amount = effectiveBase * rate;
    trail.formula = `${effectiveBase}×${rate}`;
    trail.source = sourceInfo(entry.brackets[0].source);
    return trail;
  }

  const pt = progressiveTax(effectiveBase, entry.brackets);
  trail.amount = pt.value;
  trail.formula = pt.formula;
  trail.steps = pt.steps;
  return trail;
}

/* ------------------------------------------------------------------ *
 * Bande degli istituti: un solo valutatore per tutte le regole       *
 * ------------------------------------------------------------------ */

function selectBand(bands, input) {
  if (!bands || bands.length === 0) return null;
  for (const band of bands) {
    if (band.up_to == null || input <= band.up_to + EPS) return band;
  }
  return bands[bands.length - 1];
}

function sourceInfo(source) {
  if (!source) return null;
  return { reference: source.reference, verification: source.verification, url: source.url, url_origin: source.url_origin, note: source.note };
}

/* ------------------------------------------------------------------ *
 * Grandezze nominate: quello che chain_hook, input_variable,         *
 * target_variable ed entitlement_gate possono chiedere al motore.    *
 * ------------------------------------------------------------------ */

function resolveVariable(name, ctx, period) {
  switch (name) {
    case 'monthly_taxable_pay':
      return ctx.contributionBaseUsed / requireReliefBasis(ctx, name);
    case 'employee_ordinary_contribution':
      return period === 'monthly'
        ? ctx.employeeOrdinaryContributionAnnual / requireReliefBasis(ctx, name)
        : ctx.employeeOrdinaryContributionAnnual;
    case 'total_income':
      return ctx.totalIncome;
    case 'employment_income':
      return ctx.employmentIncome;
    case 'taxable_income':
      return ctx.hookTotals.taxable_income;
    case 'gross_tax':
      return ctx.hookTotals.gross_tax;
    case 'gross_tax_on_employment_income':
      if (ctx.grossTaxOnEmploymentIncome == null) {
        ctx.grossTaxOnEmploymentIncome = progressiveTax(ctx.employmentIncome, ctx.rulebook.income_tax.brackets).value;
      }
      return ctx.grossTaxOnEmploymentIncome;
    case 'total_tax_credits':
      return ctx.hookTotals.tax_credits;
    default:
      if (Object.prototype.hasOwnProperty.call(ctx.instituteValues, name)) {
        return ctx.instituteValues[name];
      }
      throw new Error(
        `Variabile non riconosciuta dal motore: "${name}". Grandezze note: monthly_taxable_pay, ` +
          'employee_ordinary_contribution, total_income, employment_income, taxable_income, gross_tax, ' +
          'gross_tax_on_employment_income, total_tax_credits, oppure la chiave di un istituto già valutato.'
      );
  }
}

function requireReliefBasis(ctx, name) {
  if (ctx.reliefBasis == null) {
    throw new Error(
      `La variabile "${name}" richiede conventions.contribution_relief_annualization.monthly_threshold_installment_basis, assente nel rulebook.`
    );
  }
  return ctx.reliefBasis;
}

/* ------------------------------------------------------------------ *
 * Valutazione di un istituto                                         *
 * ------------------------------------------------------------------ */

function evaluateInstitute(key, institute, ctx) {
  const trail = {
    key,
    label: institute.label,
    chain_hook: institute.chain_hook,
    direction: institute.direction,
    active: institute.active.value,
    active_source: sourceInfo(institute.active.source),
    applied: false,
    value: 0,
    input_variable: institute.input_variable,
    target_variable: institute.target_variable,
    input_value: null,
    target_value: null,
    eligibility: null,
    gate: null,
    band: null,
    formula: null,
    source: null,
    note: institute.note || null,
  };

  if (institute.active.value !== true) {
    trail.formula = 'istituto spento in questo anno: nessun importo, non un dato mancante';
    return trail;
  }

  const inputValue = resolveVariable(institute.input_variable, ctx, institute.period);
  trail.input_value = inputValue;

  if (institute.eligibility) {
    const elig = institute.eligibility;
    const value = resolveVariable(elig.variable, ctx);
    const limit = elig.up_to.value;
    trail.eligibility = { variable: elig.variable, value, up_to: limit, source: sourceInfo(elig.up_to.source) };
    if (!(value <= limit + EPS)) {
      trail.formula = `non eleggibile: ${elig.variable} (${value}) supera la soglia ${limit}`;
      return trail;
    }
  }

  if (institute.entitlement_gate) {
    const gate = institute.entitlement_gate;
    const inScope = gate.applies_up_to == null || inputValue <= gate.applies_up_to.value + EPS;
    if (inScope) {
      const quantity = resolveVariable(gate.quantity, ctx);
      const mustExceedBase = resolveVariable(gate.must_exceed, ctx);
      const reductionRaw = gate.reduction.value;
      const reduction =
        reductionRaw == null ? 0 : gate.reduction_prorated_by_days ? (reductionRaw * ctx.days) / ctx.daysInYear : reductionRaw;
      const soglia = mustExceedBase - reduction;
      const open = quantity > soglia + EPS;
      trail.gate = {
        in_scope: true,
        quantity_name: gate.quantity,
        quantity,
        must_exceed_name: gate.must_exceed,
        must_exceed_base: mustExceedBase,
        reduction,
        soglia,
        open,
        applies_up_to: gate.applies_up_to ? gate.applies_up_to.value : null,
        source: sourceInfo(gate.reduction.source),
      };
      if (!open) {
        trail.formula = `cancello chiuso: ${gate.quantity} (${quantity}) non supera la soglia ${soglia}`;
        return trail;
      }
    } else {
      trail.gate = { in_scope: false, applies_up_to: gate.applies_up_to.value };
    }
  }

  const band = selectBand(institute.bands, inputValue);
  if (!band) {
    trail.formula = 'istituto attivo senza bande applicabili';
    return trail;
  }

  const targetValue = institute.target_variable ? resolveVariable(institute.target_variable, ctx, institute.period) : null;
  trail.target_value = targetValue;

  const parts = [`${band.constant}`];
  let amount = band.constant;
  if (band.rate_on_input) {
    amount += band.rate_on_input * inputValue;
    parts.push(`${band.rate_on_input}×${inputValue}`);
  }
  if (band.rate_on_target) {
    amount += band.rate_on_target * (targetValue || 0);
    parts.push(`${band.rate_on_target}×${targetValue}`);
  }
  if (band.linear_term) {
    const { multiplier, anchor, divisor } = band.linear_term;
    amount += (multiplier * (anchor - inputValue)) / divisor;
    parts.push(`${multiplier}×(${anchor}−${inputValue})/${divisor}`);
  }

  if (band.minimum != null || band.maximum != null) {
    const lower = band.minimum == null ? -Infinity : band.minimum;
    const upper = band.maximum == null ? Infinity : band.maximum;
    amount = Math.min(Math.max(amount, lower), upper);
  }

  let capacity = null;
  if (band.credit_capacity) {
    const quantity = resolveVariable(band.credit_capacity.quantity, ctx);
    const reference = resolveVariable(band.credit_capacity.reference, ctx);
    capacity = Math.max(0, quantity - reference);
    amount = Math.min(amount, capacity);
    parts.push(
      `limitato a capienza max(0, ${band.credit_capacity.quantity}(${quantity})−${band.credit_capacity.reference}(${reference}))=${capacity}`
    );
  }

  if (band.prorated_by_days) {
    amount = (amount * ctx.days) / ctx.daysInYear;
    parts.push(`ragguagliato ${ctx.days}/${ctx.daysInYear}`);
  }

  if (institute.period === 'monthly') {
    amount *= MONTHS_PER_YEAR;
    parts.push(`×${MONTHS_PER_YEAR} mesi ordinari`);
  }

  trail.applied = true;
  trail.value = amount;
  trail.capacity = capacity;
  trail.band = {
    up_to: band.up_to,
    constant: band.constant,
    rate_on_input: band.rate_on_input,
    rate_on_target: band.rate_on_target,
    linear_term: band.linear_term,
    minimum: band.minimum,
    maximum: band.maximum,
    credit_capacity: band.credit_capacity,
    prorated_by_days: band.prorated_by_days,
  };
  trail.formula = parts.join(' + ');
  trail.source = sourceInfo(band.source);
  return trail;
}

/* ------------------------------------------------------------------ *
 * Basi strutturali dei sei punti della catena                        *
 * ------------------------------------------------------------------ */

function ordinaryContribution(base, ec) {
  return base * ec.ivs_rate.value + Math.max(0, base - ec.first_pension_bracket_annual.value) * ec.additional_rate_above_first_bracket.value;
}

// Un parametro del rulebook che il motore legge ma non applica al calcolo
// corrente. Non un dato mancante: un dato presente, dichiarato qui insieme
// al perché resta fuori, così l'audit trail lo dice a chi legge l'output
// invece di lasciarlo scoperto solo a chi legge il sorgente.
function unappliedParameterNode(rulebookNode, parameter, reason) {
  return { parameter, value: rulebookNode.value, applied: false, reason, source: sourceInfo(rulebookNode.source) };
}

function baseEmployeeContributions(ctx) {
  const ec = ctx.rulebook.employee_contributions;
  return {
    value: ctx.employeeOrdinaryContributionAnnual,
    formula: 'base contributiva × aliquota IVS + eccedenza prima fascia pensionabile × aliquota aggiuntiva',
    sostituzioni: {
      contribution_base_used: ctx.contributionBaseUsed,
      ivs_rate: ec.ivs_rate.value,
      first_pension_bracket_annual: ec.first_pension_bracket_annual.value,
      additional_rate_above_first_bracket: ec.additional_rate_above_first_bracket.value,
    },
    source: sourceInfo(ec.ivs_rate.source),
    not_applied: [
      unappliedParameterNode(
        ec.minimum_daily_pay,
        'employee_contributions.minimum_daily_pay',
        'Il motore copre il profilo a retribuzione mensile ordinaria del case_profile, dove la base imponibile non scende mai sotto il minimale giornaliero. Il parametro resta letto dal rulebook e non entra nel calcolo della base contributiva.'
      ),
      unappliedParameterNode(
        ec.minimum_monthly_pay,
        'employee_contributions.minimum_monthly_pay',
        'Stesso motivo di minimum_daily_pay: il case_profile non prevede retribuzioni sotto il minimale mensile, quindi il motore non applica alcun innalzamento della base imponibile a questo parametro.'
      ),
    ],
  };
}

function baseTaxableIncome(ctx) {
  return {
    value: ctx.totalIncome,
    formula: 'reddito complessivo (nessun onere deducibile modellato in questo motore)',
    sostituzioni: { employment_income: ctx.employmentIncome, other_income: ctx.otherIncome },
    source: null,
  };
}

function baseGrossTax(ctx) {
  const pt = progressiveTax(ctx.hookTotals.taxable_income, ctx.rulebook.income_tax.brackets);
  return {
    value: pt.value,
    formula: pt.formula,
    sostituzioni: { taxable_income: ctx.hookTotals.taxable_income },
    source: null,
    steps: pt.steps,
  };
}

function baseLocalSurtaxes(ctx) {
  const ls = ctx.rulebook.local_surtaxes;
  const regionEntry = ls.regional.regions[ctx.region];
  const municipalEntry = ls.municipal.municipalities[ctx.municipality];
  if (!regionEntry) throw new Error(`Regione non presente nel registro del rulebook: "${ctx.region}"`);
  if (!municipalEntry) throw new Error(`Comune non presente nel registro del rulebook: "${ctx.municipality}"`);

  const base = ctx.hookTotals.taxable_income;
  const regional = computeSurtaxEntry(regionEntry, base);
  const municipal = computeSurtaxEntry(municipalEntry, base);

  // Le addizionali sono dovute solo se l'IRPEF, al netto delle detrazioni,
  // risulta dovuta. La regola sta nel rulebook, che la dichiara con la sua
  // norma: quando il rulebook non la porta, il motore non la inventa e le
  // addizionali restano dovute come prima. L'imposta netta si legge qui
  // perché gross_tax e tax_credits sono due punti della catena già chiusi
  // quando si apre local_surtaxes.
  const regolaDebenza = ls.due_only_if_net_income_tax_due;
  const impostaNetta = ctx.round(ctx.hookTotals.gross_tax - ctx.hookTotals.tax_credits);
  const cancelloChiuso = !!(regolaDebenza && regolaDebenza.value === true && impostaNetta <= 0);
  if (cancelloChiuso) {
    return {
      value: 0,
      formula: `nessuna addizionale dovuta: imposta netta ${impostaNetta} (IRPEF lorda ${ctx.hookTotals.gross_tax} meno detrazioni ${ctx.hookTotals.tax_credits})`,
      sostituzioni: { regional: 0, municipal: 0 },
      source: sourceInfo(regolaDebenza.source),
      components: {
        regional: { key: ctx.region, ...regional, amount: 0, applied: false, amount_if_due: regional.amount },
        municipal: { key: ctx.municipality, ...municipal, amount: 0, applied: false, amount_if_due: municipal.amount },
      },
      not_applied: [
        {
          parameter: 'local_surtaxes.due_only_if_net_income_tax_due',
          value: true,
          applied: false,
          reason: `Imposta netta pari a zero: le addizionali non sono dovute. Se lo fossero varrebbero ${regional.amount} di regionale e ${municipal.amount} di comunale.`,
          source: sourceInfo(regolaDebenza.source),
        },
      ],
    };
  }

  // conventions.local_surtaxes_rounding_applies_at dice se regionale e comunale
  // si arrotondano ciascuna per conto proprio prima di sommarsi, come due righe
  // distinte in busta paga, oppure se restano in piena precisione fino al totale
  // del punto, come le altre cinque tappe della catena.
  const granularity = ctx.rulebook.conventions.local_surtaxes_rounding_applies_at.value;
  if (granularity === 'registry_entry') {
    regional.amount = roundToStep(regional.amount, ctx.roundStep, ctx.roundTieBreak);
    municipal.amount = roundToStep(municipal.amount, ctx.roundStep, ctx.roundTieBreak);
  }

  return {
    value: regional.amount + municipal.amount,
    formula: `addizionale regionale + addizionale comunale (arrotondamento: ${granularity})`,
    sostituzioni: { regional: regional.amount, municipal: municipal.amount },
    source: sourceInfo(ctx.rulebook.conventions.local_surtaxes_rounding_applies_at.source),
    components: { regional: { key: ctx.region, ...regional }, municipal: { key: ctx.municipality, ...municipal } },
  };
}

function baseZero(label) {
  return () => ({
    value: 0,
    formula: `nessuna componente strutturale in ${label}: il totale viene interamente dagli istituti attivi`,
    sostituzioni: {},
    source: null,
  });
}

const HOOK_BASE = {
  employee_contributions: baseEmployeeContributions,
  taxable_income: baseTaxableIncome,
  gross_tax: baseGrossTax,
  tax_credits: baseZero('tax_credits'),
  local_surtaxes: baseLocalSurtaxes,
  net_additions: baseZero('net_additions'),
};

/* ------------------------------------------------------------------ *
 * Motore                                                              *
 * ------------------------------------------------------------------ */

function validateInput(input) {
  if (typeof input.annual_gross_pay_RAL !== 'number' || input.annual_gross_pay_RAL < 0) {
    throw new Error('annual_gross_pay_RAL deve essere un numero non negativo.');
  }
  if (typeof input.region !== 'string' || typeof input.municipality !== 'string') {
    throw new Error('region e municipality devono essere stringhe che indicizzano il rulebook.');
  }
  if (typeof input.days_worked_in_year !== 'number' || input.days_worked_in_year < 0) {
    throw new Error('days_worked_in_year deve essere un numero non negativo.');
  }
}

// Esegue la catena dichiarata nel rulebook e restituisce il risultato con
// l'audit trail completo. Il motore è identico per i tre anni: cambia solo
// il rulebook passato in ingresso.
function calcola(rulebook, input) {
  validateInput(input);

  const RAL = input.annual_gross_pay_RAL;
  const days = input.days_worked_in_year;
  const daysInYear = rulebook.conventions.days_in_year.value;
  const roundStep = rulebook.conventions.rounding_step.value;
  const roundTieBreak = rulebook.conventions.rounding_tie_break.value;
  const otherIncome = input.other_income || 0;
  const installments = input.monthly_installments_for_net_average || rulebook.conventions.monthly_installments_default.value;

  const ceilingGateRule = rulebook.employee_contributions.ceiling_applies_to_post_1996_only.value;
  const ceilingApplies = ceilingGateRule ? !!input.post_1996_pension_enrollment : true;
  const ceiling = rulebook.employee_contributions.annual_contribution_ceiling.value;
  const contributionBaseUsed = ceilingApplies && ceiling != null ? Math.min(RAL, ceiling) : RAL;

  const reliefBasisNode = rulebook.conventions.contribution_relief_annualization;
  const reliefBasis = reliefBasisNode && reliefBasisNode.monthly_threshold_installment_basis != null
    ? reliefBasisNode.monthly_threshold_installment_basis
    : null;

  const ctx = {
    rulebook,
    RAL,
    days,
    daysInYear,
    roundStep,
    roundTieBreak,
    region: input.region,
    municipality: input.municipality,
    otherIncome,
    contributionBaseUsed,
    reliefBasis,
    instituteValues: {},
    hookTotals: {},
  };
  ctx.employeeOrdinaryContributionAnnual = ordinaryContribution(contributionBaseUsed, rulebook.employee_contributions);
  ctx.round = (value) => roundToStep(value, roundStep, roundTieBreak);

  const chain = [];
  for (const hookName of rulebook.chain) {
    if (hookName === 'taxable_income') {
      // Il reddito di lavoro dipendente e il reddito complessivo si fissano qui,
      // subito dopo la chiusura del punto employee_contributions, e restano
      // gli stessi per tutti i punti successivi della catena.
      ctx.employmentIncome = ctx.round(RAL - ctx.hookTotals.employee_contributions);
      ctx.totalIncome = ctx.round(ctx.employmentIncome + otherIncome);
    }

    const base = HOOK_BASE[hookName](ctx);
    const institutesAtHook = Object.entries(rulebook.institutes).filter(([, inst]) => inst.chain_hook === hookName);
    const institutesTrail = institutesAtHook.map(([key, inst]) => {
      const trail = evaluateInstitute(key, inst, ctx);
      ctx.instituteValues[key] = trail.value;
      return trail;
    });

    const delta = institutesTrail.reduce((sum, t) => sum + (t.direction === 'decrease' ? -t.value : t.value), 0);
    const totalUnrounded = base.value + delta;
    const total = Math.max(0, ctx.round(totalUnrounded));
    ctx.hookTotals[hookName] = total;

    chain.push({
      hook: hookName,
      base,
      institutes: institutesTrail,
      total_unrounded: totalUnrounded,
      total,
      rounding: { step: roundStep, tie_break: roundTieBreak },
    });
  }

  const hookByName = Object.fromEntries(chain.map((h) => [h.hook, h]));

  const grossTaxTotal = ctx.hookTotals.gross_tax;
  const taxCreditsTotal = ctx.hookTotals.tax_credits;
  const netIrpefDue = Math.max(0, ctx.round(grossTaxTotal - taxCreditsTotal));
  const localSurtaxesTotal = ctx.hookTotals.local_surtaxes;
  const netAdditionsTotal = ctx.hookTotals.net_additions;
  const employeeContributionsTotal = ctx.hookTotals.employee_contributions;

  const netAnnual = ctx.round(RAL - employeeContributionsTotal - netIrpefDue - localSurtaxesTotal + netAdditionsTotal);
  const netMonthlyAverage = ctx.round(netAnnual / installments);

  const taxCredits = {};
  for (const t of hookByName.tax_credits.institutes) taxCredits[t.key] = ctx.round(t.value);
  taxCredits.total = taxCreditsTotal;

  const netAdditions = {};
  for (const t of hookByName.net_additions.institutes) netAdditions[t.key] = ctx.round(t.value);
  netAdditions.total = netAdditionsTotal;

  const surtaxComponents = hookByName.local_surtaxes.base.components;

  return {
    tax_year: rulebook.tax_year,
    inputs: {
      annual_gross_pay_RAL: RAL,
      region: input.region,
      municipality: input.municipality,
      days_worked_in_year: days,
      post_1996_pension_enrollment: !!input.post_1996_pension_enrollment,
      dependents: input.dependents || 0,
      other_income: otherIncome,
      monthly_installments_for_net_average: installments,
    },
    employee_contributions: {
      value: employeeContributionsTotal,
      contribution_base_used: contributionBaseUsed,
      not_applied: hookByName.employee_contributions.base.not_applied,
    },
    taxable_income: ctx.hookTotals.taxable_income,
    gross_tax: grossTaxTotal,
    tax_credits: taxCredits,
    net_irpef_due: netIrpefDue,
    local_surtaxes: {
      regional: { region: ctx.region, amount: surtaxComponents.regional.amount },
      municipal: { municipality: ctx.municipality, amount: surtaxComponents.municipal.amount },
      total: localSurtaxesTotal,
    },
    net_additions: netAdditions,
    net_annual: netAnnual,
    monthly_installments: installments,
    net_monthly_average: netMonthlyAverage,
    chain,
  };
}

module.exports = { calcola, roundToStep, progressiveTax, selectBand };
