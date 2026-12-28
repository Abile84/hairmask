# Appunti per riprendere: release 0.3.0

Scritti il 29 dicembre 2026. File temporaneo, solo su questo branch: non va unito a `main`.

## Situazione

- `main` è a `b57d674`, con tutti i test verdi. Nessuna PR di codice aperta.
- L'ultima versione pubblicata è la 0.2.0. Su `main` ci sono già novità non pubblicate: più volti, cartelle di foto, colpi di luce, look, HEIC, nuovi formati di export.
- Nella [roadmap](https://github.com/Abile84/hairmask/blob/main/ROADMAP.md) ci sono 53 attività aperte.

## Proposta, ancora da confermare

Pubblicare la 0.3.0 prima di affrontare il resto della roadmap, dopo tre correzioni in PR separate:

1. [#58](https://github.com/Abile84/hairmask/issues/58): nell'elaborazione di una cartella, file con nomi simili si sovrascrivono. Codice in `static/batch.js`.
2. [#63](https://github.com/Abile84/hairmask/issues/63), solo la parte minima: salvare i progetti come v3 e continuare a leggere v1 e v2. Oggi la 0.2.0 apre i progetti con più volti o look e perde quei dati quando salva. Codice in `static/project.js`. Da provare: la 0.2.0 deve rifiutare un file v3.
3. [#57](https://github.com/Abile84/hairmask/issues/57): un'iride trascinata troppo lontano rende il progetto impossibile da riaprire. Codice in `static/iris.js` e `static/project.js`.

Conseguenza della scelta su v3: le versioni successive dovranno continuare ad aprire i progetti della 0.3.0. La #63 resta aperta per la parte rimanente.

## Prima di pubblicare

- [ ] Installazione pulita con `setup.bat`
- [ ] Aggiornamento dalla 0.2.0
- [ ] Prova con i modelli veri e una foto HEIC (i test dell'editor usano modelli simulati)
- [ ] PR di release: `VERSION` a 0.3.0 e, in `CHANGELOG.md`, `## Unreleased` che diventa `## 0.3.0`

Quando la PR arriva su `main`, GitHub pubblica la release da solo perché `VERSION` è cambiato.

## Dopo la 0.3.0

- 0.3.1: [#59](https://github.com/Abile84/hairmask/issues/59), [#60](https://github.com/Abile84/hairmask/issues/60), [#61](https://github.com/Abile84/hairmask/issues/61), [#62](https://github.com/Abile84/hairmask/issues/62). Dalla lettura del codice, le prime tre sono già nella 0.2.0, la #62 almeno in parte.
- [#54](https://github.com/Abile84/hairmask/issues/54): recupero dopo un crash. Va prima verificato su un altro computer: lanciare qualche volta `node tests/run.cjs`.

## Sull'altro PC

Se il repository c'è già:

```sh
git fetch
git switch notes/ripresa-0.3.0
```

Altrimenti, prima `git clone https://github.com/Abile84/hairmask.git` e `cd hairmask`.

Per lavorare al codice tornare su `main` con `git switch main` e `git pull`. Per i test dell'editor serve Node:

```sh
npm install --no-save --ignore-scripts playwright@1.61.1
npx playwright install chromium
node --test tests/*.test.cjs
```

## Da dire a Claude per ripartire

> Leggi APPUNTI.md sul branch notes/ripresa-0.3.0. Torna su main aggiornato e prepara le tre correzioni (#58, #63 parte minima, #57), una PR per ciascuna.
