# Dungeon Siege 2 Remastered community archive

## Posting an update
1. Copy `template.json` into the `content/` folder.
2. Rename it to the next number: `0008.json`, `0009.json`, and so on.
3. Set `type` to `release`, `changelog`, `screenshot` or `link`, fill in the fields, delete unused lines.
4. Commit. The site updates in about a minute.

Numbers should stay in order. The site reads `0001.json` upward and tolerates small gaps (up to 24 missing numbers in a row).
Screenshots: upload the image to `images/` and set `"image": "images/your-file.jpg"`.
Site name, links and About text live in `site.json`.

## Changelog (`CHANGELOG.txt`)
The **Changelog** tab is read straight from `CHANGELOG.txt` in the repository root (Nexus changelogs are no longer used). To update it, replace `CHANGELOG.txt` with the new version in a pull request; the site shows it as soon as the change is merged.

The file is plain text. Each release starts with a line like:

```
Dungeon Siege II Remastered 0.6.7 Preview — 2026-12-07
```

(title, version, optional label such as `Preview`, a dash, the date as YYYY-MM-DD, and an optional note in brackets). Under it, an optional intro paragraph, then sections: a short heading line with no full stop at the end, followed by `- ` bullets (wrapped lines indented) and/or plain paragraphs. Blank lines separate the intro and the sections. Newest release first.

## Synced from Nexus (`nexus.json`)
`.github/workflows/sync-nexus.yml` runs `scripts/sync-nexus.mjs` every 6 hours (or by hand from the Actions tab) and rewrites `nexus.json` with the mod's files (**Downloads**), the mod page description (**Overview**, shown as the first tab) and its gallery (**Gallery**). The Overview tab only appears once a sync has stored a description. The **Installation** tab is built from the same description: everything from the "Installation instructions" heading up to the "Main features" heading, so editing those steps on Nexus updates the tab on the next sync. Downloads are grouped by their Nexus file category (Main, Optional, Update, Miscellaneous), with archived, old and removed files in a collapsed "Archived files" section grouped by version. Don't edit `nexus.json` by hand; the next sync overwrites it.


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

**Adding a user (owner "Me/I"):** can create `users/<name>/` and add the name to `users/users.json` when requested in our discord.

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
