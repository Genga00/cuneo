# Schema del rulebook CUNEO

Questo file documenta ogni campo dei tre file d'anno `2024.json`, `2025.json`, `2026.json`.

Il rulebook non descrive soltanto dei valori. Descrive **quali istituti sono attivi in un dato anno** e **in che punto della catena di calcolo agiscono**. Passare dal 2024 al 2026 cambia il contenuto dei file e lascia intatto il codice del motore. Se una modifica d'anno richiedesse un `if` sull'anno dentro il motore, lo schema sarebbe sbagliato.

I tre file hanno la stessa forma. Cambiano i valori e i flag di attivazione. `test/valida-rulebook.js` confronta le chiavi dei tre anni e fallisce se una compare o sparisce.

Chiavi JSON e identificatori in inglese, testi in italiano.

---

## 1. Il principio: valore e provenienza sono la stessa cosa

Ogni dato di origine normativa vive dentro un **nodo con fonte**. La provenienza non sta in una tabella a parte da riconciliare a mano. Sta attaccata al valore, quindi viaggia con lui dentro il risultato del calcolo fino allo schermo (vincolo V7).

```json
{
  "value": 0.0919,
  "source": {
    "reference": "Aliquota IVS del Fondo Pensioni Lavoratori Dipendenti ... art. 3-bis D.L. 384/1992 conv. L. 438/1992 ...",
    "url": "https://www.inps.it/...",
    "url_origin": "phase_0",
    "verification": "fonte primaria letta",
    "note": "Valore strutturale, non oggetto di circolari annuali. ..."
  }
}
```

Un nodo con fonte è qualunque oggetto che possieda la chiave `source`. Il validatore percorre l'albero e segnala come errore ogni numero che si trovi fuori da un nodo del genere. L'unica eccezione è `tax_year`, che è strutturale.

Alcuni nodi con fonte non hanno la chiave `value` e portano invece più numeri insieme, perché quei numeri vengono dallo stesso comma e non ha senso citarlo cinque volte. È il caso di uno scaglione e di una banda. La fonte copre l'intero nodo.

### Campi di `source`

| Campo | Tipo | Regola |
|---|---|---|
| `reference` | testo | Riferimento normativo puntuale. Almeno 30 caratteri. Deve contenere una citazione riconoscibile di una norma o di un atto. Un riferimento generico rende il rulebook invalido. |
| `url` | testo o nullo | Indirizzo della fonte. Nullo solo quando `url_origin` vale `unavailable`. |
| `url_origin` | testo | Da dove viene l'indirizzo. Vedi sotto. |
| `verification` | testo | Uno dei quattro stati. Vedi sotto. |
| `note` | testo o nullo | Cosa manca, cosa è ambiguo, quale convenzione è stata scelta. |

### `url_origin`

| Valore | Significato |
|---|---|
| `phase_0` | Indirizzo raccolto e aperto durante la ricerca di Fase 0. |
| `constructed_urn` | Indirizzo costruito con lo schema URN di Normattiva a partire dalla citazione. La pagina non è stata aperta. Il validatore lo elenca fra gli avvisi. |
| `unavailable` | La Fase 0 non ha prodotto alcun indirizzo. Ammesso solo con stato `non confermato` e con nota obbligatoria che dica cosa cercare. Il validatore lo elenca fra gli avvisi. |

Oggi `unavailable` compare sul passo di arrotondamento e sulle altre decisioni di prodotto raccolte in `conventions`: `rounding_step`, `rounding_applies_at`, `rounding_tie_break`, `source_value_precision`, `monthly_installments_default`. Nessuna di queste regole ha una fonte primaria unica individuata in Fase 0, perché sono scelte di modellazione del motore, non dati normativi. `contribution_relief_annualization` è diversa: non è una decisione di prodotto, ma un dato letto sulla circolare INPS che detta le istruzioni operative dell'esonero 2024, quindi porta un indirizzo e uno stato di verifica più forte.

### I quattro stati di verifica

Sono esattamente quattro. Nessun altro identificatore è ammesso.

