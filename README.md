# Framed

A calm, structured look for Claude Code, with matching Warp themes. Warm neutrals, one green accent, fills instead of borders, and clear spacing between sections.

- **Your messages** sit in a full-width green band.
- **Replies** stay neutral, with headings, tables and code panels set apart by soft fills.
- **Light and dark** follow your Warp theme automatically.

## Install the Claude Code mod

At a Claude Code prompt:

```
/plugin install lumen-framed --marketplace shyam-optisigns/framed-terminal
```

Answer `y` to add the marketplace, then press Enter for the user scope. If you have the original `lumen` mod installed, disable it first.

From a shell instead:

```
claude plugin install lumen-framed --marketplace shyam-optisigns/framed-terminal
```

## Install the Warp themes

```
mkdir -p ~/.warp/themes && curl -fsSL -o ~/.warp/themes/framed.yaml https://raw.githubusercontent.com/shyam-optisigns/framed-terminal/main/warp/framed.yaml && curl -fsSL -o ~/.warp/themes/framed-light.yaml https://raw.githubusercontent.com/shyam-optisigns/framed-terminal/main/warp/framed-light.yaml
```

Then pick **Framed** or **Framed Light** in Warp → Settings → Appearance → Themes. For accurate colors, set **Enforce minimum contrast** to **Never**.

## Credits

A fork of [lumen](https://github.com/dennis-nguyen0909/lumen) by Duy Nguyen, MIT licensed. See `LICENSE` and `docs/THIRD_PARTY_NOTICES.md`.
