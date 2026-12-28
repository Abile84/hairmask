# Synthetic tests

Run from the repository root with the app dependencies installed, Node 24 or newer and npm.
No portraits, model weights, Flask server or NVIDIA GPU are needed.

```powershell
.venv\Scripts\python.exe tests/hair_mask.py
npm.cmd install --no-save --ignore-scripts playwright@1.61.1
npx.cmd playwright install chromium
node tests/run.cjs
```

`tests/run.cjs` shares one browser between the test files. `node --test tests/*.test.cjs` opens one per file and takes longer. To run a single file use `node --test tests/faces.test.cjs`.

Set `CHROME_PATH` to an existing Chrome executable to skip the Chromium download.

## Formatting

Prettier formats the JavaScript files. GitHub checks them with the same version.

```powershell
npx.cmd --yes prettier@3.10.3 --write "static/*.js" "tests/*.{js,cjs}"
```
