# Assunzioni e semplificazioni

Ogni riga di questo documento è visibile anche nel prodotto. La pagina ha un blocco chiamato "Registro delle assunzioni" che raccoglie le stesse voci direttamente dal rulebook e dall'audit trail del motore, con le stesse parole. Tenerle in un posto solo evita che le due versioni si scostino al primo aggiornamento.

Le voci sono 37 per l'anno 2026. Questo file le raggruppa e aggiunge, per ognuna, quanto pesa sul risultato.

---

## 1. Il profilo modellato

Il motore calcola un caso solo, dichiarato nel rulebook alla voce `case_profile`:

> Lavoratore dipendente privato, tempo indeterminato, full time, CCNL Terziario Distribuzione e Servizi Confcommercio, residente a Milano, iscritto INPS dopo il 31 dicembre 1995, nessun familiare a carico. Azienda con più di quindici dipendenti, sede Milano.

Da questo profilo discendono sei assunzioni.

**Il massimale contributivo si applica.** Vale per chi si è iscritto all'INPS senza anzianità anteriore al 1996, e il profilo lo assume. Sotto i 122.295 euro di RAL, che è il massimale del 2026, non cambia niente. Sopra quella soglia la contribuzione IVS si ferma e il netto cresce più in fretta. Un profilo con anzianità ante 1996 pagherebbe contributi su tutta la RAL, e il motore accetta l'input che lo distingue.

**Il reddito complessivo coincide con l'imponibile fiscale.** Nessun altro reddito, nessun onere deducibile. È l'assunzione che pesa di più fra queste sei, perché le bande delle detrazioni e delle misure sul cuneo guardano al reddito complessivo: un secondo reddito da 5.000 euro a RAL 30.000 farebbe uscire il profilo dalla banda dell'ulteriore detrazione piena.

**Il rapporto dura l'intero anno**, quindi il ragguaglio ai giorni vale uno. Il motore accetta comunque un numero di giorni diverso e ragguaglia le detrazioni: un rapporto di 200 giorni a RAL 30.000 produce 22.049,34 euro di netto invece di 23.425,52.

**Nessun fringe benefit e nessuna somma esclusa dall'imponibile fiscale ma inclusa in quello contributivo.** Il motore calcola su una RAL pulita. È questa la ragione per cui le leve a fiscalità agevolata restano ferme, e il punto 5 la riprende per intero.

**Il numero di mensilità è un parametro del contratto, con default 14.** Vedi il punto 3.

**La mensilità aggiuntiva segue regole proprie, e il motore non le modella.** Il netto mensile medio è il netto annuo diviso per il numero di mensilità scelto. In busta paga la tredicesima è tassata a parte, e le detrazioni per lavoro dipendente, rapportate ai giorni del periodo di paga, non spettano di nuovo su di essa. La differenza sposta il netto fra un mese e l'altro e lascia invariato il totale annuo, che è la grandezza su cui il motore risponde. Chi cerca l'importo esatto della busta di dicembre non lo trova qui.

## 2. Le convenzioni di calcolo

Sono nove, dichiarate nel nodo `conventions` di ogni rulebook. Sette su nove sono decisioni di prodotto senza una fonte primaria che le fissi, ed è il gruppo di scelte più fragile del progetto. Stanno scritte per esteso perché due implementazioni che scelgono in modo diverso producono numeri diversi sui centesimi, e senza dichiararle quello scarto resta inspiegabile.

Quattro riguardano l'arrotondamento, e valgono centesimi.

Si arrotonda al centesimo l'importo cumulato a ciascuno dei sei punti della catena, subito dopo averlo calcolato, e gli istituti agganciati allo stesso punto non si arrotondano separatamente. Sul mezzo centesimo si va verso l'alto: 0,005 diventa 0,01. Le addizionali locali fanno eccezione e si arrotondano ciascuna per conto proprio, perché regionale e comunale sono due prelievi verso due enti diversi e in busta paga compaiono su due righe. Il rulebook, infine, riporta la cifra esatta pubblicata dalla fonte anche quando ha più di due decimali, e non la pre-arrotonda per farla combaciare con il passo: l'arrotondamento appartiene al motore.

Nessuna fonte primaria fissa niente di tutto questo. Riflette la prassi dei sostituti d'imposta e quella contabile. Se un giorno il motore dovesse esporre il dettaglio riga per riga di una busta paga, con arrotondamento di ogni singola voce, la prima delle quattro andrebbe rivista.

**365 giorni per il ragguaglio.** Art. 13 comma 1 TUIR, letto su un mirror e non su Normattiva, quindi lo stato resta non confermato. Con il rapporto annuale intero non cambia niente.

**Le soglie mensili dell'esonero 2024 sono parametrate su tredici mensilità.** Circolare INPS n. 11 del 16 gennaio 2024, confermata da tre fonti professionali indipendenti che riportano la stessa regola. Tredicesima e quattordicesima restano escluse dal beneficio. Vale per il solo 2024, l'unico anno in cui l'esonero è acceso. Resta aperta la ripartizione esatta della contribuzione IVS fra mesi ordinari e mensilità aggiuntive, dichiarata invece che stimata.

