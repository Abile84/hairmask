# HairMask — cose da implementare

Stato al 16/12/2026. Fatto finora: maschera capelli (MediaPipe + ViTMatte), pennello con durezza, ricolore di capelli, iridi e incarnato, liquify del viso a cursori, ellissi delle iridi, prima/dopo, progetti `.hairmask`, una sola copia attiva, setup aggiornato.

---

## Regola fissa: l'interfaccia resta minimale com'è ora

Ogni punto di questo documento va implementato **senza aggiungere ingombro**. L'aspetto attuale è il riferimento.

- **Niente testo descrittivo** a video: né sottotitoli, né istruzioni, né note sotto i cursori, né messaggi di stato vuoto. Restano solo etichette brevi, valori, unità e errori di una frase in `#err`.
- **Strumenti e azioni come icone** (`button.ic`) con tooltip di una riga: nome + scorciatoia. Es. `title="Volto casuale (R)"`.
- **Nessun pannello nuovo** se il controllo può stare in uno esistente: barra in basso, pannello Colore (`#cpanel`, schede Capelli/Pelle), pannello Viso (`#fpanel`, schede Occhi/Iridi/Naso/Bocca/Struttura).
- **Controlli opzionali nascosti** finché non servono (come `#skinShow` che compare solo nella scheda Pelle).
- **Scorciatoie** solo nei tooltip e nella finestra F1 (`#help`), mai a video.
- Stessa grafica dei controlli esistenti: `.seg`, `.fctl` (griglia etichetta / cursore / valore), stessi colori e dimensioni.
- Ogni nuovo cursore: doppio clic = azzera, `pointerup` → `blur()` per non rubare le scorciatoie, `touch()` per segnare il progetto come modificato.

Controllo da fare a fine di ogni punto: la barra non si allarga, nessun pannello diventa più largo di 400 px, nessuna frase fissa nuova.

---

## Priorità

| # | Punto | Peso | Note |
|---|-------|------|------|
| 1 | ~~Ridurre l'escursione dei cursori del viso~~ | piccolo | fatto |
| 2 | ~~Pulsante "volto casuale" con micro variazioni~~ | piccolo | fatto (Ctrl+Z annulla) |
| 3 | Annulla esteso (cursori, ellissi, casuale) | medio | rende sicuro il 2 |
| 4 | Pennello per le maschere di pelle e iridi | medio | |
| 5 | Preset di cursori | piccolo | |
| 6 | Bocca: labbra e denti | medio | |
| 7 | Pelle avanzata: levigatura e occhiaie | medio | |
| 8 | Capelli in due toni | medio | |
| 9 | Liquify a pennello libero | grande | |
| 10 | Più visi nella stessa foto | medio | |
| 11 | Elaborazione in serie | grande | |
| 12 | Pressione della tavoletta grafica (dimensione e opacità) | medio | priorità bassa |
| 13 | Splash all'avvio e icona del programma | piccolo | priorità bassa, immagini fornite dall'utente |
| 14 | Pulizie tecniche | piccolo | |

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

