#!/usr/bin/env node
'use strict';

/*
 * I nomi italiani dei sei punti della catena, in un posto solo.
 *
 * Erano scritti in tre: dentro `viste.js`, dentro `tempo.js` e dentro la
 * logica di pagina. Tre copie della stessa cosa sono la premessa di una
 * incoerenza: basta correggere un nome in un file e la stessa voce si
 * chiama in due modi diversi in due punti dello schermo. In un progetto che
 * sostiene la coerenza per costruzione, quella incoerenza sarebbe stata la
 * prima cosa notata.
 *
 * Traducono le chiavi strutturali dichiarate in `rulebook.chain`, non i nomi
 * degli istituti, che vivono nel rulebook con la loro etichetta e arrivano a
 * schermo da lì. Restano valide per qualunque anno d'imposta.
 */

const ETICHETTA_PUNTO = {
  employee_contributions: 'Contributi previdenziali del lavoratore',
  taxable_income: 'Reddito imponibile',
  gross_tax: 'IRPEF lorda',
  tax_credits: "Detrazioni e crediti d'imposta",
  local_surtaxes: 'Addizionali regionale e comunale',
  net_additions: 'Importi aggiunti al netto',
};

module.exports = { ETICHETTA_PUNTO };
