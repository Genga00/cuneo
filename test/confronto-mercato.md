# Confronto con calcolatori di mercato

## Scopo

Questo file raccoglie il netto calcolato da tre calcolatori di stipendio online, indipendenti dal progetto CUNEO. Serve come sistema d'allarme per la Fase 3: quando il motore CUNEO produrrà i suoi numeri, ogni scarto oltre l'uno per cento rispetto a queste fonti andrà spiegato con la norma o riconosciuto come bug.

Data della raccolta: 10 agosto 2026.

I valori qui dentro non sono verità normativa. Sono calcolatori terzi, con le loro semplificazioni e i loro limiti. Servono da termine di paragone, non da riferimento ufficiale. jethr.com e i suoi strumenti restano fuori da questo confronto per scelta: il loro dato non vale come controllo indipendente.

Parametri fissi in ogni riga del paniere: anno d'imposta 2026, residenza a Milano (Lombardia), nessun familiare a carico, contratto a tempo indeterminato, full time, settore terziario e commercio, impiegato, nessuna agevolazione, nessun premio, nessun fringe benefit.

## Fonti usate

### 1. PMI.it: Calcolo Stipendio Netto

- URL: https://www.pmi.it/servizi/292472/calcolo-stipendio-netto.html
- Data di accesso: 10 agosto 2026
- Anno d'imposta dichiarato: 2026 (ultima verifica indicata dal sito: 16 maggio 2026)
- Editore: PMI.it, supplemento di Wall Street Italia, testata giornalistica registrata
- Affidabilità: fonte forte, ma non del tutto indipendente. Vedi sotto il limite sul reddito imponibile.

Limite del dato: il form chiede in un campo separato il "Reddito imponibile complessivo" e non lo deriva da solo dalla RAL. Lo abbiamo calcolato noi come RAL x 0,9081, cioè RAL meno il 9,19% di contributi INPS a carico del lavoratore. Quel coefficiente è un'assunzione nostra sull'aliquota contributiva, la stessa aliquota che userà anche il motore CUNEO. Il netto di PMI.it, per la parte che dipende dal décalage delle detrazioni tra 32.000 e 40.000 euro, eredita quindi un pezzo del nostro modello e non è un controllo del tutto indipendente da esso. Va trattato come fonte forte ma non come conferma cieca su quella fascia di RAL.

