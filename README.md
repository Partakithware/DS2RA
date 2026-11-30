# Dungeon Siege 2 Remastered community archive

## Posting an update
1. Copy `template.json` into the `content/` folder.
2. Rename it to the next number: `0008.json`, `0009.json`, and so on.
3. Set `type` to `release`, `changelog`, `screenshot` or `link`, fill in the fields, delete unused lines.
4. Commit. The site updates in about a minute.

Numbers should stay in order. The site reads `0001.json` upward and tolerates small gaps (up to 24 missing numbers in a row).
Screenshots: upload the image to `images/` and set `"image": "images/your-file.jpg"`.
Site name, links and About text live in `site.json`.

## Preview locally
Browsers block file loading from disk, so run `python3 -m http.server` in this folder and open http://localhost:8000.