| Stato | Quando si usa |
|---|---|
| `fonte primaria letta` | Il testo o il dato è stato letto sulla fonte istituzionale. |
| `fonte primaria citata da secondarie concordanti` | Il numero e la data dell'atto sono confermati, il testo integrale non è stato letto, più fonti professionali indipendenti riportano lo stesso valore. |
| `non confermato` | La Fase 0 non ha chiuso la verifica, oppure le fonti divergono, oppure il valore manca del tutto. |
| `inferenza di continuità` | Il valore è riportato uguale all'anno precedente in assenza di conferma per l'anno corrente. |

Mappatura dagli stati usati nei documenti di Fase 0:

| Fase 0 | Rulebook |
|---|---|
| `verificato_primaria`, "letto sul portale", "PDF individuato" | `fonte primaria letta` |
| `verificato_fonte_secondaria`, "confermato da fonti concordanti" | `fonte primaria citata da secondarie concordanti` |
| `non_verificato`, "non reperito", "NON confermato", fonti discordanti | `non confermato` |
| "in assenza di nuova delibera resta vigente quella precedente", "conferma per assenza" | `inferenza di continuità` |

`inferenza di continuità` è lo stato più delicato. Serve a dire che nessuno ha confermato il valore per quell'anno e che è stato trascinato. Non va promosso a uno stato più forte per far sparire un avviso.

### La regola del buco dichiarato

`value` può essere `null`. In quel caso `verification` deve valere `non confermato`, altrimenti il validatore dà errore. Un buco dichiarato vale più di un numero plausibile. Un istituto o una leva con parametri non confermati resta nel rulebook con il suo stato reale, spento o non calcolabile, senza sparire in silenzio.

Quando il valore è nullo e lo stato è `non confermato`, al riferimento non si chiede una citazione puntuale, perché non c'è alcun valore da certificare. Il riferimento dice dove il dato andrebbe cercato.

---

## 2. Struttura di un file d'anno

| Chiave | Contenuto |
|---|---|
| `schema_version` | Versione dello schema. Cambia solo se cambia la forma. |
| `tax_year` | Anno d'imposta. Deve coincidere con il nome del file. |
| `case_profile` | Descrizione testuale del caso base e delle assunzioni. Nessun numero. |
| `chain` | Ordine dei punti di innesto della catena di calcolo. |
| `conventions` | Convenzioni di calcolo con la loro fonte. |
| `employee_contributions` | Contributi a carico del lavoratore. |
| `income_tax` | Scaglioni e aliquote IRPEF. |
| `local_surtaxes` | Addizionali regionale e comunale, con i registri estensibili. |
| `institutes` | Gli istituti attivabili, con il punto della catena in cui agiscono. |
| `employer_contributions` | Contributi e premio a carico del datore. |
| `tfr` | Trattamento di fine rapporto. |
| `benefit_levers` | Leve retributive a fiscalità agevolata. |

---

## 3. `chain`, i punti di innesto

```json
"chain": ["employee_contributions", "taxable_income", "gross_tax",
          "tax_credits", "local_surtaxes", "net_additions"]
```

È l'ordine in cui il motore attraversa la catena. Ogni istituto dichiara in quale punto si innesta. Il motore esegue i punti in questo ordine e a ciascun punto applica gli istituti attivi che vi si agganciano.

| Punto | Grandezza su cui si agisce |
|---|---|
| `employee_contributions` | Contributi trattenuti al lavoratore, prima dell'imponibile fiscale. |
| `taxable_income` | Imponibile fiscale, che nel caso base coincide con il reddito complessivo. |
| `gross_tax` | IRPEF lorda. |
| `tax_credits` | Totale delle detrazioni dall'imposta lorda. |
| `local_surtaxes` | Addizionali regionale e comunale. |
| `net_additions` | Somme erogate in busta che si sommano al netto e lasciano intatta l'imposta. |

La catena deve essere identica nei tre anni. È qui che si vede il punto centrale della Fase 1. Nel 2024 il sostegno ai redditi bassi si innesta su `employee_contributions`, cioè prima dell'imponibile fiscale. Dal 2025 lo stesso obiettivo si innesta su `net_additions` e su `tax_credits`, cioè in due punti diversi e a valle. I tre istituti convivono nello stesso schema in tutti e tre gli anni. Cambia solo il flag `active`.

---

## 4. `conventions`

