# Fonti normative e stato di verifica

Il rulebook ha 408 parametri con fonte. Ognuno porta il riferimento all'atto, l'URL da cui è stato letto e uno stato di verifica, e quello stato viaggia dentro il risultato del calcolo fino allo schermo. Questo file raccoglie le norme che stanno sul percorso critico, cioè dentro il conto che produce il netto per una RAL qualsiasi, e dichiara i buchi che restano.

## Come sono assegnati gli stati

Tre stati.

**fonte primaria letta.** Il testo dell'atto è stato letto su fonte istituzionale, e la citazione testuale del passaggio che fissa il valore sta nei documenti di ricerca con articolo e comma.

**fonte primaria citata da secondarie concordanti.** Due fonti professionali indipendenti riportano lo stesso valore con gli estremi dell'atto. Una circolare istituzionale che riporta il testo di legge alla lettera resta una fonte che cita l'atto, e non vale come lettura diretta.

**non confermato.** Tutto il resto.

C'è un quarto stato, l'inferenza di continuità, per un valore riportato uguale all'anno precedente senza conferma. Nel rulebook ne resta uno.

| Stato | Parametri |
|---|---|
| fonte primaria letta | 100 |
| fonte primaria citata da secondarie concordanti | 228 |
| non confermato | 79 |
| inferenza di continuità | 1 |

Durante la verifica delle fonti primarie, due promozioni assegnate su una circolare che riportava il testo di legge sono state riportate allo stato corretto, e poi riguadagnate leggendo il testo in Gazzetta Ufficiale.

## Il percorso che ha funzionato

Normattiva e la pagina ELI della Gazzetta restano illeggibili via fetch, perché la pagina è un guscio JavaScript. I PDF dei supplementi ordinari sono scansioni senza layer testo.

Il percorso che ha sbloccato la verifica è un altro: `gazzettaufficiale.it` espone il testo in HTML statico articolo per articolo, attraverso le chiamate `vediMenuHTML` e `caricaArticolo`. Da lì sono stati letti i testi della L. 207/2024 e della L. 199/2025 parola per parola. Per il D.Lgs. 216/2023 ha funzionato la versione ELI dell'atto originale su Normattiva, che restituisce HTML statico completo di note con il testo previgente degli articoli modificati.

Altri percorsi utili: `agenziaentrate.gov.it` per i PDF delle circolari, letti come file locali; `inps.it` per gli allegati delle circolari sulle aliquote contributive; il portale del federalismo fiscale del Dipartimento delle Finanze per le addizionali regionali e comunali deliberate. `def.finanze.it` non ha mai risposto.

## Il percorso critico

Sono le tredici fonti distinte che il motore tocca calcolando il netto del caso base. Otto sono a fonte primaria letta.

### IRPEF, scaglioni e aliquote

| Anno | Fino a 28.000 | Fino a 50.000 | Oltre |
|---|---|---|---|
| 2024 | 23% | 35% | 43% |
| 2025 | 23% | 35% | 43% |
| 2026 | 23% | **33%** | 43% |

Art. 11 comma 1 TUIR nel testo modificato dall'art. 1 comma 2 L. 30 dicembre 2024 n. 207. Per il 2026, art. 1 comma 3 L. 30 dicembre 2025 n. 199, che sostituisce "35 per cento" con "33 per cento" nella lettera b).
Stato: **fonte primaria letta**. Testo letto in Gazzetta Ufficiale.

### Detrazione per redditi di lavoro dipendente

Art. 13 comma 1 TUIR come modificato dall'art. 1 comma 2 lett. b) L. 207/2024, non modificato dalla L. 199/2025, verificato per assenza sul testo integrale.
Stato: **fonte primaria letta**.

Art. 13 comma 1.1 TUIR, maggiorazione di 65 euro quando il reddito complessivo supera 25.000 euro e non supera 35.000.
Stato: **fonte primaria letta**, su Normattiva, versione ELI del D.Lgs. 216/2023.

Questa maggiorazione mancava nel rulebook della Fase 1 ed è stata aggiunta dalla verifica. Cade dentro il caso base.

### Le misure sul cuneo

Il punto in cui il rulebook dimostra di servire a qualcosa. Nel 2024 il sostegno passava da un esonero contributivo che agisce prima dell'imponibile fiscale. Dal 2025 lo stesso obiettivo passa da due istituti diversi, in due punti diversi e a valle.

