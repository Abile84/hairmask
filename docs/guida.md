# Ritoccare un ritratto con HairMask

[English](guide.md) · [Installazione rapida](../LEGGIMI.txt) · [Formato dei progetti](hairmask-v2.md)

I nomi in grassetto corrispondono ai comandi inglesi dell’interfaccia.

## Aprire una foto

Dopo l’installazione avvia **HairMask.bat** e lascia aperta la console. Trascina un file JPG, PNG o WebP nel browser oppure premi **Ctrl+O**. Ogni nuova foto parte dalle regolazioni predefinite e conserva la modalità di elaborazione selezionata. Per riprendere un ritocco apri il progetto `.hairmask` salvato.

Premi **F1** per vedere la versione e le scorciatoie. **Esc** chiude la guida. Se hai selezionato un menu con la tastiera, fai clic sullo sfondo della barra prima di usare le scorciatoie a lettera.

## Controllare la selezione

**Precise** combina MediaPipe e ViTMatte per rifinire i bordi. Prova **Fast** per un’anteprima più rapida. Entrambi funzionano su CPU. **Ultra** richiede CUDA e il modello opzionale di analisi del viso. È riservato alla ricerca e alla didattica senza fini commerciali. Vedi [installazione e condizioni dei modelli](../README.md#license).

1. Premi **M** per alternare **Overlay** e **Mask**. Il bianco seleziona i capelli, il nero esclude lo sfondo e il grigio seleziona parzialmente i capelli sottili. **Opacity** regola la visibilità della sovrapposizione.
2. Usa la rotella per lo zoom. Tieni premuto **Spazio** e trascina per spostare la foto. **Ctrl+1** mostra il 100% e **F** adatta la foto alla finestra.
3. Premi **B** per aggiungere (**Add**) o **E** per rimuovere (**Remove**). Il tasto destro o **Alt** invertono temporaneamente il pennello. Usa **Shift+rotella** per **Size** e **Ctrl+rotella** per **Hardness**.
4. Controlla l’attaccatura, le orecchie e gli spazi tra le ciocche. **Ctrl+Z** annulla una pennellata. Cambiando modalità, HairMask ricalcola la selezione e chiede conferma prima di sostituire una maschera ritoccata. **Undo** ripristina maschera e modalità precedenti. **Ctrl+Y** o **Ctrl+Shift+Z** ripetono una modifica annullata. Una nuova modifica elimina quelle da ripetere.

Al primo tocco della penna compaiono i controlli della pressione accanto a **Hardness**. I cerchi regolano il diametro e la goccia regola l’opacità. **Size** fissa il diametro massimo. Il browser ricorda entrambe le preferenze. Se una penna Wacom ignora la pressione, controlla Windows Ink nel driver.

![Selezione dei capelli e strumenti del pennello](screenshots/mask.jpg)

## Provare un colore per i capelli

Premi **C**, scegli **Hair** e aumenta **Intensity**. Un doppio clic su un cursore di regolazione ne ripristina il valore predefinito. Premi **Y** e trascina il divisore per confrontare il risultato oppure tieni premuto il tasto `\` per vedere l’originale.

- **Free** permette di scegliere un colore o regolare **Hue**, **Saturation** e **Brightness**.
- **Adaptive** segue la luce della foto. Regola prima **Shadows** e **Highlights**, poi **Shine** e **Detail**. Controlla il risultato al 100%.
- **Professional** offre tinte numerate. Prova **Level** 7, **Primary** Copper e **Secondary** Gold. Scegli **None** come riflesso primario per tornare alla serie naturale. L’anteprima è indicativa. Il risultato della tinta dipende dai capelli di partenza e dai prodotti.

Per radici scure e punte chiare fai clic sulla goccia **Two tones**. Prova il livello 4 alle radici e il 9.1 alle punte. **Transition** sposta il confine e **Feather** ammorbidisce il passaggio. Il doppio clic ripristina rispettivamente 50 e 40.

![Radici castane sfumate verso punte più chiare](screenshots/tones.jpg)

## Ritoccare pelle e bocca

In **Color → Skin** premi **A** per controllare l’area della pelle. Correggila con il pennello. Regola gradualmente **Temperature**, **Even tone**, **Smooth** e **Detail**. Sposta **Dark circles** e **Redness** verso destra per attenuare occhiaie e rossori o verso sinistra per accentuarli.

Attiva **Beauty marks**, scegli il diametro con **Size** e fai clic per aggiungere un neo o clic destro per rimuoverlo. Disattiva lo strumento per tornare al pennello. In **Mouth** regola **Hue** e **Intensity** per il colore delle labbra, **Gloss** per la lucentezza e **Teeth** per schiarire i denti.

## Applicare e riutilizzare il trucco

Premi **T**, scegli una zona e aumenta **Area intensity**. Premi **A** per controllare la posizione. **Overall makeup** regola tutte le zone insieme e parte da 100. Usa **Compare without makeup** per valutare l’effetto del solo trucco.

| Zona | Prova pratica |
| --- | --- |
| Foundation | Usa **Sample average skin color**, poi regola **Coverage**, **Evenness** e **Finish**. |
| Blush, Bronzer, Highlighter e contorni | Sposta l’effetto con **Horizontal** e **Vertical**. Regola **Spread** e **Feather** per rifinire i bordi. |
| Eyeshadow e Inner highlight | Ingrandisci la foto e controlla la posizione su entrambe le palpebre. |
| Eyeliner ed Eye pencil | Regola **Length**, **Spacing** e **Thickness**. |
| Mascara | Imposta **Length**, **Density** e **Curl**, poi controlla **Lower lashes**. |
| Brows e Lipstick | Prova **Fill** e **Definition** per le sopracciglia e **Coverage**, **Edge** e **Finish** per le labbra. |
| Freckles | Parti dal 55% di intensità. Regola **Density** e **Nose / Cheeks**. **Shuffle freckles** cambia la disposizione automatica. Con **Manual freckles** fai clic per aggiungere un punto o clic destro per rimuoverlo. |

In **Makeup** premi **O** per salvare un file `.hmlook`. Sulla foto successiva premi **T** e poi **I**, oppure trascina il preset sul ritratto. **Ctrl+Z** annulla l’importazione. Campiona di nuovo il fondotinta per adattarlo al nuovo incarnato.

Il preset trasferisce colori, intensità, regolazioni delle zone e disposizione delle lentiggini automatiche con le relative esclusioni. I punti manuali restano associati a ciascuna foto. Il preset esclude immagini, maschere e deformazioni e lascia invariati **Hair**, **Skin**, **Mouth** e **Face**.

## Regolare il viso e le iridi

Premi **V**. In **Eyes** prova una piccola modifica su entrambi i lati prima di intervenire su un solo occhio. **Keep irises round** compensa l’effetto di **Opening** e **Width** sulle iridi. È attivo nelle foto nuove e disattivato nei progetti precedenti che usano già quei cursori. In **Shape**, **Face width** ridimensiona anche i lineamenti, mentre **Face sides** modifica il contorno. **Left** e **Right** seguono la foto e agiscono sui controlli con due lati, come **Jaw**, **Nostrils** e **Smile**. I controlli centrali agiscono sempre su tutta la zona. **D** attiva o disattiva **Protect nearby features** per le regolazioni locali.

In **Irises** ingrandisci l’occhio e adatta le maniglie blu all’iride e quelle bianche alla pupilla. Trascina all’interno per spostare l’ellisse, tieni premuto **Shift** mentre trascini una maniglia per mantenere le proporzioni o fai doppio clic all’interno per ripristinare la stima. **H** alterna maniglie e pennello. Con il pennello attivo, **A** mostra l’area. Controlla il bordo prima di regolare **Hue** e **Intensity**.

In **Liquify** trascina con **Push** (**P**), espandi con **Bloat** (**G**) o restringi con **Pucker** (**S**). **Restore** (**U**) riporta gradualmente la zona sotto il pennello alla forma precedente al Liquify, senza modificare i cursori di Face. Regola prima **Size** e **Hardness**. **Ctrl+Z** annulla un gesto. **Reset liquify** elimina solo le deformazioni a mano libera.

## Salvare e riaprire

| Comando | Scorciatoia | Risultato |
| --- | --- | --- |
| Save project | Ctrl+Alt+S | Progetto modificabile `.hairmask` con la foto originale |
| Save project as | Ctrl+Alt+Shift+S | Copia del progetto in un altro file, su cui proseguono i salvataggi |
| Save image | Ctrl+Shift+S | Ritratto modificato a piena risoluzione, `_edit.png` |
| Save mask | Ctrl+S | Selezione dei capelli in scala di grigi, `_mask.png` |

Salva il progetto prima di cambiare foto. In Chrome ed Edge **Save project** aggiorna il progetto aperto o l’ultimo file scelto. Al primo salvataggio di un progetto riaperto il browser può chiedere il permesso di modificarlo. Negli altri browser ogni salvataggio scarica un nuovo file. Salva di nuovo se fai modifiche durante il salvataggio. Alla riapertura ritrovi le regolazioni e la cronologia di **Undo** riparte vuota. Se la foto è privata, mantieni privato anche il progetto.

### Recuperare il lavoro non salvato

Dopo una breve pausa nelle modifiche HairMask ne conserva una copia nel browser. Se il browser o il PC si blocca, al riavvio compare **Unsaved work** con il nome della foto e l’ora. **Restore** recupera foto, maschere e regolazioni, **Discard** elimina la copia. **Esc** la conserva per l’avvio successivo. Se il disco è lento e hai già aperto un’altra foto, compare `Unsaved work found. Reload the page to recover it.`: salva il lavoro corrente e ricarica la pagina. La cronologia di **Undo** e **Redo** riparte vuota e le modifiche degli ultimi secondi possono mancare.

La copia contiene la foto originale e resta sul PC, nel profilo del browser. HairMask la elimina quando salvi il progetto, apri un’altra foto o scegli **Discard**. Per rimuovere tutte le copie cancella i dati del sito `127.0.0.1` nelle impostazioni del browser. La copia si ritrova solo con lo stesso browser e lo stesso indirizzo e non sostituisce **Save project**. In una finestra in incognito si perde alla chiusura.

## Risolvere i problemi

| Messaggio | Cosa fare |
| --- | --- |
| `Cannot reach HairMask. Restart HairMask.bat.` | Lascia aperta la scheda. Se la maschera dei capelli è caricata, salva il progetto o la maschera in locale prima di riavviare. |
| `Autosave failed: the browser storage is full. Save the project.` | Salva subito il progetto, poi libera spazio sul disco. La copia automatica precedente resta disponibile. |
| `Permission to change the project file denied. Use Save project as.` | Salva di nuovo e consenti la modifica oppure usa **Save project as**. |
| `The project file was moved or deleted. Use Save project as.` | Usa **Save project as** per scegliere un altro file. |
| `Missing models` | Annota i nomi dei file, chiudi HairMask e riesegui **setup.bat**. |
| `Model startup failed. Check the HairMask console.` | Controlla i dettagli nella console e verifica l’installazione. |
| `No face detected.` | Prova un ritratto più nitido con il viso ben visibile. |
| `Port 5077 is in use. Close the other program and restart HairMask.bat.` | Libera la porta oppure imposta `$env:HAIRMASK_PORT='5078'` in PowerShell e avvia `.\HairMask.bat` nella stessa finestra. |

Per le impostazioni della GPU, i modelli opzionali e le altre variabili d’ambiente consulta il [README](../README.md#recommended-for-nvidia-gpus).