Non tutti i nodi di questa sezione derivano da una norma. Alcuni sono decisioni di prodotto, prese in assenza di una fonte primaria che fissi la regola in modo univoco. Una decisione di prodotto resta comunque un nodo con fonte: il campo `reference` lo dichiara per quello che è, con la formula "Decisione di prodotto CUNEO", invece di travestirlo da citazione normativa. Senza un indirizzo da collegare, `url_origin` vale `unavailable` e `verification` vale `non confermato`, con le stesse regole di ogni altro parametro senza indirizzo. `non confermato`, qui, significa che nessuna fonte primaria certifica la regola, non che la regola sia provvisoria: resta la decisione valida finché non viene rivista.

| Campo | Contenuto |
|---|---|
| `days_in_year` | Base del ragguaglio ai giorni, 365. |
| `rounding_step` | Passo di arrotondamento monetario, in euro. |
| `rounding_applies_at` | A quale livello della catena si applica `rounding_step`. Valore `chain_hook`: si arrotonda l'importo cumulato a ciascuno dei sei punti di `chain`, non ogni singolo istituto agganciato allo stesso punto. |
| `local_surtaxes_rounding_applies_at` | Eccezione dichiarata alla convenzione precedente, per il solo punto `local_surtaxes`. Valore `registry_entry`: l'addizionale regionale e quella comunale si arrotondano ciascuna per conto proprio, prima di sommarsi nel totale del punto. Sono due prelievi distinti, dovuti a due enti diversi, e il motore li tratta come due righe separate della busta paga, non come un solo importo cumulato. |
| `rounding_tie_break` | Regola sul mezzo centesimo esatto. Valore `round_half_up`: 0,005 arrotonda a 0,01. Gli importi della catena sono tutti non negativi, quindi coincide con l'arrotondamento verso l'alto. |
| `source_value_precision` | Quale cifra porta un parametro del rulebook quando la fonte ne pubblica più di due decimali. Valore `exact_source_figure`: il rulebook porta la cifra esatta della fonte, mai pre-arrotondata. L'arrotondamento ai centesimi appartiene al motore e si applica secondo `rounding_applies_at`, mai al dato letto dal rulebook. Il caso che ha imposto la regola è il massimale contributivo 2025, corretto da 120.607,00 a 120.606,90. |
| `monthly_installments_default` | Numero di mensilità di default per l'input del motore selezionabile fra 12, 13 e 14. Il risultato che ne dipende si chiama "netto mensile medio su N mensilità". Decisione di prodotto del progetto; resta `non confermato` perché la Fase 0 non ha raccolto un indirizzo citabile per il testo del CCNL Terziario che fissa il numero di mensilità. |
| `contribution_relief_annualization` | Regola di conversione delle soglie mensili dell'istituto `employee_contribution_relief` (2024) in un dato che il motore, annuale, possa usare. Non ha `value`: porta due campi, `monthly_threshold_installment_basis` (13, fisso) e `excluded_installments` (`["thirteenth", "fourteenth"]`), sotto un'unica fonte, come uno scaglione. La retribuzione di confronto con le soglie è la RAL annua divisa per 13, un numero fisso letto sulla circolare INPS che dà le istruzioni operative dell'esonero. Tredicesima e quattordicesima sono escluse dall'esonero per dettato della circolare: non concorrono alla soglia e non ricevono la riduzione. Questo divisore non dipende in alcun modo da `monthly_installments_default`: la soglia è un dato di legge, la mensilizzazione è una convenzione di presentazione, e le due cose restano separate anche quando coincidono nel valore. |
| `supplementary_treatment_second_band_proration` | Se vero, anche la seconda fascia (15.000-28.000 euro) dell'istituto `supplementary_treatment` si ragguaglia ai giorni di durata del rapporto, oltre alla prima. Valore `true`, letto sul testo dell'art. 1 comma 2 D.L. 3/2020, che non distingue fra le due fasce del comma 1. |

Il validatore confronta l'insieme delle chiavi di `conventions` fra i tre anni con lo stesso meccanismo generale usato per il resto del rulebook: fallisce se una convenzione manca in un anno, se un valore sta fuori da un nodo con fonte, o se la forma di uno stesso campo differisce da un anno all'altro.

---

## 5. `employee_contributions`

