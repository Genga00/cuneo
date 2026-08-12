'use strict';

/*
 * Punto di ingresso unico dei controlli.
 *
 * I tre banchi di prova sono nati da mandati separati e restano file separati,
 * perché ognuno si lancia da solo quando si lavora su quel modulo. Questo file
 * li esegue tutti e riporta un esito complessivo, così chi arriva al progetto
 * ha un comando solo da ricordare.
 *
 *   node test/tutti.js
 *
 * Esce 0 se tutti passano, 1 se anche uno solo fallisce.
 */

const { spawnSync } = require('child_process');
const path = require('path');

const BANCHI = [
  { file: 'valida-rulebook.js', titolo: 'rulebook: struttura, fonti e stati di verifica' },
  { file: 'run.js', titolo: 'motore: 39 casi golden e sanità su tutto il dominio' },
  { file: 'run-inversa.js', titolo: 'inversa: reinversione e netti irraggiungibili' },
  { file: 'run-datore.js', titolo: 'costo azienda: composizione, cuneo e coerenza col netto' },
  { file: 'run-viste.js', titolo: 'viste: coerenza fra dipendente, azienda e trattativa' },
  { file: 'run-tempo.js', titolo: 'macchina del tempo: differenza fra anni e attribuzione' },
  { file: 'run-curva.js', titolo: 'curva: aliquota effettiva, marginale e sua scomposizione' },
  { file: 'run-leve.js', titolo: 'leve a fiscalità agevolata: mostrate, spiegate, mai calcolate' },
  { file: 'run-assunzioni.js', titolo: 'assunzioni: registro completo e mai riscritto' },
  { file: 'run-provenienza.js', titolo: 'provenienza: etichette, stati di verifica e norme citate' },
  { file: 'run-pagina.js', titolo: 'pagina: dati e codice incorporati identici al repository' }
];

const esiti = [];

for (const banco of BANCHI) {
  const percorso = path.join(__dirname, banco.file);
  const esito = spawnSync(process.execPath, [percorso], { stdio: 'inherit' });
  esiti.push({ ...banco, code: esito.status });
}

console.log('\n' + '='.repeat(76));
console.log('Riepilogo');
console.log('='.repeat(76));

for (const e of esiti) {
  const stato = e.code === 0 ? 'PASS' : 'FAIL';
  console.log(`  ${stato.padEnd(6)} ${e.file.padEnd(22)} ${e.titolo}`);
}

const tuttiOk = esiti.every((e) => e.code === 0);
console.log(`\nEsito complessivo: ${tuttiOk ? 'PASS' : 'FAIL'}\n`);
process.exit(tuttiOk ? 0 : 1);
