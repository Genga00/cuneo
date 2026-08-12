# Cosa serve per portarlo in produzione

Un profilo, una città, tre anni d'imposta. Questo è CUNEO oggi. Per uno strumento che qualcuno usa per lavorare manca parecchio, e qui c'è l'elenco, in ordine di quanto costa e di quanto rende.

Ho tenuto separate due cose: il lavoro di dati e il lavoro di codice. Nella maggior parte dei punti che seguono il codice non si tocca, perché le regole stanno in un file.

---

## 1. Lavoro di dati, codice invariato

### Più comuni e più regioni

Il rulebook ha un registro delle addizionali con una regione e un comune, la Lombardia e Milano. È un registro indicizzato per chiave, e il motore legge la voce del comune e della regione che riceve in input. Aggiungere Roma significa aggiungere un nodo con la sua delibera, la sua aliquota, la sua soglia di esenzione e il suo URL.

Il costo sta nella ricerca. Ogni comune delibera la propria addizionale, e le soglie di esenzione a volte sono a scalino secco e a volte a franchigia. Il portale del federalismo fiscale del Dipartimento delle Finanze pubblica le delibere in forma tabellare, il che aiuta. Un primo passo utile è coprire i venti comuni più popolosi.

Lo schema regge già entrambe le forme di esenzione. Il motore non si tocca.

### Più CCNL

Oggi il contratto è un'etichetta, e il profilo assume il Terziario Distribuzione e Servizi. I punti in cui il CCNL entra davvero nel conto sono due: il numero di mensilità, che è già un input, e il tasso INAIL della lavorazione, che è già un parametro modificabile.

Il salto vero è un terzo: i minimi tabellari per livello, che oggi il rulebook non ha. Servono a rispondere alla domanda "questa RAL è compatibile con questo inquadramento", che è una domanda diversa da quelle delle tre viste ed è quella a cui rispondono già altri strumenti sul mercato.

### Chiudere i buchi dichiarati

Settantanove parametri restano non confermati. La maggior parte è periferica. Due meritano lavoro prima degli altri, e sono elencati in `FONTI.md`.

Il primo è l'aliquota datoriale aggregata. Le sette componenti dichiarate singolarmente sommano al 26,90 per cento con la quota CIGS, l'aggregato ne dichiara 29,58, e i 2,68 punti di differenza sono malattia e maternità, stimati solo dentro l'aggregato. Chiudere quel buco significa trovare le aliquote di malattia e maternità per il settore su fonte INPS, come voci singole. Il giorno in cui esistono, l'aggregato smette di essere un default configurabile e diventa una somma verificabile.

Il secondo è la banda della detrazione dell'art. 13 sopra i 50.000 euro. È l'unica voce di origine normativa non confermata che il motore tocchi calcolando un netto.

### Le convenzioni di calcolo

Sette convenzioni su nove sono decisioni di prodotto senza fonte primaria. Chiuderle richiede materiale che in Fase 0 non è stato raggiunto: le istruzioni della Certificazione Unica, i provvedimenti dell'Agenzia delle Entrate sui modelli dichiarativi, la prassi INPS Uniemens. Fino ad allora restano dichiarate. Un prodotto in produzione deve sapere che due implementazioni che arrotondano a livelli diversi producono numeri diversi sui centesimi, e che quello scarto arriva in busta paga.

## 2. Le leve a fiscalità agevolata

È il modulo che oggi mostra e non calcola. Per ogni leva la pagina dice cosa impedisce di metterci un numero, e quell'elenco è derivato dai dati.

**Da agganciare per prime: welfare aziendale e previdenza complementare.** Sono le uniche due leve senza ostacoli nei dati. Il welfare aziendale è un'esclusione piena dal reddito senza tetto quantitativo, e per calcolarlo basta chiedere l'importo. La previdenza complementare è una deduzione entro un plafond di 5.300 euro che somma il contributo del lavoratore e quello del datore, e il rulebook ha sia il plafond sia l'aliquota del contributo di solidarietà. Entrambe hanno bisogno di un solo input in più.

**Poi i fringe benefit.** Il rulebook ha tre soglie: quella ordinaria di 258,23 euro, e le due della deroga in vigore per il triennio, 1.000 euro senza figli a carico e 2.000 con figli. Il regime in vigore è dichiarato nel rulebook, quindi la scelta che resta da fare è una sola, sui figli a carico. Il comportamento è a scalino secco: superata la soglia, l'intero importo torna a fare reddito, e non la sola eccedenza. È il tipo di soglia che un calcolatore deve mostrare, perché un euro in più costa centinaia di euro di netto.

**Buoni pasto, trasferte, auto aziendale.** Ognuna ha bisogno di due o tre risposte in più: carta o elettronico, giorni fuori dal comune e Italia o estero, alimentazione dell'auto e data del contratto. Sono domande che un form può fare, e che il prodotto oggi non fa perché chiede solo la RAL.