| Campo | Contenuto |
|---|---|
| `ivs_rate` | Aliquota IVS a carico del lavoratore. |
| `additional_rate_above_first_bracket` | Aliquota aggiuntiva sulla quota oltre la prima fascia pensionabile. |
| `first_pension_bracket_annual` | Soglia annua della prima fascia pensionabile. |
| `annual_contribution_ceiling` | Massimale annuo della base contributiva. |
| `ceiling_applies_to_post_1996_only` | Booleano. Il massimale vale solo per chi non ha anzianità anteriore al 1996. |
| `minimum_daily_pay` | Minimale giornaliero di retribuzione imponibile. |
| `minimum_monthly_pay` | Minimale mensile. Nullo per il 2024 e il 2025. |

---

## 6. `income_tax` e gli scaglioni

Uno scaglione ha tre campi.

```json
{ "up_to": 28000, "rate": 0.23, "source": { ... } }
```

`up_to` è il limite superiore incluso. Il limite inferiore è implicito e coincide con l'`up_to` dello scaglione precedente. L'ultimo scaglione ha `up_to` nullo e resta aperto.

Questa rappresentazione rende i buchi e le sovrapposizioni impossibili da scrivere per costruzione. Restano possibili due errori di ordinamento, e il validatore li controlla entrambi. I limiti devono crescere in modo stretto e l'ultima fascia deve essere aperta.

La stessa forma vale per gli scaglioni dell'addizionale regionale e per quelli dell'addizionale comunale.

---

## 7. `local_surtaxes`, i registri estensibili

```json
"local_surtaxes": {
  "regional":  { "default_region": "lombardia", "regions": { "lombardia": { ... } } },
  "municipal": { "default_municipality": "milano", "municipalities": { "milano": { ... } } }
}
```

Aggiungere una regione o un comune significa aggiungere una voce al registro in tutti e tre gli anni. Il codice non si tocca. Il validatore controlla che il valore predefinito esista nel registro e che il comune punti a una regione presente.

### Voce di regione

| Campo | Contenuto |
|---|---|
| `label` | Nome leggibile. |
| `mode` | `progressive_brackets` per il calcolo per scaglioni. |
| `exemption` | Soglia di esenzione, oppure nullo. |
| `brackets` | Scaglioni progressivi. |
| `reduced_regime` | Regime agevolato sotto una soglia, oppure nullo. |

### Voce di comune

Stessi campi, più `region`, che collega il comune alla sua regione. `mode` vale `flat_rate` per un'aliquota unica.

### `exemption`

| Campo | Contenuto |
|---|---|
| `threshold` | Soglia di esenzione. |
| `cliff` | Booleano. Se vero, superata la soglia l'addizionale si applica sull'intero imponibile. |

La soglia di Milano è a scaglione secco. `cliff` vale `true`. Trattarla come franchigia produce un errore sistematico.

### `reduced_regime`

| Campo | Contenuto |
|---|---|
| `applies_up_to` | Soglia sotto la quale il regime agevolato opera. |
| `rate` | Aliquota agevolata. |
| `applies_to_whole_income` | Booleano. Se vero, l'aliquota si applica sull'intero imponibile. |

Per la Lombardia `applies_to_whole_income` è marcato `non confermato`. La Fase 0 non ha letto il testo dell'art. 72 sulla modalità di applicazione. Sotto i 15.000 euro le due letture danno lo stesso risultato, quindi l'ambiguità è innocua nel caso base e non in generale.

---

## 8. `institutes`

È il cuore dello schema. Un istituto è una regola che si accende o si spegne per anno e che dichiara dove agisce.

| Campo | Tipo | Contenuto |
|---|---|---|
| `label` | testo | Nome leggibile, mostrato in interfaccia. |
| `chain_hook` | testo | Punto della catena in cui l'istituto agisce. Deve stare in `chain`. |
| `direction` | testo | `increase` o `decrease`, riferito alla grandezza nominata da `chain_hook`. |
| `input_variable` | testo | Grandezza che seleziona la banda e alimenta i termini variabili. |
| `target_variable` | testo o nullo | Grandezza su cui si applica `rate_on_target`. Nullo se l'importo non dipende da un'altra grandezza. |
| `period` | testo | `annual` o `monthly`. Dice al motore su quale base leggere le soglie. |
| `active` | nodo con fonte | Booleano oppure nullo. Anche lo spegnimento porta la sua fonte. |
| `eligibility` | oggetto o nullo | Condizione di accesso su una grandezza diversa da `input_variable`. |
| `entitlement_gate` | oggetto o nullo | Cancello di spettanza: confronto fra due grandezze calcolate che apre o chiude il diritto. Nullo quando l'istituto non ne ha. |
| `bands` | vettore | Le bande. Vuoto quando l'istituto è spento. |
| `note` | testo o nullo | Trappole e convenzioni. |