**Il trattamento integrativo si ragguaglia anche nella seconda fascia.** Art. 1 comma 2 D.L. 3/2020: "Il trattamento integrativo di cui al comma 1 è rapportato al periodo di lavoro". Il comma non distingue fra le due fasce del comma 1. Una lettura diversa è possibile, e ho scelto quella più aderente al testo e più prudente: senza ragguaglio un rapporto breve nella fascia 15.000-28.000 riceverebbe l'intero importo fino a 1.200 euro invece di una quota proporzionale. Sul caso base, con l'anno intero, non cambia niente. Sui rapporti brevi cambia parecchio.

La nona è il numero di mensilità, che sta nel punto 3 perché è anche un campo modificabile.

### Due regole aggiunte in Fase 7, entrambe non confermate

Le ha fatte emergere la verifica avversariale, e correggono due difetti veri. Entrambe stanno nel rulebook con la loro norma e nessuna delle due è stata verificata leggendo il testo dell'atto: lo stato resta **non confermato**, e il badge in pagina lo dice.

**Le addizionali sono dovute solo se l'IRPEF, al netto delle detrazioni, risulta dovuta** (`local_surtaxes.due_only_if_net_income_tax_due`, art. 50 comma 2 D.Lgs. 446/1997 e art. 1 comma 4 D.Lgs. 360/1998). Prima della Fase 7 il motore le tratteneva comunque: su una RAL di 9.360 nel 2026 addebitava 104,55 euro di addizionale regionale a fronte di un'imposta netta pari a zero. Due casi golden contenevano lo stesso errore e ora sono riscritti dalla norma, con la derivazione che dice cosa è cambiato e perché.

**Il massimale della base contributiva si ferma alla quota IVS** (`employer_contributions.ceiling_applies_to_components`, art. 2 comma 18 L. 335/1995). Prima della Fase 7 il modulo del costo azienda lo applicava all'intera aliquota datoriale aggregata, al premio INAIL e al contributo aggiuntivo TFR, e sopra la soglia il moltiplicatore del costo crollava da 1,3048 a 1,1491: a RAL 250.000 mancavano 8.517,92 euro. NASpI, CUAF, malattia, maternità, Fondo di Garanzia, CIGS e INAIL non hanno massimale e restano dovuti su tutta la retribuzione. Sotto la soglia nessun risultato precedente si è mosso di un centesimo.

## 3. I parametri che si possono cambiare

Tre valori non hanno una risposta unica e vera. La scelta era fra rispondere "non calcolabile" e mettere un numero nel codice senza dirlo. Il prodotto ne fa una terza: li espone come campi modificabili, con il default, la fonte e lo stato di verifica accanto al numero, e chi conosce il valore reale della propria azienda lo corregge.

**Aliquota contributiva datoriale aggregata, default 29,58 per cento.** Il commercio non ha un'aliquota datoriale unica: dipende dalla dimensione, dal fondo di solidarietà, dagli accordi. Il default è la somma delle voci dell'Allegato n. 1 alla circolare INPS n. 117 del 2022 per il profilo del caso base. Un punto di aliquota vale 300 euro all'anno su RAL 30.000, ed è il parametro più pesante fra quelli configurabili.

Le sette componenti che il rulebook dichiara singolarmente sommano, con la quota CIGS a carico del datore, al 26,90 per cento. I 2,68 punti che mancano per arrivare al 29,58 sono malattia e maternità, che il rulebook porta a valore nullo come voci singole e stima solo dentro l'aggregato. È il punto meno solido del costo azienda, e il registro delle assunzioni lo mostra in pagina.

**Tasso INAIL, default 0,4 per cento.** Voce di tariffa 0722, Gestione Tariffaria Terziario, tasso medio fissato dal D.M. 27 febbraio 2019. Il tasso reale di un'azienda dipende dalla lavorazione e dall'oscillazione per andamento infortunistico. Su RAL 30.000 vale 120 euro all'anno.

**Numero di mensilità, default 14 (decisione D-B).** "Annuo diviso dodici" è una scelta, e il CCNL Terziario ne prevede quattordici. La Fase 0 non ha raccolto un URL citabile per il testo del CCNL che fissa il numero, quindi il default resta a fonte non confermata e selezionabile fra 12, 13 e 14. Il netto annuo non cambia. Il mensile a RAL 30.000 va da 1.952,13 euro su dodici mensilità a 1.801,96 su tredici e 1.673,25 su quattordici, e l'etichetta in pagina dice sempre su quante.

## 4. I parametri letti e non applicati

Quattordici parametri stanno nel rulebook, il motore li legge, e il calcolo di questo caso non li usa. Ognuno porta nell'audit trail il proprio valore e il motivo per cui resta fuori, così chi legge distingue un dato assente da un dato inapplicabile.

