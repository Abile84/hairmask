# HairMask — cose da implementare

Stato al 23/12/2026. Punti 7A, 7B.1–7B.11, 8B.1–8B.4, 8B.6, 8B.8 e M2–M3 implementati, in prova.

Fatto finora: maschera capelli (MediaPipe + ViTMatte), pennello con durezza, ricolore di capelli, iridi, incarnato e labbra, lucido e sbiancamento denti, liquify del viso a cursori, ellissi delle iridi, prima/dopo, progetti `.hairmask`, una sola copia attiva, setup aggiornato.

---

## Regola fissa: l'interfaccia resta minimale com'è ora

Ogni punto di questo documento va implementato **senza aggiungere ingombro**. L'aspetto attuale è il riferimento.

- **Niente testo descrittivo** a video: né sottotitoli, né istruzioni, né note sotto i cursori, né messaggi di stato vuoto. Restano solo etichette brevi, valori, unità e errori di una frase in `#err`.
- **Strumenti e azioni come icone** (`button.ic`) con tooltip di una riga: nome + scorciatoia. Es. `title="Volto casuale (R)"`.
- **Nessun pannello nuovo** se il controllo può stare in uno esistente: barra in basso, pannello Colore (`#cpanel`, schede Capelli/Pelle/Bocca), pannello Viso (`#fpanel`, schede Occhi/Iridi/Naso/Bocca/Struttura).
- **Controlli opzionali nascosti** finché non servono (come `#skinShow` che compare solo nella scheda Pelle).
- **Scorciatoie** solo nei tooltip e nella finestra F1 (`#help`), mai a video.
- Stessa grafica dei controlli esistenti: `.seg`, `.fctl` (griglia etichetta / cursore / valore), stessi colori e dimensioni.
- Ogni nuovo cursore: doppio clic = azzera, `pointerup` → `blur()` per non rubare le scorciatoie, `touch()` per segnare il progetto come modificato.

Controllo da fare a fine di ogni punto: la barra non si allarga, nessun pannello diventa più largo di 400 px, nessuna frase fissa nuova.

---

## Priorità