`active` è un nodo con fonte perché lo spegnimento è un fatto normativo. "Non prorogata dalla L. 207/2024" è un'affermazione che va difesa come un numero.

`direction` si legge sempre rispetto alla grandezza del punto di innesto. Una detrazione aumenta il totale delle detrazioni, quindi vale `increase`. La riduzione di 440 euro diminuisce lo stesso totale, quindi vale `decrease`. Nessun importo è negativo dentro le bande.

### `eligibility`

```json
"eligibility": { "variable": "total_income", "up_to": { "value": 20000, "source": { ... } } }
```

Serve quando la condizione di accesso guarda una grandezza e le bande ne guardano un'altra. La somma non imponibile del cuneo fiscale accede in base al reddito complessivo e si calcola sul reddito di lavoro dipendente.

### `entitlement_gate`, il cancello di spettanza

```json
"entitlement_gate": {
  "quantity": "gross_tax_on_employment_income",
  "must_exceed": "employment_income_tax_credit",
  "reduction": { "value": 75, "source": { ... } },
  "reduction_prorated_by_days": true,
  "applies_up_to": { "value": 15000, "source": { ... } }
}
```

Alcune norme non graduano l'importo. Aprono o chiudono il diritto. Il trattamento integrativo spetta se l'imposta lorda determinata sui redditi di lavoro dipendente e assimilati supera la detrazione dell'art. 13 comma 1 del TUIR, diminuita di 75 euro rapportati al periodo di lavoro nell'anno. Il confronto mette a fronte due grandezze che il motore ha già calcolato quando arriva a questo istituto.

| Campo | Tipo | Contenuto |
|---|---|---|
| `quantity` | testo | Grandezza calcolata che sta a sinistra del confronto. |
| `must_exceed` | testo | Grandezza calcolata che sta a destra. Il diritto si apre quando `quantity` la supera. |
| `reduction` | nodo con fonte | Correttivo sottratto alla grandezza di destra prima del confronto. Il valore può essere nullo con le regole del buco dichiarato. |
| `reduction_prorated_by_days` | booleano | Se vero, il correttivo si ragguaglia ai giorni di durata del rapporto. |
| `applies_up_to` | nodo con fonte o nullo | Valore di `input_variable` fino al quale il cancello opera. Nullo quando il cancello governa l'istituto intero. |

Le grandezze ammesse sui due lati sono quattro: `gross_tax`, `gross_tax_on_employment_income`, `total_tax_credits`, `employment_income_tax_credit`. Sono le grandezze che il motore calcola lungo la catena. Il validatore rifiuta ogni altro nome, e rifiuta un confronto che porti lo stesso nome sui due lati, perché non deciderebbe nulla.

Il cancello si valuta prima delle bande:

```
soglia = must_exceed - reduction * giorni / days_in_year   se reduction_prorated_by_days
soglia = must_exceed - reduction                           altrimenti

il diritto si apre se  quantity > soglia
```

Cancello chiuso, l'istituto vale zero nell'intervallo che il cancello governa. Cancello aperto, le bande si applicano come sono scritte.

`applies_up_to` esiste perché la stessa norma può reggere condizioni diverse su tratti di reddito diversi. Sotto i 15.000 euro il trattamento integrativo dipende dal cancello. Sopra quella soglia dipende dall'eccedenza delle detrazioni elencate sull'imposta lorda, che sta sulla banda in `limited_to_credit_capacity`. Anche la soglia porta la sua fonte, come ogni altro numero di origine normativa.

#### Perché questo costrutto esiste

Il costrutto non c'era nella prima stesura dello schema. È nato dopo la Fase 0-ter, quando la lettura del testo in Gazzetta Ufficiale ha mostrato una condizione che lo schema non sapeva scrivere. Fino a quel momento il rulebook dichiarava in nota che il motore non applicava il cancello. La nota era onesta e il modello era incompleto.

`limited_to_credit_capacity` sembrava il campo adatto e fa un'altra cosa. Taglia l'importo in proporzione alla capienza residua delle detrazioni. Il cancello non taglia nulla. Decide se l'istituto spetta, e a valle di quella decisione l'importo resta quello scritto nella banda. Serviva anche un posto dove far vivere i 75 euro. Sono un numero di origine normativa, e il vincolo V1 vieta di scriverli nel codice.