Sette sono le componenti datoriali già sommate dentro l'aliquota aggregata: IVS, NASpI, fondi interprofessionali, CUAF, Fondo di Garanzia TFR, malattia, maternità. Applicarle di nuovo raddoppierebbe la voce. Sono dichiarate per rendere leggibile la composizione dell'aggregato, ed è così che si vede il buco dei 2,68 punti descritto sopra. Alla stessa famiglia appartiene la quota CIGS: per un'azienda con più di quindici dipendenti lo 0,60 per cento a carico del datore è già nell'aggregato, e le fasce dimensionali fino a 5, fino a 15 e da 16 a 50 dipendenti restano non confermate e comunque fuori dal profilo.

Il minimale giornaliero e quello mensile di retribuzione imponibile valgono 58,13 e 1.511,38 euro nel 2026. Un profilo a retribuzione mensile ordinaria non ci scende mai sotto, quindi il motore non innalza la base imponibile. Diventerebbero rilevanti su un part-time, che oggi è fuori scope.

Il minimale e il massimale convenzionale INAIL sono assenti nel rulebook e dichiarati come tali. Il premio è calcolato sulla base contributiva senza applicarli.

Resta la rivalutazione del TFR, 1,5 per cento fisso più il 75 per cento della variazione ISTAT. Nel rulebook c'è. Quello che manca è il fondo accantonato negli anni precedenti, che un calcolo a periodo singolo non riceve in ingresso, e il prodotto lo dichiara.

## 5. Le leve a fiscalità agevolata: mostrate, non calcolate

Il rulebook dichiara otto leve con le loro soglie, le loro aliquote e gli estremi degli atti: fringe benefit, welfare aziendale, buoni pasto, premio di risultato, previdenza complementare, trasferte, auto aziendale in uso promiscuo, rimborso locazione per lavoratori trasferiti. Il prodotto le mostra e non ne calcola l'effetto.

La decisione era prevista dal mandato con una motivazione: "se le soglie restano non confermate dopo la verifica delle fonti, mostra e spiega senza calcolare". Quella motivazione non regge più, e vale la pena dirlo. Delle diciannove fra soglie e aliquote del 2026, sedici hanno fonte primaria citata da secondarie concordanti. Le ragioni vere sono altre due.

**La prima è il caso.** Il profilo assume nessun fringe benefit e nessuna somma esclusa dall'imponibile. Accendere una leva cambia il caso che il motore calcola invece di affinare il calcolo di questo.

**La seconda è il dato che manca all'ingresso.** Il prodotto chiede la RAL. Quasi ogni leva ha più di una soglia o più di una aliquota, e quale si applica dipende da un fatto che il caso non dichiara: quanti figli a carico per il tetto dei fringe benefit, buono pasto di carta o elettronico, alimentazione dell'auto e data del contratto, esistenza di un contratto di secondo livello depositato per il premio di risultato. Un motore che scegliesse da solo la risposta mancante produrrebbe un numero verosimile e non verificabile.

Il prodotto dice, per ogni leva, cosa impedisce di metterci un numero. Tre parametri sono dichiarati senza valore: il tetto del premio di risultato in caso di coinvolgimento paritetico, il fattore per i rimborsi misti di trasferta, il tetto annuo del rimborso locazione. Due leve non hanno nessun ostacolo nei dati, il welfare aziendale e la previdenza complementare, e restano fuori dal conto solo per l'assunzione del caso. Sono le due che una versione successiva aggancerebbe per prime, e `ROADMAP.md` parte da lì.

Una nota che ho lasciato dov'era: per l'auto aziendale, le maggiorazioni per i veicoli oltre i cinque anni e per gli optional stanno in uno schema di decreto correttivo non ancora convertito in legge, e il rulebook dice di non applicarle.

## 6. Fuori scope

Dichiarato in pagina, sotto il calcolatore.

Apprendistato, part-time, dirigenti, tempo determinato, CCNL diversi dal Terziario, regimi agevolati per impatriati e ricercatori, conguaglio di fine anno, meccanica di acconto e saldo delle addizionali comunali e regionali, TFR erogato in busta paga, straordinari, trasferte, familiari a carico, calcolo puntuale della mensilità aggiuntiva.

Il rulebook contiene le addizionali di una regione e di un comune, la Lombardia e Milano. La struttura regge un registro più ampio senza modifiche al codice, e riempirlo è lavoro di dati.

## 7. Dove queste assunzioni si vedono

In pagina, nel blocco "Registro delle assunzioni" in fondo alla colonna del risultato. Ogni voce porta il percorso del nodo nel rulebook, il punto della catena che tocca quando ne tocca uno, il badge con lo stato di verifica della fonte e il link alla norma.

Da riga di comando:

```bash
node test/run-assunzioni.js
```

Il banco verifica che il registro sia completo in entrambe le direzioni, che nessun testo sia stato riscritto rispetto alla fonte, e che l'elenco non cambi al variare della RAL. L'ultimo controllo serve a escludere semplificazioni che compaiono solo a certi redditi.