| Istituto | 2024 | 2025 | 2026 | Punto della catena |
|---|---|---|---|---|
| Esonero contributivo parziale | acceso | spento | spento | contributi del lavoratore |
| Somma non imponibile | spento | acceso | acceso | importi aggiunti al netto |
| Ulteriore detrazione | spento | acceso | acceso | detrazioni |
| Riduzione detrazioni oltre 200.000 | spento | spento | acceso | detrazioni |

Esonero 2024: art. 1 comma 15 L. 30 dicembre 2023 n. 213. Lo stato è **inferenza di continuità** per il 2026, perché quello che si verifica è un'assenza: la misura non è stata prorogata né dalla L. 207/2024 né dalla L. 199/2025.

Somma non imponibile e ulteriore detrazione: art. 1 commi 4-9 L. 30 dicembre 2024 n. 207, non modificati dalla L. 199/2025.
Stato: **fonte primaria letta**.

La verifica ha corretto un errore qui. La banda al 4,8 per cento della somma non imponibile aveva nel rulebook un tetto proprio a 20.000 euro che il testo di legge non pone: i 20.000 sono condizione di spettanza sul reddito complessivo, e la percentuale si applica al reddito di lavoro dipendente per intero.

Riduzione delle detrazioni oltre i 200.000 euro: art. 1 comma 4 L. 199/2025, che introduce l'art. 16-ter comma 5-bis TUIR.
Stato: **fonte primaria letta**.

### Trattamento integrativo

Art. 1 D.L. 5 febbraio 2020 n. 3 conv. L. 2 aprile 2020 n. 21, come modificato dalla L. 234/2021 e dalla L. 207/2024.
Stato: **fonte primaria letta**.

La verifica ha corretto un secondo errore. Il rulebook della Fase 1 dava il trattamento integrativo per spettante sotto i 15.000 euro senza verifica di capienza. Il testo vigente richiede la verifica sempre, con la detrazione dell'art. 13 diminuita di 75 euro.

### Contributi a carico del lavoratore

Aliquota IVS del Fondo Pensioni Lavoratori Dipendenti, 9,19 per cento in tutti e tre gli anni. Art. 3-bis D.L. 384/1992 conv. L. 438/1992 e assestamenti successivi.
Stato: **fonte primaria letta**, aliquote pubblicate da INPS.

Aliquota aggiuntiva dell'1 per cento sulla quota eccedente la prima fascia di retribuzione pensionabile. Art. 3-ter dello stesso decreto, valore annuo della fascia da circolare INPS n. 6 del 30 gennaio 2026.
Stato: **fonte primaria citata da secondarie concordanti**.

Massimale contributivo per gli iscritti privi di anzianità al 31 dicembre 1995: 119.650 euro nel 2024, 120.606,90 nel 2025, 122.295 nel 2026. Art. 2 comma 18 L. 8 agosto 1995 n. 335.
Stato: **fonte primaria citata da secondarie concordanti**.

### Addizionali locali

Addizionale regionale Lombardia, quattro scaglioni dall'1,23 all'1,73 per cento. Art. 72 comma 1 L.R. Lombardia 14 luglio 2003 n. 10, aliquote sul portale del federalismo fiscale.
Stato: **fonte primaria letta**.

La verifica ha corretto un terzo errore, e questo era il più insidioso. Il rulebook della Fase 1 attribuiva alla Lombardia un regime agevolato che appartiene al Friuli Venezia Giulia. La Lombardia non ne ha.

Addizionale comunale Milano, 0,8 per cento con esenzione fino a 23.000 euro di reddito imponibile. La soglia è a scalino secco: superata, l'addizionale è dovuta su tutto l'imponibile e non sulla sola eccedenza. Delibera del Comune di Milano n. 46 del 28 settembre 2020 e conferme annuali successive.
Stato: **fonte primaria citata da secondarie concordanti**.

Quello scalino è visibile nella curva delle aliquote in pagina: attraversandolo il netto scende.

## Il lato azienda