Il costrutto vive sull'istituto. La condizione riguarda la spettanza dell'intero istituto, e ripeterla su ogni banda direbbe la stessa cosa tre volte. L'estensione ha portato lo schema alla versione 1.1.0.

Gli altri cinque istituti dichiarano `entitlement_gate` nullo. La chiave c'è in tutti gli istituti e in tutti gli anni, e il vuoto è dichiarato, con la stessa regola che vale per `eligibility` e per `bands`. Un istituto che dichiara il cancello in un anno e lo tace in un altro fa fallire il validatore.

### La banda

Una banda è un tratto di funzione lineare, con la sua fonte.

| Campo | Tipo | Contenuto |
|---|---|---|
| `up_to` | numero o nullo | Limite superiore incluso della banda. Nullo solo nell'ultima. |
| `constant` | numero | Termine fisso. |
| `rate_on_input` | numero | Quota della grandezza in ingresso. |
| `rate_on_target` | numero | Quota della grandezza bersaglio. |
| `linear_term` | oggetto o nullo | Termine lineare decrescente. |
| `minimum` | numero o nullo | Pavimento sull'importo. |
| `maximum` | numero o nullo | Tetto sull'importo. |
| `credit_capacity` | oggetto o nullo | Limite di capienza: l'importo non supera l'eccedenza di `quantity` su `reference`. Nullo quando la banda non ha questo limite. |
| `prorated_by_days` | booleano | Se vero, l'importo si ragguaglia ai giorni di durata del rapporto. |
| `source` | oggetto | Fonte dell'intera banda. |

`linear_term` vale `{ "multiplier": m, "anchor": a, "divisor": d }` e produce `m * (a − input) / d`.

Il motore valuta prima il cancello dell'istituto, quando c'è. Poi sceglie la banda e la valuta, nell'ordine:

```
importo = constant
        + rate_on_input  * input
        + rate_on_target * target
        + multiplier * (anchor - input) / divisor        se linear_term non è nullo

importo = min(max(importo, minimum), maximum)             se i limiti non sono nulli
importo = min(importo, max(0, quantity - reference))      se credit_capacity non è nullo
importo = importo * giorni / days_in_year                 se prorated_by_days
```

Il ragguaglio ai giorni sta sulla banda e non sull'istituto, perché dentro lo stesso istituto può valere per una fascia e non per un'altra. Il trattamento integrativo è il caso che lo impone.

#### `credit_capacity`, il limite di capienza

```json
"credit_capacity": {
  "quantity": "employment_income_tax_credit",
  "reference": "gross_tax"
}
```

Il trattamento integrativo, nella fascia 15.000-28.000, spetta solo per la parte in cui la detrazione dell'art. 13 comma 1 TUIR eccede l'imposta lorda. La norma parla di quella detrazione specifica, confrontata con l'imposta lorda, non del totale delle altre detrazioni eventualmente attive nello stesso anno. Prima della versione 1.2.0 dello schema questa coppia di grandezze stava scritta nel motore come nome di variabile, fuori dal rulebook. `credit_capacity` la porta nei dati, con lo stesso principio già seguito per `entitlement_gate`.

| Campo | Tipo | Contenuto |
|---|---|---|
| `quantity` | testo | Grandezza calcolata che il motore usa come minuendo. |
| `reference` | testo | Grandezza calcolata che il motore sottrae a `quantity`. |

Le grandezze ammesse sono le stesse quattro di `entitlement_gate`: `gross_tax`, `gross_tax_on_employment_income`, `total_tax_credits`, `employment_income_tax_credit`. Il validatore rifiuta ogni altro nome e rifiuta un confronto con la stessa grandezza sui due lati. Nessun correttivo numerico accompagna `credit_capacity`: il limite dipende solo dal confronto fra due grandezze che il motore ha già calcolato, senza alcun dato di origine normativa da dichiarare a parte.

Il campo vive sulla banda, non sull'istituto, perché dentro lo stesso istituto una banda può avere il limite e un'altra no. Il trattamento integrativo è di nuovo il caso che lo impone: la prima fascia (fino a 15.000 euro) non ha alcun limite di capienza, la seconda (15.000-28.000) sì. Le altre bande del rulebook dichiarano `credit_capacity` nullo, con la stessa regola del vuoto dichiarato che vale per `eligibility` e per `entitlement_gate`.