**Oggi** Ctrl+Z annulla solo le pennellate della maschera (`undo` contiene rettangoli di alpha, [static/index.html:1014](static/index.html#L1014)). Cursori, ellissi delle iridi e il volto casuale non si possono annullare.

**Come.**
- Le voci della pila diventano tipizzate: `{kind:'mask',x,y,d}` (come ora) oppure `{kind:'state', fv, sk, hair:{hue,amt,lift}, iris}` con una copia leggera dei valori.
- Si salva uno stato **all'inizio** di ogni gesto: `pointerdown` su un cursore, inizio trascinamento di un'ellisse (`irisDrag`), clic su Azzera / Casuale / doppio clic che azzera. Non a ogni `input`, altrimenti un trascinamento diventa cento passi.
- `doUndo()` ripristina in base a `kind`: per `state` riassegna i valori, ricostruisce i pannelli (`buildFacePanel`, `buildSkinPanel`, `setHue/setAmt/setLift`), `paintIris()` se cambiano le ellissi, `colorDirty=true`.
- Il limite `UNDO_BYTES` resta valido: le voci `state` pesano pochi KB.
- Nessun cambiamento di interfaccia: stesso pulsante e stessa scorciatoia. Ripeti (Ctrl+Y) solo se serve davvero.

---

## 4. Pennello per le maschere di pelle e iridi

**Perché.** Se la selezione automatica sbaglia (vestiti color carne, iride coperta da un ciuffo) oggi non si può correggere.

**Come.**
- Generalizzare il pennello: oggi usa direttamente `maskC / mctx / maskA`. Raccoglierli in un oggetto `Layer {c, ctx, A}` e far lavorare `dab / flush / readAlpha / endStroke / doUndo` sul **livello attivo**.
- Livello attivo per contesto, senza nuovi selettori: viste Sovrapposta/Maschera → capelli; Colore scheda Pelle → pelle; Viso scheda Iridi con maniglie nascoste (H) → iridi.
- Pelle: il pennello modifica `skinC` direttamente; dopo ogni pennellata `skinStats()` e `skinTexDirty=true`.
- Iridi: `paintIris()` ridisegna la maschera dalla geometria e cancellerebbe i ritocchi. Tenere un livello di correzione separato (aggiungi/togli) e combinarlo dopo `paintIris()`.
- Le voci di annulla portano anche il livello (`layer:'skin'`).
- Salvare nel progetto anche le maschere di pelle e iridi ritoccate (nuove parti in `meta.parts`).
- Interfaccia: nessun pulsante nuovo, riusa Aggiungi/Rimuovi, Dim, Durezza della barra. Il cursore del pennello compare anche dove oggi è disattivato.

---

## 5. Preset di cursori

**Come.**
- File `.hmpreset` = JSON con solo `hair`, `skin`, `face.values` (stesso formato di `meta` del progetto, senza foto né punti).
- Salvataggio: Ctrl+Alt+P (o voce nel tooltip del pulsante progetto). Apertura: lo stesso Ctrl+O e il trascinamento, che riconoscono l'estensione in `openAny()` e applicano i valori con `applySettings()` alla foto aperta senza ricaricarla.
- Nessun elenco di preset nell'app: i file stanno dove li mette l'utente. Zero ingombro.

---

## 6. Bocca: labbra e denti

**Come.**
- Nuova scheda **Bocca** nel pannello Colore (`.seg` accanto a Capelli/Pelle), cursori: Tonalità, Intensità, Lucido, Denti.
- **Maschera labbra:** poligono esterno delle labbra (già usato in `buildSkin()`) meno il poligono interno della bocca (78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 191, 80, 81, 82, 13, 312, 311, 310, 415), sfumato con `filter: blur` proporzionale alla distanza tra le iridi. Disegnata in un canvas come `irisC` e caricata come texture.
- **Colore labbra:** in Oklab come la pelle (resta la texture, si sposta il tono): spostamento di a/b verso il colore scelto con l'intensità.
- **Lucido:** aumentare i riflessi esistenti, cioè L sopra la media locale delle labbra (passa-alto della luminanza), non aggiungere bianco uniforme.
- **Denti:** maschera = poligono interno della bocca ∩ pixel chiari e poco saturi; ridurre b (giallo) e alzare leggermente L. Se la bocca è chiusa la maschera è vuota e il cursore non fa nulla.

---

## 7. Pelle avanzata: levigatura e occhiaie

**Levigatura (separazione di frequenza).**
- Due passate di sfocatura gaussiana separabile in WebGL (orizzontale + verticale, su FBO a metà risoluzione) per ottenere la banda media (imperfezioni) e quella bassa.
- Risultato: `x − k·(sfocatura_piccola − sfocatura_grande)` sulla maschera della pelle: attenua macchie e rughe e lascia intatti i pori (alta frequenza).
- Cursore **Leviga** (0…100) nella scheda Pelle.

**Occhiaie.**
- Maschera dai punti del viso: zona sotto la palpebra inferiore fino a metà zigomo, sfumata.
- Alzare L e avvicinare a/b alla media della pelle (`skinMean`).
- Cursore **Occhiaie** (0…100) nella scheda Pelle.

Entrambi i cursori nella scheda Pelle esistente: nessun pannello nuovo.

---

## 8. Capelli in due toni (radici / punte)

**Come.**
- Nella scheda Capelli, un'icona che attiva il secondo tono; solo quando è attiva compaiono Tonalità 2, Intensità 2, Passaggio, Sfumatura.
- **Coordinata lungo il capello:** distanza dalla linea dell'attaccatura, approssimata con la proiezione sull'asse verticale del viso (`v` già calcolato in `warpPrims`) a partire dalla fronte (punto 10), normalizzata sull'estensione della maschera capelli. Calcolata in JS una volta per foto in una texture di gradiente.
- Nel shader: `T = mix(T1, T2, smoothstep(pass−sf, pass+sf, g))`, stessa funzione `dye()`.
- Estensione futura: mèches con una texture di rumore allungata nella direzione dei capelli.

---

## 9. Liquify a pennello libero

**Come.**
- Campo di spostamento in una texture (metà risoluzione; RG in float se c'è `OES_texture_float`, altrimenti codificato su RGBA8) sommato nel `FS_WARP`: `q = p − disp(q) − campo(q)`.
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
- Nel browser, con File System Access: Ctrl+Maiusc+O sceglie una cartella; per ogni foto: `/mask`, `/skin`, `/face`, applica i valori correnti (o un preset), esporta `_edit.png` e `_mask.png` in una sottocartella.
- Il liquify a cursori funziona su qualunque viso perché è relativo ai punti; il pennello libero e le ellissi ritoccate non si trasferiscono.
- Avanzamento nella barra di stato (`#info`: "3 / 24"), errori per file in `#err`. Nessuna finestra di dialogo.

---

## 12. Pressione della tavoletta grafica (priorità bassa)

**Perché.** Con la penna, la pressione deve regolare il tratto: premendo di più il pennello diventa più largo e più coprente, premendo di meno più sottile e trasparente.

**Come.**
- **Lettura della pressione.** Nei Pointer Events `e.pressure` (0…1) arriva a ogni movimento; con `getCoalescedEvents()` (già usato in `pointermove`) ogni campione porta la sua pressione. Va usata solo se `e.pointerType==='pen'`: il mouse dichiara sempre 0,5 e lì il pennello resta com'è ora. Con Wacom, XP-Pen, Huion serve Windows Ink attivo nel driver.
- **Curva di risposta.** `p' = p^1.5` (da tarare), così i tratti leggeri restano controllabili.
- **Dimensione.** Il cursore Dim diventa la dimensione massima (pressione piena); al minimo il raggio scende al 10%: `r = size/2 · (0.1 + 0.9·p')`. Il passo tra le impronte (`strokeTo`) segue la dimensione corrente.
- **Opacità.** L'intensità dell'impronta nel buffer della pennellata scala con `p'`: con il composito `lighten` (massimo) già usato, un tocco leggero dà copertura parziale e ripassando più forte sullo stesso punto la copertura sale, senza accumuli a gradino. Le impronte si disegnano con `globalAlpha=p'` sullo stamp, oppure con stamp in scala di grigi a livelli.
- **Stamp.** Oggi `getStamp()` ne tiene uno per dimensione e durezza: con la pressione la dimensione cambia di continuo, quindi disegnare uno stamp alla dimensione massima e ridurlo con `drawImage` (scala) invece di rigenerarlo.
- **Cursore del pennello.** Il cerchio a video resta alla dimensione massima; un secondo cerchio sottile mostra il raggio alla pressione corrente.
- **Interfaccia (minimale).** Due icone nella barra, accanto a Dim e Durezza: "Pressione → dimensione" e "Pressione → opacità", attivabili separatamente, con tooltip di una riga. Compaiono solo dopo il primo tocco della penna (`pointerType==='pen'`): chi usa il mouse non vede nulla di nuovo. Stato salvato in `localStorage`.
- Vale per tutti i livelli del pennello (capelli, e pelle e iridi dopo il punto 4) e per il liquify libero (punto 9), dove la pressione regola la forza.

---

## 13. Splash all'avvio e icona del programma (priorità bassa)

**Immagini fornite dall'utente.**
- Splash: un PNG (consigliato 1200 × 800 px circa, sfondo trasparente o scuro come l'app, `#141414`), da mettere in `static/splash.png`.
- Icona: un PNG quadrato 512 × 512 px (o un `.ico` già pronto), da mettere in `static/icon.png`. Il `.ico` a più dimensioni (16, 32, 48, 256) si ricava con Pillow, già installato nell'ambiente.

**Splash.**
- Sovrapposto al centro dell'area di lavoro mentre i modelli si caricano: compare all'apertura della pagina e sparisce con una dissolvenza breve quando risponde `/info` (lo stesso segnale dell'indicatore in basso a destra).
- Solo l'immagine, nessun testo, nessuna barra di avanzamento a parole; l'indicatore in basso a destra resta.
- Se i modelli sono già pronti (`/info` risponde in meno di 300 ms) lo splash non compare, per non avere un lampo a ogni avvio.
- Non blocca: si può già trascinare o aprire una foto, che resta in coda finché i modelli non sono pronti.
- La finestra nera del server non può mostrare immagini: le si dà solo il titolo `HairMask` (`title HairMask` in `HairMask.bat`).

**Icona.**
- Favicon della scheda del browser: route `/favicon.ico` in `app.py` (oggi risponde 404, si vede nel log) che serve `static/icon.ico`, più `<link rel="icon">` in `index.html`.
- Collegamento sul desktop con l'icona: `setup.ps1` crea `HairMask.lnk` che avvia `HairMask.bat`, con `IconLocation` sull'`.ico` (oggetto `WScript.Shell`, `CreateShortcut`). Il `.bat` da solo non può avere un'icona.
- Facoltativo: aprire l'app in una finestra senza barre del browser (`--app=http://127.0.0.1:5077` di Chrome/Edge), così l'icona compare anche nella barra delle applicazioni.

---

## 14. Pulizie tecniche

- `_fast()` in [segment.py:233-239](segment.py#L233-L239) ripete il codice di `_refine()`: usare `_refine()`.
- `el.ondblclick` in `buildFacePanel()` contiene `set(k==='irisAmt'?0:0)`: semplificare in `set(0)`.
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