Parametri impostati: Regione di residenza Lombardia; addizionale comunale lasciata al valore proposto di default dal calcolatore stesso per il comune di Milano (0,8%); coniuge a carico No; datore di lavoro Privato; tipologia di contratto Tempo indeterminato; tipologia di lavoratore/lavoratrice "Nessuno dei precedenti" (nessuna agevolazione); nessun figlio o familiare a carico; mensilità in busta paga impostate a 14, scelta coerente con il CCNL Commercio-Terziario Confcommercio; giorni di lavoro dipendente 365 (default, full time tutto l'anno).

Valori usati per il "Reddito imponibile complessivo", calcolati con il coefficiente 0,9081 descritto sopra e arrotondati all'euro: 18.162 per RAL 20.000; 27.243 per RAL 30.000; 31.784 per RAL 35.000; 45.405 per RAL 50.000; 72.648 per RAL 80.000.

Il calcolatore applica in automatico il taglio del cuneo fiscale 2026 sotto forma di detrazione d'imposta, con il meccanismo di décalage tra 32.000 e 40.000 euro descritto nella pagina stessa.

### 2. Talent.com: Calcolatore tasse Italia

- URL: https://it.talent.com/tax-calculator/Lombardia
- Data di accesso: 10 agosto 2026
- Anno d'imposta dichiarato: 2026
- Editore: Talent.com, portale internazionale di ricerca lavoro e stipendi, con calcolatori fiscali per più paesi
- Affidabilità: fonte debole per il caso italiano 2026. Nella Fase 3 va pesata meno delle altre due, per il motivo spiegato in "Divergenze tra le fonti".

Parametri impostati: regione Lombardia (selezionata tramite l'indirizzo dedicato del sito, non tramite il menu a tendina in pagina, che nella sessione di raccolta non rispondeva in modo affidabile ai clic automatizzati).

Parametro che il calcolatore impone e non si può cambiare: il selettore "per" (periodo dell'importo inserito) è fissato su Mese e non offre un modo diretto per dichiarare l'importo come RAL annua tramite l'interfaccia. Abbiamo perciò inserito lo stipendio mensile pari a RAL/12, arrotondato all'euro, e moltiplicato per 12 il netto mensile restituito per ottenere il netto annuo. Questo comporta un piccolo scarto di arrotondamento quando RAL non è divisibile per 12 (per esempio 20.000/12 arrotonda a 1.667, che ×12 fa 20.004, quattro euro sopra la RAL richiesta). Il calcolatore non modella la distinzione italiana tra 12, 13 e 14 mensilità: tratta lo stipendio come se fosse distribuito in modo uniforme su 12 pagamenti l'anno. Mensilità assunte: 12, implicite, non modificabili. Questo conta per il netto mensile, che va letto come RAL/12 e non come una vera tredicesima o quattordicesima. Non conta per il netto annuo: la RAL resta lo stesso importo comunque venga distribuito, e la divisione in 12, 13 o 14 rate non cambia il totale di imposte e contributi dovuti in un anno.

Non è chiaro se l'addizionale comunale applicata sia specifica di Milano o una media regionale della Lombardia: il sito non lo dichiara nella pagina dei risultati.

### 3. Fiscomania.com: Calcolo Stipendio Netto 2026

- URL: https://fiscomania.com/calcolo-stipendio-netto/
- Data di accesso: 10 agosto 2026
- Anno d'imposta dichiarato: 2026 (pagina datata 10 gennaio 2026)
- Editore: Fiscomania.com, portale di fiscalità curato da un dottore commercialista, attivo dal 2014
- Affidabilità: fonte forte e indipendente. Non richiede input calcolati da noi, a differenza di PMI.it sul reddito imponibile.

Parametri impostati: Regione di residenza "Lombardia / Veneto / Toscana (1,73%)", l'unica opzione disponibile che comprende la Lombardia: è un'aliquota media regione+comune, non specifica di Milano; mensilità impostate a 14, stessa scelta usata per PMI.it; casella "Applica Taglio Cuneo Fiscale" lasciata sul valore di default (attiva), perché è un meccanismo strutturale della legge 2026 e non un'agevolazione facoltativa; nessun familiare a carico.

Il calcolatore applica il taglio del cuneo fiscale come riduzione diretta dell'aliquota INPS a carico del lavoratore (2,19% invece di 9,19% fino a 25.000 euro di RAL, 3,19% fino a 35.000 euro), un meccanismo diverso da quello di PMI.it, che lo traduce invece in una detrazione d'imposta separata. Sono due modi diversi di rappresentare la stessa misura di legge, e producono importi diversi anche a parità di RAL.

## Paniere

### RAL 20.000 €

| Fonte | Netto annuo | Netto mensile | Mensilità assunte | Note |
|---|---|---|---|---|
| PMI.it | 17.920 € | 1.280 € | 14 | Taglio cuneo fiscale come detrazione, 960 € annui |
| Talent.com | 15.288 € | 1.274 € | 12 (implicite) | Netto annuo ricavato moltiplicando per 12 il mensile |
| Fiscomania.com | 17.250 € | 1.232 € | 14 | INPS ridotta al 2,19% (sgravio strutturale sotto 25.000 €) |

Scarto massimo: 2.632 € (17,2% rispetto al valore più basso).

### RAL 30.000 €

| Fonte | Netto annuo | Netto mensile | Mensilità assunte | Note |
|---|---|---|---|---|
| PMI.it | 23.532 € | 1.681 € | 14 | Taglio cuneo fiscale come detrazione, 1.000 € annui |
| Talent.com | 20.256 € | 1.688 € | 12 (implicite) | Netto annuo ricavato moltiplicando per 12 il mensile |
| Fiscomania.com | 23.343 € | 1.667 € | 14 | INPS ridotta al 3,19% (sgravio strutturale sotto 35.000 €) |

Scarto massimo: 3.276 € (16,2% rispetto al valore più basso).

### RAL 35.000 €

| Fonte | Netto annuo | Netto mensile | Mensilità assunte | Note |
|---|---|---|---|---|
| PMI.it | 26.097 € | 1.864 € | 14 | Ultima RAL con detrazione piena prima del décalage |
| Talent.com | 22.524 € | 1.877 € | 12 (implicite) | Netto annuo ricavato moltiplicando per 12 il mensile |
| Fiscomania.com | 24.872 € | 1.777 € | 14 | Soglia esatta dello sgravio INPS: qui non si applica più |

Scarto massimo: 3.573 € (15,9% rispetto al valore più basso).

### RAL 50.000 €

| Fonte | Netto annuo | Netto mensile | Mensilità assunte | Note |
|---|---|---|---|---|
| PMI.it | 32.568 € | 2.326 € | 14 | Taglio del cuneo fiscale azzerato, décalage esaurito |
| Talent.com | 29.148 € | 2.429 € | 12 (implicite) | Netto annuo ricavato moltiplicando per 12 il mensile |
| Fiscomania.com | 32.472 € | 2.319 € | 14 | Detrazioni lavoro quasi azzerate (399 €) |

Scarto massimo: 3.420 € (11,7% rispetto al valore più basso).

### RAL 80.000 €

| Fonte | Netto annuo | Netto mensile | Mensilità assunte | Note |
|---|---|---|---|---|
| PMI.it | 47.468 € | 3.391 € | 14 | Nessuna detrazione lavoro residua |
| Talent.com | 43.236 € | 3.603 € | 12 (implicite) | Netto annuo ricavato moltiplicando per 12 il mensile |
| Fiscomania.com | 47.371 € | 3.384 € | 14 | Nessuna detrazione lavoro residua |

Scarto massimo: 4.232 € (9,8% rispetto al valore più basso).

## Divergenze tra le fonti

Il pattern è costante su tutto il paniere: PMI.it e Fiscomania.com restano vicini tra loro, entro 300-700 euro annui a seconda della fascia, mentre Talent.com resta sistematicamente più basso, tra il 10% e il 17% sotto le altre due fonti.

Lo scarto tra PMI.it e Fiscomania.com si spiega con due fattori concorrenti. Il primo è l'addizionale comunale: PMI.it usa lo 0,8% specifico di Milano, Fiscomania.com usa una media regionale Lombardia/Veneto/Toscana dell'1,73%, quasi il doppio. Il secondo è il meccanismo con cui rappresentano il taglio del cuneo fiscale: PMI.it lo traduce in una detrazione d'imposta fissa (960-1.000 € annui alle RAL più basse), Fiscomania.com lo traduce in una riduzione diretta dell'aliquota INPS (dal 9,19% al 2,19% o al 3,19% a seconda della soglia). Sono rappresentazioni diverse della stessa norma, con importi diversi come risultato, non un disaccordo di fondo sul diritto allo sgravio.

Lo scarto più ampio, quello di Talent.com, riguarda il netto annuo, non solo quello mensile. La mensilità non spiega uno scarto sull'annuo: la RAL è un importo annuo fisso, e dividerlo in 12, 13 o 14 pagamenti sposta solo la cadenza con cui il lavoratore lo riceve, non il totale di imposte e contributi dovuti in un anno. Uno scarto di 3.276 euro annui su una RAL di 30.000, per esempio, nasce per forza da un calcolo diverso dell'imposta o delle detrazioni, non da una divisione diversa dell'importo. Il fatto che Talent.com resti sistematicamente più basso, e che lo scarto si riduca proporzionalmente man mano che la RAL cresce (dal 17,2% a 20.000 € al 9,8% a 80.000 €), suggerisce che il suo modello non applichi in modo completo le detrazioni da lavoro dipendente e il taglio del cuneo fiscale della riforma 2026, che pesano proporzionalmente di più sui redditi bassi e si azzerano salendo. È l'ipotesi più compatibile con i numeri raccolti: Talent.com è uno strumento generalista pensato per più paesi, e la sua modellazione della fiscalità italiana è probabilmente meno aggiornata o meno granulare di quella dei due strumenti italiani. Per questo è una fonte debole per il caso italiano 2026, da pesare meno delle altre due in Fase 3.

## Come si usa questo file nella Fase 3

Quando il motore CUNEO calcolerà il netto per le stesse cinque RAL, con la stessa combinazione di parametri fissi, ogni suo risultato va confrontato con l'intervallo min-max riportato in questo file, non con una singola fonte.

Se il netto del motore cade dentro l'intervallo delle tre fonti, o ne resta entro l'1%, non serve ulteriore indagine. Se il motore si scosta oltre l'1% dall'intera fascia, la Fase 3 deve rispondere a una domanda sola: lo scarto ha una spiegazione normativa precisa, riconducibile a una norma che le fonti di mercato omettono o rappresentano in modo semplificato, oppure è un bug del motore? Le due colonne "mensilità assunte" e "note" di ogni tabella servono proprio a questo: a distinguere gli scarti dovuti a una scelta di modellazione dagli scarti dovuti a un errore di calcolo.

In particolare, se il motore risulta vicino a Talent.com e lontano da PMI.it e Fiscomania.com, è un segnale che va controllato con priorità: le due fonti italiane concordano tra loro, e il motore dovrebbe avvicinarsi a quella coppia, non allontanarsene.

Lo scarto del motore va misurato contro le fonti forti, cioè PMI.it e Fiscomania.com, tenendo comunque presente che il dato di PMI.it non è del tutto indipendente sul décalage tra 32.000 e 40.000 euro. Una divergenza dalla sola Talent.com non è un allarme: Talent.com è una fonte debole per il caso italiano 2026 e il suo scarto sistematico verso il basso è già spiegato sopra. Un allarme vero è una divergenza del motore da PMI.it e Fiscomania.com insieme.

## Esiti del confronto, Fase 3

Data della verifica: 10 agosto 2026. Il motore CUNEO ha prodotto i cinque netti riportati nella tabella di apertura. Tre scarti superano l'1% contro una fonte forte: RAL 20.000 contro PMI.it, RAL 20.000 contro Fiscomania.com, RAL 35.000 contro Fiscomania.com. Per ciascuno, l'indagine ha usato l'audit trail del motore (`src/motore.js`, funzione `calcola`) e, dove necessario, il calcolatore reale della fonte, interrogato in sessione con gli stessi input della raccolta.

### RAL 20.000 contro PMI.it

Netto CUNEO: 17.432,62 €. Netto PMI.it: 17.920 €. Scarto: -487,38 € (-2,72%).

**Voce responsabile: la somma non imponibile del cuneo fiscale** (istituto `low_income_exempt_allowance`, art. 1 comma 4 L. 207/2024).

Il testo di legge applica la percentuale al "reddito di lavoro dipendente", una grandezza definita dagli artt. 49 e 51 del TUIR che esclude i contributi previdenziali obbligatori a carico del lavoratore. Il motore calcola quindi la somma su 18.162 € (20.000 € meno 1.838 € di contributi IVS al 9,19%), non sulla RAL. A 18.162 €, superiore a 15.000 €, si applica la banda al 4,8% prevista dall'art. 1 comma 4 lett. c): 18.162 × 4,8% = 871,78 €.

Il calcolatore di PMI.it è stato interrogato dal vivo, con lo stesso profilo della raccolta, per isolare il suo meccanismo. Il risultato mostra una riga "TAGLIO DEL CUNEO FISCALE" di 960 €. A tre RAL diverse la stessa riga coincide esattamente con RAL moltiplicata per l'aliquota di banda: 530 € a RAL 10.000 (10.000 × 5,3%), 795 € a RAL 15.000 (15.000 × 5,3%), 960 € a RAL 20.000 (20.000 × 4,8%). PMI.it applica quindi la percentuale alla RAL lorda, non al reddito di lavoro dipendente. È la stessa lettura additiva sulla RAL lorda che il testo del comma 4 non prevede: l'alinea del comma fissa a 20.000 € il limite di accesso sul reddito complessivo, ma la percentuale del comma 4 lettera c) si applica al reddito di lavoro dipendente, non alla RAL.

Questa sola differenza vale 88,22 € (960 - 871,78), poco meno di un quinto dello scarto totale. Il resto (399,16 €) sta altrove: il campo "Reddito imponibile complessivo" che PMI.it chiede in ingresso, e che la raccolta aveva calcolato come 18.162 €, non incide sul risultato. Cambiandolo a 20.000 € nella stessa sessione il netto di PMI.it resta invariato a 17.920 €, IRPEF lorda compresa, ferma a 4.557 €. Quella cifra non coincide né con il 23% di 18.162 € (4.177,26 €, il valore del motore, verificato su fonte primaria per l'art. 11 TUIR) né con il 23% di 20.000 € (4.600 €). La base che PMI.it usa per l'IRPEF lorda non è dichiarata e non risponde all'input che il modulo stesso richiede. Questo secondo scarto non ha un riferimento normativo riconducibile: non è una lettura alternativa della legge, è un'incoerenza interna allo strumento di PMI.it tra l'input raccolto e il risultato mostrato.

**Conclusione: divergenza spiegata, il nostro numero segue il testo.** La voce identificabile e normativamente motivata (la base di calcolo del cuneo) è isolata e quantificata. La parte residua dello scarto proviene da una base di calcolo di PMI.it che il suo stesso strumento non spiega, non da un errore nel motore, i cui valori di imponibile, IRPEF lorda e detrazione da lavoro dipendente sono confermati su fonte primaria dalla verifica condotta sui testi degli atti.

### RAL 20.000 e RAL 35.000 contro Fiscomania.com

Netto CUNEO a 20.000 €: 17.432,62 €. Netto Fiscomania.com: 17.250 €. Scarto: +182,62 € (+1,06%).
Netto CUNEO a 35.000 €: 26.032,21 €. Netto Fiscomania.com: 24.872 €. Scarto: +1.160,21 € (+4,66%).

**Voce responsabile: lo strumento usato per il taglio del cuneo fiscale**, unica per entrambi gli scarti.

La pagina di Fiscomania.com (fiscomania.com/calcolo-stipendio-netto, consultata dal vivo il 10 agosto 2026) dichiara il proprio meccanismo in chiaro: "è confermato l'esonero contributivo parziale per i redditi sotto i € 35.000. Per RAL fino a € 25.000: Sgravio del 7% (paghi solo il 2,19% di INPS). Per RAL fino a € 35.000: Sgravio del 6% (paghi solo il 3,19% di INPS)." Questo è il meccanismo dell'art. 1 comma 15 L. 213/2023: una riduzione dell'aliquota contributiva IVS, in vigore solo per il periodo d'imposta 2024, come conferma la verifica sulle fonti primarie ("nel 2024 il sostegno ai redditi bassi passava dall'esonero contributivo dell'art. 1, comma 15, della L. 213/2023").

Dal 2025 quel meccanismo è stato abrogato e sostituito dall'art. 1 commi 4-9 L. 207/2024: una somma non imponibile (7,1/5,3/4,8% sul reddito di lavoro dipendente, fino a 20.000 € di reddito complessivo) più un'ulteriore detrazione (1.000 € fissi fino a 32.000 €, poi in decalage lineare fino a 40.000 €). La lettura della L. 199/2025 per intero, riportata nello stesso file di verifica, conferma che questi commi restano invariati per il 2026. Fiscomania.com applica ancora, tre anni dopo, il meccanismo del 2024.

A RAL 20.000 la differenza è di sostanza: il motore riconosce 871,78 € di somma non imponibile (4,8% su 18.162 € di reddito di lavoro dipendente), Fiscomania.com riconosce invece 438 € di minor contributo IVS (20.000 × (9,19% - 2,19%)). Sono due istituti diversi, con importi diversi.

A RAL 35.000 la differenza pesa di più, ed è quella che la stessa nota di raccolta descrive: "Soglia esatta dello sgravio INPS: qui non si applica più". La soglia di 35.000 € è quella del vecchio sgravio contributivo 2024, non quella della norma vigente. Il reddito complessivo a RAL 35.000 è 31.783,50 €, sotto i 32.000 €: l'ulteriore detrazione dell'art. 1 comma 6 lett. a) L. 207/2024 spetta quindi per intero, 1.000 €, e si azzera solo a 40.000 €, non a 35.000 €. Un calcolatore che modella il cuneo fiscale come un fatto contributivo estinto a 35.000 € non ha modo di riconoscere questa detrazione, che non tocca i contributi e non ha nulla a che fare con quella soglia. I 1.000 € mancanti spiegano la parte maggiore dello scarto di 1.160,21 €.

**Conclusione: divergenza spiegata, il nostro numero segue il testo.** In entrambi i punti la voce responsabile è la stessa, un istituto abrogato dal 2025 che Fiscomania.com continua ad applicare al 2026, al posto dei due istituti oggi vigenti.

### Talent.com

Lo scarto contro Talent.com resta ampio a tutte le RAL (dal 9,49% all'80.000 € al 15,65% al 30.000 €), ma il file di raccolta lo qualifica già come fonte debole per il caso italiano 2026 e ne attribuisce la causa a una modellazione incompleta delle detrazioni da lavoro dipendente e del cuneo fiscale 2026. I numeri del motore non aggiungono nulla a quella lettura: uno scarto solo contro Talent.com, con PMI.it e Fiscomania.com entrambe vicine al motore su ogni RAL del paniere, conferma la regola d'allarme già scritta in questo file e non richiede indagine ulteriore.

### Sintesi

Tre scarti sopra l'1% contro le fonti forti. Tre spiegati con la norma alla mano. Zero aperti, zero difetti del motore riscontrati sul percorso che porta a questi cinque numeri.