Con questa forma il motore ha un solo valutatore di istituti. Le sei regole del rulebook si riducono a una funzione sola.

### Gli istituti presenti

| Chiave | Punto di innesto | 2024 | 2025 | 2026 |
|---|---|---|---|---|
| `employee_contribution_relief` | `employee_contributions` | attivo | spento | spento |
| `employment_income_tax_credit` | `tax_credits` | attivo | attivo | attivo |
| `high_income_tax_credit_reduction` | `tax_credits` | spento | spento | attivo |
| `low_income_exempt_allowance` | `net_additions` | spento | attivo | attivo |
| `low_income_additional_tax_credit` | `tax_credits` | spento | attivo | attivo |
| `supplementary_treatment` | `net_additions` | attivo | attivo | attivo |

La prima riga e le due righe centrali sono la dimostrazione richiesta dalla Fase 1. Lo stesso obiettivo di politica fiscale cambia strumento e cambia punto della catena. Lo schema lo assorbe con un flag.

---

## 9. `employer_contributions`

Aliquote a carico del datore, più il premio INAIL.

`training_fund_rate` porta accanto `training_fund_is_additive`, che vale `false`. Quella quota fa parte dell'1,31 per cento NASpI e sommarla al totale produce un doppio conteggio.

`total_employer_rate` ha valore nullo e stato `non confermato`. La Fase 0 ha scelto di non pubblicare un aggregato perché le componenti CIGS e FIS, malattia e maternità restano non confermate. Il motore non deve inventarlo. Finché resta nullo, la vista Azienda dichiara il limite invece di mostrare un numero.

`wage_guarantee.size_bands` elenca le fasce dimensionali per FIS e CIGS. `employees_up_to` segue la stessa convenzione degli scaglioni. La fascia sopra i 15 dipendenti, che è il caso base, ha valori nulli.

`inail.rate` è nullo per costruzione. Senza la voce di tariffa assegnata all'azienda non esiste un tasso. Va esposto come parametro configurabile con default dichiarato in interfaccia.

---

## 10. `tfr`

| Campo | Contenuto |
|---|---|
| `annual_accrual_divisor` | Divisore della quota annua, 13,5. |
| `revaluation_fixed_component` | Componente fissa della rivalutazione. |
| `revaluation_istat_share` | Quota della variazione ISTAT che entra nella rivalutazione. |
| `treasury_fund_employee_threshold` | Soglia dimensionale del Fondo di Tesoreria INPS. |

La soglia passa da 50 a 60 dipendenti nel 2026. Per il 2024 e il 2025 è marcata `non confermato`, perché la Fase 0 riporta il dato storico senza indicare il comma che lo fissa.

---

## 11. `benefit_levers`

Le leve retributive a fiscalità agevolata. Servono all'ottimizzatore. Hanno tutte la stessa forma esterna.

| Campo | Tipo | Contenuto |
|---|---|---|
| `label` | testo | Nome leggibile. |
| `active` | nodo con fonte | Booleano oppure nullo quando la vigenza non è accertata. |
| `exemption_style` | nodo con fonte | Come si comporta la soglia. |
| `period` | nodo con fonte | `annual` o `daily`. |
| `regime_in_force` | nodo con fonte o nullo | Quale regime si applica quando ne convivono più di uno. |
| `thresholds` | oggetto | Soglie in euro, ciascuna con la sua fonte. |
| `rates` | oggetto | Aliquote e percentuali, ciascuna con la sua fonte. |
| `conditions` | oggetto | Fatti booleani con la loro fonte. |
| `note` | testo o nullo | Trappole. |

Le chiavi dentro `thresholds`, `rates` e `conditions` cambiano da leva a leva. Restano identiche fra un anno e l'altro per la stessa leva, ed è questo che il validatore confronta.

Valori di `exemption_style`:

| Valore | Comportamento |
|---|---|
| `cliff` | Superata la soglia, l'intero importo diventa imponibile. |
| `franchise` | Solo l'eccedenza è imponibile. |
| `full_exclusion` | Esclusione dal reddito senza tetto. |
| `substitute_tax` | La quota entro il limite sconta un'imposta sostitutiva. |
| `deduction` | Deduzione dal reddito complessivo entro il limite. |
| `flat_rate_valuation` | Il valore imponibile si determina in percentuale su una base convenzionale. |