| Voce | Stato | Atto |
|---|---|---|
| IVS a carico del datore | fonte primaria letta | art. 3-bis D.L. 384/1992, Allegato 1 circolare INPS 117/2022 |
| NASpI | fonte primaria letta | art. 2 comma 25 L. 92/2012 |
| Fondi interprofessionali | fonte primaria letta | art. 25 L. 845/1978, art. 118 L. 388/2000 |
| CUAF | fonte primaria letta | art. 120 comma 1 L. 388/2000 |
| Fondo di Garanzia TFR | fonte primaria letta | art. 2 L. 297/1982 |
| Contributo aggiuntivo TFR | secondarie concordanti | art. 3 ultimo comma L. 297/1982 |
| Premio INAIL, voce 0722 | fonte primaria letta | D.M. 27 febbraio 2019, circolare INAIL 38/2025 |
| Quota TFR annua, divisore 13,5 | fonte primaria letta | art. 2120 codice civile |
| Soglia Fondo di Tesoreria | secondarie concordanti | L. 199/2025, circolare INPS 12/2026 |
| Malattia, come voce singola | **non confermato** | aliquote INPS per il settore |
| Maternità, come voce singola | **non confermato** | aliquote INPS per il settore |
| Aliquota datoriale aggregata | **non confermato** | somma delle voci dell'Allegato 1 |

La verifica ha corretto un quarto errore: il contributo per i fondi interprofessionali è additivo rispetto al NASpI, e nel rulebook risultava compreso.

## I buchi dichiarati

Il validatore esce con zero errori bloccanti e 93 avvisi. Gli avvisi elencano i buchi, che restano tali per scelta.

```bash
node test/valida-rulebook.js
```

Quattro categorie.

**Le convenzioni di calcolo, 18 avvisi su tre anni.** Arrotondamento, pareggio a metà passo, granularità, precisione dei valori letti, mensilità di default. Nessuna fonte primaria fissa queste regole in modo centralizzato. Sono decisioni di prodotto, elencate una per una in `ASSUNZIONI.md`, e sono il gruppo più attaccabile del progetto.

**L'aliquota datoriale aggregata e le sue due componenti stimate.** Le sette componenti che il rulebook dichiara singolarmente sommano al 26,90 per cento con la quota CIGS del datore. L'aggregato ne dichiara 29,58. I 2,68 punti di differenza sono malattia e maternità, presenti come voci singole senza valore e stimate solo dentro l'aggregato. È il punto in cui un consulente del lavoro affonderebbe per primo, e per questo l'aliquota è un campo modificabile in interfaccia invece di una costante.

**La banda sopra i 50.000 della detrazione dell'art. 13.** `institutes.employment_income_tax_credit.bands[5]`, in tutti e tre gli anni. È la banda a costante zero, e il suo valore discende dalla banda precedente che si azzera lì. Resta l'unica voce di origine normativa non confermata che il motore tocchi calcolando un netto, e il motore la tocca solo sopra i 50.000 euro di reddito. Sotto quella soglia l'unico avviso che entra nel conto è la convenzione di arrotondamento delle addizionali, che è una decisione di prodotto. La banda non va promossa per far sparire un avviso.

**Le fasce dimensionali del FIS e i valori del TFR con URL costruito.** Le fasce fino a 5, fino a 15 e da 16 a 50 dipendenti restano non confermate e comunque fuori dal profilo del caso base. Per il TFR l'indirizzo è costruito con lo schema URN di Normattiva e non è mai stato aperto, mentre il testo dell'art. 2120 del codice civile è stato letto.

## Cosa la verifica ha cambiato

Cinque correzioni di contenuto, nessuna delle quali era visibile al validatore della Fase 1, perché quel validatore controlla che ogni numero abbia una fonte e non che la fonte dica quel numero.

1. La maggiorazione di 65 euro dell'art. 13 comma 1.1 TUIR mancava. Cade dentro il caso base.
2. La banda al 4,8 per cento della somma non imponibile aveva un tetto che il testo non pone.
3. Il regime agevolato attribuito alla Lombardia appartiene al Friuli Venezia Giulia.
4. Il trattamento integrativo sotto i 15.000 euro era dato per spettante senza verifica di capienza.
5. Il contributo per i fondi interprofessionali risultava compreso nel NASpI invece che additivo.

È la ragione per cui la verifica delle fonti primarie è stata una fase separata invece di un controllo dentro un'altra. Un validatore automatico non trova nessuno di questi cinque.

## Dove si vedono in pagina

Ogni riga di dettaglio del calcolo si apre su formula, valori sostituiti, riferimento normativo e badge con lo stato della fonte. Il badge usa quattro colori con un significato fissato: verde per la fonte primaria letta, blu per le secondarie concordanti, ambra per il non confermato, grigio per la continuità. Il rosso è riservato a un dato realmente mancante sul percorso critico, e un buco dichiarato onestamente resta ambra.

I documenti di ricerca con le citazioni testuali, articolo per articolo, restano fuori da questo repository.
