# Dungeon Siege 2 Remastered community archive

## Posting an update
1. Copy `template.json` into the `content/` folder.
2. Rename it to the next number: `0008.json`, `0009.json`, and so on.
3. Set `type` to `release`, `changelog`, `screenshot` or `link`, fill in the fields, delete unused lines.
4. Commit. The site updates in about a minute.

Numbers should stay in order. The site reads `0001.json` upward and tolerates small gaps (up to 24 missing numbers in a row).
Screenshots: upload the image to `images/` and set `"image": "images/your-file.jpg"`.
Site name, links and About text live in `site.json`.


## User mods (`users/`)
Community members can post their own mods under the **User Mods** tab. The tab shows a searchable list; clicking a mod opens its own page (description, download buttons, screenshots, changelog and extra links).

Each user gets a folder named after them, and **each mod gets its own folder inside it**:

```
users/
  users.json                    <- list of approved user folders (owner edits this)
  mod-template.json             <- blank example of a mod.json
  Hades@DK/
    profile.json                <- optional: display name, bio, link
    mods.json                   <- list of this user's mod folders
    content/
      my-mod/
        mod.json                <- everything about the mod
        images/                 <- that mod's screenshots
      another-mod/
        mod.json
```

**Adding a user (owner):** create `users/<name>/` and add the name to `users/users.json`.

**Posting (user, via pull request):** the easiest way is `tools/post-editor.html` (see below), which writes all of this for you. By hand:
1. Create `users/<name>/content/<mod-folder>/mod.json` (copy `users/mod-template.json`). Only `title` and one download link are really needed; every other field is optional.
2. Put screenshots in that mod's `images/` folder and refer to them as `"image": "images/shot.jpg"` (paths are relative to the mod's own folder).
3. Add the mod folder name to `users/<name>/mods.json`.
4. Open a pull request. Only touch your own folder.

The User Mods count on the site is the number of mods (mod folders), not the number of files. To hide a mod without deleting it, set `"ismod": false` in its `mod.json` (the editor has a "Show this mod on the site" checkbox for this).

`profile.json` is optional: `{ "display": "Name", "bio": "Short text", "url": "https://...", "urlLabel": "My page" }`

User mods only appear in the User Mods tab; they do not affect Downloads, Changelog, Gallery or Resources.

### Mod editor (no JSON by hand)
Open `tools/post-editor.html` in Chrome or Edge (double-click it, no server needed), click **Open my folder** and choose your folder inside `users/`. Create, edit and delete mods with a form; the mod folders, `mod.json`, image copies and `mods.json` are written for you, and **Preview page** / **Preview list** show how it will look. In other browsers use **Import folder** and **Download zip**.