`conditions.affects_tax_base` e `conditions.affects_contribution_base` dicono al motore se la leva muove l'imponibile fiscale, quello contributivo, entrambi o nessuno dei due.

Le leve presenti sono `fringe_benefit`, `company_welfare`, `meal_vouchers`, `productivity_bonus`, `supplementary_pension`, `business_travel`, `company_car`, `relocation_rent_bonus`.

`company_car` è spenta nel 2024, perché la Fase 0 non ha compilato la tabella per scaglioni di emissione del regime previgente. `relocation_rent_bonus` ha `active` nullo nel 2026, perché la proroga non è stata riscontrata. In entrambi i casi la leva resta dichiarata e il modulo la mostra e la spiega senza calcolarla.

La maggiorazione del 50 per cento sul fringe benefit auto per i veicoli oltre i cinque anni non è nel rulebook. Alla data della ricerca sta in uno schema di decreto correttivo non convertito in legge.

---

## 12. Cosa controlla `test/valida-rulebook.js`

Si lancia con `node test/valida-rulebook.js` dalla radice del repository. Nessuna dipendenza. Esce con codice 1 se un file è invalido.

Errori bloccanti:

- JSON non valido o file d'anno mancante
- chiavi di radice mancanti o in più, `tax_year` non coerente con il nome del file
- campi attesi assenti o di tipo sbagliato su istituti, leve, bande e scaglioni
- riferimento vuoto, generico, troppo breve o privo di citazione puntuale
- indirizzo assente o malformato, provenienza dell'indirizzo fuori dai tre valori ammessi
- stato di verifica fuori dai quattro ammessi
- valore nullo con uno stato diverso da `non confermato`
- numero fuori da un nodo dotato di fonte
- scaglioni o bande con limiti non crescenti, ultima fascia chiusa, fascia aperta prima della fine
- istituto attivo senza bande, oppure con soglia di accesso non valorizzata
- cancello di spettanza malformato: campi diversi da quelli previsti, grandezza di confronto non riconosciuta, stessa grandezza sui due lati, correttivo privo di fonte, correttivo o soglia non valorizzati su un istituto attivo
- cancello di spettanza dichiarato in un anno e taciuto in un altro sullo stesso istituto
- limite di capienza malformato: campi diversi da `quantity` e `reference`, grandezza non riconosciuta, stessa grandezza sui due lati
- punto di innesto non presente nella catena, direzione fuori da `increase` e `decrease`
- regione o comune predefinito assente dal registro
- differenza di chiavi o di forma fra i tre anni, catena diversa, elenco degli istituti o delle leve diverso

Avvisi, elencati e raggruppati per motivo:

- ogni parametro `non confermato`, con l'indicazione se il valore manca del tutto
- ogni parametro a `inferenza di continuità`
- ogni indirizzo costruito dallo schema URN e mai aperto
- ogni parametro senza indirizzo
- ogni istituto o leva con stato di attivazione indeterminato

Gli avvisi non fanno fallire il validatore. Sono la mappa di cosa resta da chiudere, ed è la ragione per cui esistono.

### Come il confronto fra anni tollera i vuoti senza perdere rigore

Il confronto raccoglie tutti i percorsi di chiave di ogni file e li mette a confronto. Una chiave presente in un anno e assente in un altro è un errore, salvo quando nell'altro anno un antenato di quel percorso è nullo oppure è un vettore vuoto. È così che un istituto spento può avere `bands` vuoto e `eligibility` nullo senza rompere la coerenza. La chiave `bands` c'è comunque in tutti e tre gli anni, e il vettore vuoto dichiara che l'istituto quell'anno non ha parametri.

Il controllo confronta anche il tipo di ogni chiave. Una chiave che è un oggetto in un anno e un numero in un altro è un errore.

Questa tolleranza ha un prezzo, e il cancello di spettanza lo paga. Un `entitlement_gate` nullo è un antenato nullo, quindi l'assenza di tutto quello che gli sta sotto verrebbe perdonata. Il validatore aggiunge perciò un controllo dedicato: l'elenco degli istituti che dichiarano il cancello deve essere lo stesso nei tre anni.