**Il premio di risultato** ha un parametro dichiarato senza valore, il tetto in caso di coinvolgimento paritetico dei lavoratori, e richiede di sapere se esiste un contratto di secondo livello depositato e quale era il reddito dell'anno precedente. È l'ultima da agganciare.

Aggiungere queste leve al calcolo significa aggiungere istituti al rulebook con il loro punto di innesto, e il modulo se ne accorge da solo: il campo che oggi dichiara il modulo non calcolabile diventa vero quando un istituto nomina una leva fra le proprie grandezze.

## 3. Lavoro sul motore

### La mensilità aggiuntiva

Oggi il netto mensile medio è il netto annuo diviso per il numero di mensilità. In busta paga la tredicesima è tassata a parte e le detrazioni non spettano di nuovo su di essa. Modellarlo significa passare da un motore a periodo annuale a un motore a periodi di paga, che è il cambiamento più profondo di questo elenco. Sposta il netto fra i mesi e lascia invariato il totale annuo, quindi non tocca nessuno dei numeri che il prodotto mostra oggi come annuali.

### Il conguaglio di fine anno

Stesso discorso, e stessa dipendenza: senza periodi di paga non c'è conguaglio.

### Familiari a carico

Il rulebook non modella le detrazioni per carichi di famiglia. Sono un istituto agganciato al punto delle detrazioni, con bande che dipendono dal reddito complessivo e dal numero e dall'età dei familiari. Il motore non va toccato, servono l'istituto nel rulebook e due input in più.

### Altri rapporti di lavoro

Part-time, apprendistato, tempo determinato, dirigenti. Ognuno cambia qualcosa in un punto diverso della catena: il part-time fa entrare in gioco i minimali di retribuzione imponibile, che oggi il motore legge e dichiara come non applicati; l'apprendistato ha aliquote contributive proprie; i dirigenti hanno un fondo di previdenza diverso.

I minimali sono già nel rulebook con la loro fonte, e già oggi il prodotto dichiara di non applicarli e perché.

## 4. Manutenzione

### Come si applica una legge di bilancio

Oggi: si copia `rulebook/2026.json` in `2027.json`, si cambiano i valori che la legge cambia, si accendono e si spengono gli istituti, si aggiungono le fonti nuove, si lancia il validatore. Il codice non si tocca, e le tre viste si aggiornano insieme.

Quello che manca perché sia davvero un processo:

**Un banco di regressione fra anni.** Oggi i casi golden coprono i tre anni esistenti. Aggiungendo un anno servono i suoi casi, derivati dalle fonti prima di lanciare il motore e ricontrollati da una seconda mano, come è stato fatto per i tre attuali, così che il confronto non avvenga fra il codice e sé stesso.

**Un diff normativo assistito.** La macchina del tempo già dice quali unità di rulebook sono cambiate fra due anni e quanto pesa ciascuna sul netto. Serve il passo prima: partire dal testo della legge di bilancio e dire quali nodi del rulebook tocca. Oggi quel passo è lavoro umano di lettura.

**Un controllo sulle fonti che scadono.** Le delibere comunali si confermano ogni anno, le circolari INPS escono a gennaio con i valori nuovi, i portali cambiano URL. Un controllo periodico che verifica se gli indirizzi delle fonti rispondono ancora costa poco e trova il marcio prima che lo trovi un utente.

### La pagina

`index.html` pesa 774 KB, perché contiene i tre rulebook interi con tutte le fonti, i 39 casi golden con le derivazioni e i dieci moduli. Per un prototipo che deve funzionare aperto da `file://` senza rete è il prezzo giusto. Per un prodotto servono i rulebook caricati a richiesta, un anno alla volta, e i casi golden fuori dalla pagina o dietro una chiamata separata.

Il resto della struttura regge: nessuna dipendenza, nessun build, e il banco che verifica parola per parola che il codice incorporato sia quello del repository.

### Il rulebook come artefatto versionato

Il passo che il prototipo non arriva a dimostrare fino in fondo: il rulebook è un artefatto che si versiona, si valida in continua e si pubblica. Nove calcolatori che leggono lo stesso rulebook restano allineati per costruzione. Nove calcolatori che leggono nove copie del rulebook tornano al problema di partenza.

## 5. Cosa farei per primo

In ordine, con un'idea del peso.

1. **Malattia e maternità come voci singole.** È mezza giornata di ricerca su fonte INPS, e chiude il buco più grosso del costo azienda.
2. **I venti comuni più popolosi.** Lavoro di dati puro, nessuna riga di codice, e porta a venti i comuni coperti.
3. **Welfare aziendale e previdenza complementare nel calcolo.** Due istituti nel rulebook, due input nel form, e la vista Trattativa smette di mostrare le leve e comincia a usarle.
4. **I casi golden del 2027**, il giorno in cui esce la legge di bilancio. Scritti prima di toccare il rulebook.
5. **Il motore a periodi di paga.** È il più costoso, e va fatto solo se il prodotto deve rispondere alla domanda "quanto prendo a dicembre".