**M3 · Face Parsing** in prova come modalità Ultra su CUDA. Il modello
[SegFormer](https://huggingface.co/jonathandinu/face-parsing) viene caricato
al primo utilizzo da `models/face-parsing` dopo l'installazione facoltativa
con `setup-m3.ps1`. Analizza la zona del viso a 512 × 512. I punteggi
proteggono pelle e accessori e recuperano ciocche adiacenti prima della
rifinitura M2 e di ViTMatte. In assenza di un viso rilevato si mantiene M2.
Con radici scure riconosciute, Ultra segue i bordi saturi delle mollette
collegati alle zone che Selfie identifica come accessori. Dopo ViTMatte
ricontrolla il colore alla risoluzione originale per limitare la copertura
sulle mollette. Nella foto 6 la copertura media sull'ala arancione
(`[90:106, 366:393]`) è scesa dal 45% allo 0,06% su RTX 3060.
La vista Differenze di `tests/compare_masks.py --m3` mostra le aggiunte
in verde e le rimozioni in magenta rispetto a Precisa.
Restano da verificare mollette poco colorate e capelli dai colori accesi.

**Ciocche sulla fronte (23/12).** Ultra usa i punti del viso per orientare
la ricerca di linee in contrasto con entrambi i lati. ViTMatte rivaluta
solo le fasce candidate in un ritaglio locale. Si accettano aggiunte
allungate, collegate alla chioma e confermate dal secondo passaggio.
La foto 11 verifica la copertura dalla frangia al sopracciglio e controlla
la pelle su entrambi i lati. Restano da provare altri tipi di frangia,
ciocche sulle guance e fotografie con contrasto molto basso.

**M2 · Analisi multipla** in prova su `feature/m2-maschere`. Veloce mantiene
M1. Precisa confronta originale e specchio. Quando lo scarto supera 0,35
su più del 2,5% dell'area candidata e su più di 16 pixel, aggiunge ombre
schiarite, contrasto locale e un'inquadratura più ampia. Con cinque viste
il punteggio combina originale (35%) e mediana (65%). Con due viste pesa
l'originale al 65%. Le zone contese vicino ai capelli possono rimanere
incerte per ViTMatte. La protezione del viso di M1 ha precedenza.
La rifinitura controlla anche le piccole aree di sfondo chiuse tra le
ciocche. Nella parte alta della chioma cerca radici scure collegate ai
capelli che il modello raggruppa con accessori colorati. Controllare le
foto 5 e 6, soprattutto il contorno delle mollette e la distanza fra le ciocche.

Verifica con `.venv\Scripts\python.exe tests\hair_mask.py -v` e
`.venv\Scripts\python.exe tests\compare_masks.py` sulle undici foto numerate.
Il confronto salva maschere, tempi e pagina locale in `test/m2/<dispositivo>/`.
Prima di integrare su main verificare visivamente i bordi, le ciocche fini
e le sovrapposizioni con pelle e abiti.

**M1 · Maschere capelli** implementata e provata sui cinque ritratti locali.
Veloce e Precisa proteggono la pelle del viso quando Selfie Multiclass
indica pelle con probabilità superiore al 65% e capelli sotto il 20%.
Se il filtro produce valori non validi, ripete il passaggio con RGB
normalizzato e conserva la stima precedente nei pixel ancora instabili.
Test con `.venv\Scripts\python.exe tests\hair_mask.py -v`. Senza le foto
locali vengono eseguiti solo i controlli sintetici.

| # | Punto | Peso | Note |
|---|-------|------|------|
| 7A | Iridi, angoli degli occhi, proporzioni del viso e pelle | medio | implementato, in prova |
| 7B.1 | Motore del trucco e maschere facciali | grande | implementato, in prova |
| 7B.2 | Blush, bronzer e illuminante | medio | implementato, in prova |
| 7B.3 | Contouring di zigomi, mandibola e naso | medio | implementato, in prova |
| 7B.4 | Ombretto e punto luce | medio | implementato, in prova |
| 7B.5 | Eyeliner e matita | medio | implementato, in prova |
| 7B.6 | Rossetto avanzato | medio | implementato, in prova |
| 7B.7 | Definizione e riempimento delle sopracciglia | medio | implementato, in prova |
| 7B.8 | Fondotinta e finiture della pelle | medio | implementato, in prova |
| 7B.9 | Lentiggini e dettagli estetici | medio | implementato, in prova |
| 7B.10 | Mascara | medio | implementato, in prova |
| 7B.11 | Preset di trucco trasferibili tra fotografie | medio | implementato, in prova |
| 1 | ~~Ridurre l'escursione dei cursori del viso~~ | piccolo | fatto |
| 2 | ~~Pulsante "volto casuale" con micro variazioni~~ | piccolo | fatto (Ctrl+Z annulla) |
| 3 | ~~Annulla esteso (cursori, ellissi, casuale)~~ | medio | fatto, un passo per gesto |
| 4 | ~~Pennello per le maschere di pelle e iridi~~ | medio | fatto, ritocchi salvati nel progetto |
| 6 | ~~Bocca: labbra e denti~~ | medio | fatto |
| 7 | ~~Pelle avanzata: levigatura, dettaglio e occhiaie~~ | medio | fatto |
| 8 | ~~Capelli in due toni~~ | medio | fatto |
| 8A | ~~Colore libero, cursori e selettore HEX~~ | medio | in prova |
| 8B.1 | Analisi dei capelli e colorazione adattiva | grande | implementato, in prova |
| 8B.2 | Ombre, luci, riflessi e texture | grande | implementato, in prova |
| 8B.3 | Cartella colori professionale | medio | implementato, in prova |
| 8B.4 | Riflessi primari e secondari | medio | implementato, in prova |
| 8B.5 | Colore da una fotografia di riferimento | grande | sospeso |
| 8B.6 | Integrazione radici e punte | medio | implementato, in prova |
| 8B.8 | Calibrazione e ottimizzazione | grande | prima taratura fotografica, in prova |
| 9 | ~~Liquify a pennello libero~~ | grande | in prova · Viso → Libero |
| 10 | Più visi nella stessa foto | medio | |
| 11 | Elaborazione in serie | grande | |
| 12 | ~~Pressione della tavoletta grafica (dimensione e opacità)~~ | medio | fatto per capelli, pelle e iridi · forza liquify al punto 9 |
| 13 | ~~Splash all'avvio e icona del programma~~ | piccolo | fatto · favicon e collegamento desktop |
| 14 | Pulizie tecniche | piccolo | |
| 8B.7 | Preset colore | medio | ultima priorità |

---

## 1. Ridurre l'escursione dei cursori del viso

**Perché.** I cursori sono stati tarati larghi apposta per trovare i limiti. Ora che i limiti sono noti, ±100 deve corrispondere a una modifica ancora credibile, e la corsa deve servire per la regolazione fine.

**Dove.** Tutti i coefficienti sono in `warpPrims()` ([static/index.html:472-539](static/index.html#L472-L539)): il cursore arriva come `x(k)` = valore/100 e viene moltiplicato per un coefficiente fisso (es. `1+0.8*k('eyeSize')`).

**Come.**

1. Spostare i coefficienti in **una sola tabella** `FACE_GAIN` accanto a `FACE_DEF`, così la taratura si fa in un punto:
   ```js
   const FACE_GAIN={ eyeSize:0.25, eyeOpen:0.30, ... };
   const x=k=>(fv[k]||0)/100*FACE_GAIN[k.replace(/[LR]$/,'')];
   ```
   e in `warpPrims()` scrivere `1+x('eyeSize')` al posto di `1+0.8*x('eyeSize')`.
2. Lasciare i cursori a −100…+100: l'interfaccia non cambia, cambia solo quanto vale ogni scatto (più precisione).
3. Valori di partenza proposti, circa un terzo degli attuali; da verificare sulle foto in `test/`:

   | Controllo | Ora | Proposto | | Controllo | Ora | Proposto |
   |---|---|---|---|---|---|---|
   | eyeSize | 0.8 | 0.25 | | mouthSize | 0.6 | 0.20 |
   | eyeOpen | 1.0 | 0.30 | | mouthWidth | 0.6 | 0.20 |
   | eyeWidth | 0.7 | 0.20 | | mouthH | 0.9 | 0.30 |
   | eyeTilt (rad) | 0.6 | 0.15 | | lipUp / lipLow | 0.09 | 0.03 |
   | eyeY / eyeDist | 0.22 | 0.06 | | mouthY | 0.15 | 0.05 |
   | browY / browTilt | 0.25 | 0.08 | | philtrum | 0.08 | 0.03 |
   | irisSize | 0.6 | 0.20 | | smile (v / u) | 0.16 / 0.05 | 0.05 / 0.015 |
   | noseSize | 0.6 | 0.20 | | faceWidth | 0.22 | 0.07 |
   | noseWidth | 0.8 | 0.25 | | jaw | 0.2 | 0.07 |
   | noseY | 0.18 | 0.06 | | cheekbone / cheekY | 0.16 / 0.14 | 0.05 |
   | noseLen | 0.16 | 0.05 | | cheeks | 0.5 | 0.15 |
   | noseTip | 0.8 | 0.25 | | chinY | 0.25 | 0.08 |
   | noseBridge | 1.0 | 0.30 | | chinW | 0.8 | 0.25 |
   | nostril | 0.9 | 0.30 | | forehead | 0.25 | 0.08 |
   | | | | | faceSize | 0.35 | 0.10 |

4. Facoltativo, se serve ancora più finezza vicino a zero: curva di risposta `v*(0.4+0.6*|v|)` invece che lineare. Prima provare solo la riduzione.
5. **Progetti già salvati.** I `.hairmask` contengono i valori dei cursori: con i nuovi coefficienti lo stesso numero dà una deformazione minore. Portare il formato a `v:2` in `saveProject()` e, in `openProject()`, accettare anche `v:1` convertendo ogni valore `nuovo = vecchio × gainVecchio / gainNuovo`, limitato a ±100 (le deformazioni estreme dei vecchi test vengono tagliate al nuovo massimo). Basta tenere la vecchia tabella come costante `FACE_GAIN_V1`.

**Verifica.** Su 3 foto di `test/`, ogni cursore a ±100 deve dare un risultato ancora plausibile; a ±20 la modifica deve essere appena percettibile nel prima/dopo (Y).

---

## 2. Pulsante "volto casuale" (micro variazioni)

**Perché.** Generare rapidamente varianti del volto molto lievi, per provare visi nuovi partendo dalla stessa foto.

**Interfaccia (minimale).**
- Un'icona a dado `button.ic#fRand` nella prima riga di `#fpanel`, accanto a "Azzera tutto" (`#fReset`), quindi sopra i cursori e visibile in tutte le schede del viso. Nessuna etichetta.
- Tooltip: `Volto casuale (R) · Maiusc: varia l'attuale`.
- Scorciatoia **R** nella vista Viso (tasto oggi libero); aggiungere la riga alla tabella F1.
- Disabilitato finché i punti del viso non sono pronti (`!face`).

**Comportamento.**
- **Clic:** nuovo volto. Tutti i cursori di deformazione (schede Occhi, Iridi solo `irisSize`, Naso, Bocca, Struttura) ricevono valori casuali piccoli; quelli non estratti tornano a 0. Non tocca colore e intensità delle iridi, né le ellissi.
- **Maiusc+clic:** variazione del volto attuale (i valori casuali si sommano a quelli presenti): serve per esplorare intorno a un viso che piace.
- Non cumulativo per default: cliccare 20 volte non fa "derivare" il viso verso deformazioni forti.

**Come.**
```js
function gauss(){ let u=0,v=0; while(!u) u=Math.random(); v=Math.random();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v); }
const RAND_SIGMA=8, RAND_MAX=20, RAND_P=0.6, RAND_ASYM=0.25;
function randomFace(add){
  pushFaceUndo();                       // punto 3; finché non c'è, almeno una copia di fv per Ctrl+Z
  const r=()=>Math.random()<RAND_P ? gauss()*RAND_SIGMA : 0;
  const clamp=v=>Math.round(Math.max(-RAND_MAX,Math.min(RAND_MAX,v)));
  for(const [tab,g] of Object.entries(FACE_DEF)) for(const [k,,lo] of g.ctl){
    if(lo!==undefined) continue;        // irisHue, irisAmt: esclusi
    if(SIDED.has(k)){ const b=r(), a=RAND_ASYM*RAND_SIGMA;   // stessa base per i due lati + piccola asimmetria naturale
      for(const S of ['L','R']) fv[k+S]=clamp((add?fv[k+S]:0)+b+(b?gauss()*a:0)); }
    else fv[k]=clamp((add?fv[k]:0)+r());
  }
  buildFacePanel(); touch(); colorDirty=true; draw();
}
```
- Le ampiezze sono espresse in unità del cursore **dopo la riduzione del punto 1**: σ = 8 e tetto ±20 equivalgono a pochi punti percentuali di deformazione, cioè "molto lievi". Le tre costanti restano in cima al blocco per tararle in fretta.
- Con tutti i controlli attivi si usano 49 primitive di warp su 64 (`NW`): c'è margine, ma va ricordato se si aggiungono cursori (vedi punto 14).

**Verifica.** 20 clic di fila su ogni foto di test: nessun risultato deve sembrare deformato; il prima/dopo deve mostrare differenze sottili ma visibili. Maiusc+clic ripetuto deve restare entro ±20 per cursore.

---

## 3. Annulla esteso

**Fatto.** Ctrl+Z e il pulsante Annulla seguono l'ordine delle pennellate e delle modifiche a capelli, pelle, viso ed ellissi di iridi e pupille. Un trascinamento, un azzeramento o un volto casuale occupano un passo ciascuno.

La cronologia condivide il limite `UNDO_BYTES` tra rettangoli della maschera e copie delle regolazioni. Il ricalcolo della maschera elimina solo le pennellate precedenti. L'apertura di una foto o di un progetto svuota la cronologia.

---

## 4. Pennello per le maschere di pelle e iridi

**Fatto.** Il pennello segue la vista attiva. In Colore → Pelle ritocca la pelle. In Viso → Iridi, **H** alterna maniglie e pennello. **A** mostra o nasconde l'area della maschera durante i ritocchi. Nelle altre viste modificabili il pennello continua a ritoccare i capelli.

Ctrl+Z ripristina il livello della pennellata anche dopo un cambio di scheda. I progetti v2 includono due parti PNG facoltative, `skinMask` per la maschera della pelle e `irisFix` per le correzioni delle iridi. Queste ultime restano in coordinate foto quando si modificano le ellissi.

Test su Windows con Edge e i modelli installati tramite `.venv\Scripts\python.exe tests\brush.py`.

---

## 6. Bocca: labbra e denti

**Come.**
- Nuova scheda **Bocca** nel pannello Colore (`.seg` accanto a Capelli/Pelle), cursori: Tonalità, Intensità, Lucido, Denti.
- **Maschera labbra:** poligono esterno delle labbra (già usato in `buildSkin()`) meno il poligono interno della bocca (78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191), sfumato con `filter: blur` proporzionale alla distanza tra le iridi. Disegnata in un canvas come `irisC` e caricata come texture.
- **Colore labbra:** in Oklab come la pelle (resta la texture, si sposta il tono): spostamento di a/b verso il colore scelto con l'intensità.
- **Lucido:** aumentare i riflessi esistenti, cioè L sopra la media locale delle labbra (passa-alto della luminanza), non aggiungere bianco uniforme.
- **Denti:** maschera = poligono interno della bocca ∩ pixel chiari e poco saturi; ridurre b (giallo) e alzare leggermente L. Se la bocca è chiusa la maschera è vuota e il cursore non fa nulla.

---

## 7. Pelle avanzata: levigatura, dettaglio e occhiaie

Nella scheda Pelle, tutti e tre i controlli rispettano la maschera ritoccata col pennello ed escludono i capelli.

- **Leviga** (0..100) attenua le variazioni di luminosità a media scala. Due passate gaussiane WebGL a metà risoluzione calcolano le due sfocature, pesate con la maschera. Le sfocature vengono riutilizzate finché foto e maschere restano invariate.
- **Dettaglio** (−100..+100) regola la texture fine anche con Leviga a zero. I valori negativi la attenuano, zero la conserva e i valori positivi la accentuano.
- **Occhiaie** (−100..+100) segue orientamento e dimensione di ciascun occhio. I valori positivi schiariscono la zona sotto le palpebre inferiori e avvicinano il colore alla media della pelle. I valori negativi la scuriscono con una lieve tinta violacea. Senza punti del viso il controllo non ha effetto.

## 7A. Ritocchi prima del make-up

Implementati il 17/12/2026, in prova.

- **Iridi** con protezione dei riflessi, del bordo e della pupilla. Controllare soprattutto la resa sulle iridi molto scure.
- **Occhi** con altezza indipendente dell'angolo interno ed esterno, anche per lato.
- **Struttura** con altezza e larghezza globali, lati del viso e tempie.
- **Pelle** con occhiaie e rossori regolabili in entrambe le direzioni e piccoli nei posizionabili sulla maschera. Per entrambi i cursori, sinistra accentua e destra attenua.

## 7B. Make-up

### 7B.1. Motore del trucco e maschere facciali

In **Colore → Trucco** (T), ogni zona ha un pigmento HEX e un'intensità. Il controllo globale regola l'intero trucco. L'icona dell'occhio (A) mostra la copertura effettiva. Il confronto senza trucco conserva le altre modifiche. Entrambe le anteprime sono escluse dal PNG.

Il modulo `static/makeup.js` prepara le maschere di incarnato, guance, zigomi, tempie, mandibola, naso, palpebre e sopracciglia. Per le labbra riutilizza la maschera della scheda Bocca. I pigmenti si combinano in Oklab prima di applicare il liquify. Il progetto memorizza le regolazioni per zona e i punti del viso da cui ricostruire le maschere.

### 7B.2. Blush, bronzer e illuminante

Tre voci indipendenti in **Colore → Trucco** con pigmento, intensità, posizione orizzontale e verticale, estensione e sfumatura. Le maschere seguono l'inclinazione del viso e vengono ritagliate sulla pelle prima del liquify. I progetti precedenti mantengono le zone originali e aprono i tre prodotti a intensità zero.

### 7B.3. Contouring di zigomi, mandibola e naso

Il gruppo **Contouring** in **Colore → Trucco** offre tre ombre indipendenti con pigmento, intensità, posizione, spessore e sfumatura. Zigomi e mandibola seguono il profilo visibile del viso e si attenuano sul lato meno esposto. Le due ombre del naso seguono i punti ai lati del dorso. La guida verde si attiva con A.

### 7B.4. Ombretto e punto luce

In **Colore → Trucco → Occhi**, l'ombretto segue la curva della palpebra superiore e il punto luce parte dall'angolo interno. Ogni effetto ha pigmento, intensità, posizione, estensione e sfumatura indipendenti. La zona Palpebre resta disponibile per i progetti precedenti.

### 7B.5. Eyeliner e matita

In **Colore → Trucco → Occhi**, l'eyeliner segue le ciglia superiori e la matita quelle inferiori. Ogni tratto ha pigmento, intensità, lunghezza, distanza dalle ciglia, spessore e sfumatura indipendenti. Lunghezza positiva aggiunge una coda affusolata verso la tempia.

### 7B.6. Rossetto avanzato

In **Colore → Trucco → Rossetto**, la precedente zona Labbra aggiunge coprenza, bordo e finitura. I tre valori partono da zero anche nei progetti precedenti. Il pigmento si applica sopra la tinta di Bocca. La finitura usa la stessa mappa dei riflessi di Lucido e può attenuarli o aumentarli fino al massimo della scheda Bocca.

### 7B.7. Definizione e riempimento delle sopracciglia

In **Colore → Trucco → Sopracciglia**, sei tonalità naturali affiancano il colore libero. Riempimento scurisce le zone più chiare e Definizione aumenta il contrasto dei peli. Spessore e Sfumatura regolano i bordi. Gradiente alleggerisce il pigmento verso il naso. Nei progetti precedenti i cinque cursori partono da zero.

### 7B.8. Fondotinta e finiture della pelle

In **Colore → Trucco → Fondotinta**, il contagocce campiona la pelle originale escludendo capelli, ombre profonde e riflessi intensi. Coprenza regola il peso del pigmento. Uniformità usa le mappe di dettaglio della pelle per attenuare le variazioni di tono intermedie. Finitura va da opaca a luminosa. Nei vecchi progetti la zona Incarnato conserva colore e intensità con i tre nuovi cursori a zero.

### 7B.9. Lentiggini e dettagli estetici

In **Colore → Trucco → Lentiggini**, i punti seguono naso e guance e rispettano le maschere di pelle e capelli. Densità, dimensione, estensione, bilanciamento naso/guance e sfumatura regolano la distribuzione. La matita aggiunge punti con il clic e rimuove anche quelli automatici con il tasto destro. Le frecce cambiano la disposizione mantenendo i punti manuali. Il progetto salva il seme, i punti manuali e le esclusioni della disposizione corrente.

### 7B.10. Mascara

In **Colore → Trucco → Occhi → Mascara**, le ciglia seguono il profilo di ogni palpebra e si assottigliano verso la punta. Lunghezza, densità, spessore e curvatura regolano la forma. Ciglia inferiori parte da zero e regola l'intensità relativa sotto gli occhi. Pigmento e intensità sono indipendenti da Eyeliner e Matita. Nei progetti precedenti il mascara resta disattivato.

### 7B.11. Preset di trucco trasferibili tra fotografie

In **Colore → Trucco**, O salva il preset `.hmlook` e I lo applica alla foto aperta. Si può anche trascinare il file sulla foto. Il preset conserva pigmenti, regolazioni e intensità globali e per zona, inclusa la disposizione delle lentiggini automatiche con le esclusioni. I punti manuali rimangono nel progetto. Le maschere e le deformazioni appartengono alla foto di destinazione. Ctrl+Z annulla l'importazione in un solo passo.

Per le prove del make-up usare `test/make-up test 1.png`, `test/make-up test 2.jpg` e `test/make-up test 3.jpg`. Eseguire `.venv\Scripts\python.exe tests\brush.py --makeup` per i controlli su fondotinta, lentiggini, occhi, mascara, sopracciglia, labbra e preset. Con il solo ritratto incluso in Matplotlib usare `--makeup-sample` al posto di `--makeup`.

Verificare il posizionamento dopo le deformazioni del viso, l'annullamento, la riapertura del progetto e la corrispondenza tra anteprima ed esportazione.

---

## 8. Capelli in due toni (radici / punte)

Nella scheda Capelli, la goccia attiva il secondo tono. Ogni zona ha i propri controlli colore.

- **Passaggio** sposta il centro della transizione dalle radici alle punte.
- **Sfumatura** regola la larghezza della transizione. A zero il passaggio è netto.
- Il gradiente segue la verticale del viso a partire dalla fronte (punto 10) e si adatta alla maschera dei capelli. Per i tagli corti può partire dal bordo superiore della maschera. In assenza di un viso segue la verticale della foto.
- Lo shader calcola il gradiente dalle coordinate dell'immagine e miscela i due risultati di `hairDye()`. Il calcolo degli estremi si ripete solo se cambiano la maschera o i punti del viso.
- Disattivare il secondo tono conserva le impostazioni. I progetti precedenti si aprono con un solo tono.
- Estensione futura: mèches con una texture di rumore allungata nella direzione dei capelli.

---

## 8A. Colore libero (in prova)

- Radici e punte hanno ciascuna un campione cliccabile, un campo HEX a sei cifre e quattro cursori. Tonalità e Saturazione regolano il colore, Luminosità va da −100 (nero) a +100 (bianco), Intensità miscela il risultato con la foto.
- Il selettore nativo offre il contagocce dove supportato. La scelta del campione o del codice HEX porta a 100% un'intensità inizialmente a zero.
- La tinta segue le variazioni di luce delle ciocche. Il campione indica il colore di riferimento. Verificare nero e castano su basi chiare e scure, controllando riflessi e dettaglio delle ombre.
- I progetti con Schiarisci conservano la resa precedente per ciascun tono fino alla modifica dei suoi cursori colore o del campione.

---

## 8B. Motore di colorazione professionale (in sviluppo)

### 8B.1. Analisi e motore cromatico (in prova)

In **Colore → Capelli**, Libera conserva la resa precedente. Adattiva permette il confronto a parità di colore e intensità. La scelta si salva separatamente per radici e punte. I progetti senza questa impostazione usano Libera.

La prima applicazione di Adattiva campiona la foto originale nella maschera dei capelli, con peso ridotto sui bordi semitrasparenti. Il profilo comune usa i percentili 5, 25, 50, 75 e 95 della luminosità Oklab. Con i due estremi formano una LUT di sette punti per ciascuna tinta, interpolata in WebGL. Le modifiche alla maschera invalidano il profilo a fine pennellata. Le modifiche al colore aggiornano solo le curve.

### 8B.2. Ombre, luci, riflessi e texture (in prova)

In **Adattiva**, Ombre e Luci usano la distribuzione della luminosità originale. Lucentezza stima i riflessi dalle zone chiare poco sature e dai picchi locali. Dettaglio regola il contrasto fine rispetto ai quattro pixel adiacenti, pesati con la maschera dei capelli. Ogni tono conserva i quattro valori indipendentemente. A zero si mantiene la resa di 8B.1.

Con `.venv\Scripts\python.exe tests\brush.py --hair` verificare la risposta su campioni sintetici e i bordi della maschera. Senza opzioni verificare il ritratto, il confronto fra motori, l'annullamento, la riapertura e l'esportazione.

### 8B.3. Cartella colori professionale (in prova)

In **Professionale** la serie Naturali offre dieci altezze di tono da 1.0 a 10.0. Ogni tinta associa tre colori ai percentili 5, 50 e 95 della luminosità dei capelli. Il motore interpola in Oklab e conserva le regolazioni di finitura. I colori sono indicativi, da calibrare su campioni reali di ciocche nella fase 8B.8.

### 8B.4. Riflessi primari e secondari (in prova)

In **Professionale** il primo numero indica il tono, le cifre dopo il punto indicano i riflessi. Per esempio 5.43 combina rame e dorato. Il secondario pesa la metà del primario. Ripetere lo stesso riflesso lo intensifica. Selezionare Nessuno come primario ripristina la serie naturale (.0) e azzera il secondario.

I riflessi modificano le componenti a e b di Oklab, con effetto attenuato nelle ombre e nelle luci. Campioni e curva usano gli stessi tre colori. I coefficienti sono provvisori fino alla calibrazione 8B.8.

### 8B.6. Radici e punte (in prova)

Le nove combinazioni di Libera, Adattiva e Professionale mantengono intensità e finiture separate. Con Adattiva o Professionale il passaggio segue la verticale del viso ed esclude lo 0,4% del peso della maschera a ciascun estremo per limitare l'effetto dei pixel isolati. La miscela dei toni e dei bordi avviene in Oklab dove interviene una tinta adattiva. Libera su entrambi i toni conserva il comportamento precedente.

### 8B.8. Calibrazione fotografica e ottimizzazione (in prova)

La curva dei due motori adattivi conserva parte delle ombre nella schiaritura e delle luci nello scurimento. La pendenza dopo il percentile 95 è limitata a 2,2. I riflessi neutri ricevono meno pigmento. Per i colori fuori gamma si riduce la cromaticità a luminosità e tonalità costanti. I due toni condividono l'analisi locale e fuori dalla sfumatura si valuta solo la tinta attiva. I progetti esistenti conservano i parametri e vengono ricalcolati con la nuova resa.

Dopo `tests/compare_masks.py --m3`, eseguire `.venv\Scripts\python.exe tests\color_photos.py` e aprire `test/color/index.html`. Il confronto usa le maschere Ultra salvate, senza punti del viso, con lato massimo di 640 px. Verificare la profondità delle ombre sulla foto 1, il sole diretto sulla 3 e radici e riflessi sulla 6. Per la verifica a piena risoluzione usare il prima/dopo nell'app. Resta da calibrare la cartella su ciocche reali fotografate con luce controllata.

### Fasi rinviate

- **8B.5** Acquisizione del colore da una fotografia di riferimento, sospesa.
- **8B.7** Preset colore, in fondo alla roadmap.

Modalità previste per il motore completo

- **Libera** mantiene i controlli di 8A.
- **Professionale** offre una cartella di altezze di tono e riflessi. Ogni tinta definisce colori per ombre, mezzitoni e luci, calibrati su campioni di ciocche.
- **Riferimento** ricava la distribuzione cromatica dai capelli segmentati in una seconda fotografia e la trasferisce sulla prima.

Analizzare la distribuzione delle luminosità nella maschera, costruire una curva cromatica in Oklab e applicarla in WebGL con una LUT. Separare i riflessi dalla componente pigmentata. Verificare passaggi chiaro/scuro, fedeltà della texture, anteprima interattiva e compatibilità dei progetti. La simulazione fotografica non predice la resa chimica della tinta.

---

## 9. Liquify a pennello libero

**Protezione dei lineamenti nei cursori Viso (17/12/2026, in prova).** Lo scudo (D) usa i contorni rilevati di occhi, sopracciglia, naso e labbra per attenuare gli spostamenti verso le zone vicine. Attivo sulle nuove foto. Viso intero e pennello Libero mantengono il comportamento precedente. Da verificare su ritratti di tre quarti e di profilo.

Implementato il 17/12/2026. Spingi (P), Gonfia (G) e Sgonfia (S) nella vista Viso. La goccia controlla la risposta della forza alla pressione. Da provare con la Wacom.

**Come.**
- Campo di spostamento in una texture (metà risoluzione; due componenti float con filtro lineare se disponibile, altrimenti RGBA8) sommato nel `FS_WARP`: `q = p − disp(q) − campo(q)`.
- Strumenti: Spingi, Gonfia, Sgonfia. Tre icone in una nuova scheda **Libero** del pannello Viso; dimensione e durezza dalla barra in basso (stessi cursori del pennello).
- Ogni pennellata aggiorna il campo con le stesse regole di `dab()`; annulla per rettangoli come la maschera.
- Il campo va salvato nel progetto.

---

## 10. Più visi nella stessa foto

**Come.**
- `face_landmarks()` in [segment.py:393](segment.py#L393) restituisce già fino a 4 visi internamente: restituirli tutti, ordinati per dimensione.
- Il frontend usa il più grande per default; nella vista Viso, se ce n'è più di uno, clic su un viso non attivo = selezionalo (contorno al passaggio del mouse, nessun testo).
- Valori dei cursori e iridi per viso (`fv`, `irisGeom` diventano per indice); nel progetto un array.

---

## 11. Elaborazione in serie

**Come.**
- Nel browser, con File System Access: Ctrl+Maiusc+O sceglie una cartella; per ogni foto: `/mask`, `/skin`, `/face`, applica i valori correnti, esporta `_edit.png` e `_mask.png` in una sottocartella.
- Il liquify a cursori funziona su qualunque viso perché è relativo ai punti; il pennello libero e le ellissi ritoccate non si trasferiscono.
- Avanzamento nella barra di stato (`#info`: "3 / 24"), errori per file in `#err`. Nessuna finestra di dialogo.

---

## 12. Pressione della tavoletta grafica

**Fatto il 17/12/2026** per capelli, pelle e iridi. Le due opzioni sono attive al primo utilizzo. Taratura e fluidità verificate con penna Wacom su un PC senza GPU dedicata. La pressione regola anche la forza del liquify libero (punto 9).

**Perché.** Con la penna, la pressione deve regolare il tratto: premendo di più il pennello diventa più largo e più coprente, premendo di meno più sottile e trasparente.

**Come.**
- **Lettura della pressione.** Nei Pointer Events `e.pressure` (0…1) arriva a ogni movimento; con `getCoalescedEvents()` (già usato in `pointermove`) ogni campione porta la sua pressione. Va usata solo se `e.pointerType==='pen'`: il mouse dichiara sempre 0,5 e lì il pennello resta com'è ora. Con Wacom, XP-Pen, Huion serve Windows Ink attivo nel driver.
- **Curva di risposta.** `p' = p^1.5`, così i tratti leggeri restano controllabili.
- **Dimensione.** Il cursore Dim diventa la dimensione massima (pressione piena); al minimo il raggio scende al 10%: `r = size/2 · (0.1 + 0.9·p')`. Il passo tra le impronte (`strokeTo`) segue la dimensione corrente.
- **Opacità.** L'intensità dell'impronta nel buffer della pennellata scala con `p'`: con il composito `lighten` (massimo) già usato, un tocco leggero dà copertura parziale e ripassando più forte sullo stesso punto la copertura sale, senza accumuli a gradino. Le impronte si disegnano con `globalAlpha=p'` sullo stamp, oppure con stamp in scala di grigi a livelli.
- **Stamp.** Oggi `getStamp()` ne tiene uno per dimensione e durezza: con la pressione la dimensione cambia di continuo, quindi disegnare uno stamp alla dimensione massima e ridurlo con `drawImage` (scala) invece di rigenerarlo.
- **Cursore del pennello.** Il cerchio a video resta alla dimensione massima; un secondo cerchio sottile mostra il raggio alla pressione corrente.
- **Interfaccia (minimale).** Due icone nella barra, accanto a Dim e Durezza: "Pressione → dimensione" e "Pressione → opacità", attivabili separatamente, con tooltip di una riga. Compaiono solo dopo il primo tocco della penna (`pointerType==='pen'`): chi usa il mouse non vede nulla di nuovo. Stato salvato in `localStorage`.
- Vale per tutti i livelli del pennello (capelli, e pelle e iridi dopo il punto 4) e per il liquify libero (punto 9), dove la pressione regola la forza.

---

## 13. Splash all'avvio e icona del programma

**Fatto il 17/12/2026** con le immagini fornite dall'utente. `static/splash.png` misura 1200 × 800 px. Da `static/icon.png` (512 × 512 px) è stato generato `static/icon.ico` con sette dimensioni da 16 a 256 px.

**Splash.**
- Compare al centro dell'area di lavoro dopo 300 ms e sfuma quando risponde `/info` (lo stesso segnale dell'indicatore in basso a destra).
- Solo l'immagine, nessun testo, nessuna barra di avanzamento a parole; l'indicatore in basso a destra resta.
- Se i modelli sono già pronti (`/info` risponde in meno di 300 ms) lo splash non compare, per non avere un lampo a ogni avvio.
- Non blocca: si può già trascinare o aprire una foto, che resta in coda finché i modelli non sono pronti.
- La finestra nera del server non può mostrare immagini: le si dà solo il titolo `HairMask` (`title HairMask` in `HairMask.bat`).

**Icona.**
- La scheda del browser usa `/favicon.ico`, servita da `app.py` con il file `static/icon.ico`.
- Collegamento sul desktop con l'icona: `setup.ps1` crea `HairMask.lnk` che avvia `HairMask.bat`, con `IconLocation` sull'`.ico` (oggetto `WScript.Shell`, `CreateShortcut`). Il `.bat` da solo non può avere un'icona.
- L'avvio resta nel browser predefinito. Il parametro `-ShortcutOnly` di `setup.ps1` ricrea il collegamento senza reinstallare l'ambiente.

---

## 14. Pulizie tecniche

- `_fast()` in [segment.py:233-239](segment.py#L233-L239) ripete il codice di `_refine()`: usare `_refine()`.
- `NW=64` primitive di warp: oggi se ne usano al massimo 49. Prima di aggiungere cursori al liquify contare le primitive o alzare `NW` (ogni primitiva usa 2,5 vettori uniformi; 96 resta sotto i limiti comuni dei driver).
- Annotare in `LEGGIMI.txt` il formato di progetto `v:2` dopo il punto 1.

---

## Checklist per ogni punto

- [ ] Interfaccia: nessuna frase nuova, solo icone con tooltip di una riga e cursori `.fctl`.
- [ ] Scorciatoia aggiunta alla tabella F1.
- [ ] Doppio clic azzera, `blur()` dopo l'uso, `touch()` sulle modifiche.
- [ ] Valori salvati e riaperti dal progetto `.hairmask`.
- [ ] Ctrl+Z annulla l'azione (dopo il punto 3).
- [ ] Esportazione "Salva immagine" coerente con la vista.
- [ ] Provato sulle foto di `test/` con il prima/dopo.
