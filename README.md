# Silver Dock

A dock for GNOME Shell 46 to 51, on Wayland and X11. At the bottom or top it also
holds the top bar's menu, clock, tray and system menu.

<p align="center">
  <img src="screenshots/silver.png" alt="Silver design: one bar">
  <br><sub>Silver</sub>
</p>
<p align="center">
  <img src="screenshots/silver-islands.png" alt="Silver design with islands">
  <br><sub>Silver with islands</sub>
</p>
<p align="center">
  <img src="screenshots/float.png" alt="Floating design: icons without a bar, menu, clock and tray on chips">
  <br><sub>Float</sub>
</p>

## Features

- Any screen edge, on one monitor or all. On the left or right the top bar keeps its content, optionally in the dock's look
- Dock look, a color of your own, the wallpaper's or the shell and GTK theme's colors, optionally tinted app icons. The wallpaper behind the bar blurred, the app in front on a soft tile
- Three designs: Silver Dock's own, floating, where the icons stand free on the desktop and only the menu button, the clock and the tray sit on chips of their own, and transparent with only the icons
- All mark the focused app in the system accent (GNOME 47 and later) and show the time over the date. Silver Dock puts the tray on a soft pill, optionally the menu button, the apps and the clock with the tray sit on separate islands
- Silver Dock and floating light or dark: as the design has it, fixed, or following the system's dark style
- Hover styles magnify, ripple, lift, lift and grow, or none
- Icons pop in and out, squash on click, rise in a wave after login, bounce until a starting app shows its window and wiggle when it asks for attention. Window dots glide, badges pop, windows minimize into their icon, top bar buttons lift, the ArcMenu button takes off
- Window dots, app names on hover, the app menu on right click. Left and middle click do what you pick, previews of several windows by default. Scrolling over an icon switches its windows, on a free spot the workspaces
- Right click on a free spot for the settings. Ctrl+Alt+Tab reaches the icons, the arrow keys move along, the Menu key opens the app menu
- Window previews on hover, resting on one shows only that window
- Drag to rearrange, pin and unpin, an unpinned app goes up in a little cloud
- Badges and progress bars (Unity LauncherEntry), the notification count for apps without their own
- Media controls in the right click menu of apps that play something (MPRIS)
- Trash and drives with open, empty and eject, the downloads folder with its newest files, the system load as a small gauge
- Recent files in an app's right click menu
- The weather next to the clock with a forecast on click (Open-Meteo, for a place you type in). Off by default, when on, Open-Meteo sees the place and your IP address
- A clock on the desktop, off by default: a card in the look of the dock or one of 25 plain designs, analog and digital. Place, size, time zone and date to taste, drag it with the mouse. It draws everything itself and never goes online
- Tray icons collected behind an arrow, the ones you pick stay in the bar
- Over a fullscreen window the bar stays out of the way. The ArcMenu key brings it along, after a click on the bar it stays for the volume and the other menus until Escape or a click back into the window
- Separators, a soft shadow, autohide, opaque while a window touches the bar. A hidden bar comes back when the pointer pushes against the edge or an app asks for attention
- Tells about a new version, shows what is new and installs it on a click. It asks GitHub once a day, GitHub sees your IP address then. Installing without asking is off by default and waits three days after a release, not looking at all is an option too

Every extra can be switched off in the preferences, their window takes the dock's colors.

## Install

Download the ZIP from [gnome-look.org](https://www.gnome-look.org/p/2381251/) or the
[GitHub releases](https://github.com/simonlinuxcraft/silver-dock/releases/latest) and install it:

```
gnome-extensions install --force silverdock-v*.zip
```

Log out and back in, then `gnome-extensions enable silver-dock@simonlinuxcraft.github.io`.
Switch other docks off (ubuntu-dock, dash-to-dock, dash-to-panel).

### From source

`main` can be ahead of the latest release. Pack it in this folder, the ZIP is named
after `version-name` in `metadata.json`, and install it as above:

```
gnome-extensions pack --force --podir=po --extra-source=LICENSE --extra-source=prefs.css --extra-source=clockdata $(ls *.js | grep -vE '^(extension|prefs)\.js$' | sed 's/^/--extra-source=/') .
mv silver-dock@simonlinuxcraft.github.io.shell-extension.zip silverdock-v$(sed -n 's/.*"version-name": "\(.*\)".*/\1/p' metadata.json).zip
```

For development, install the ZIP the same way or try changes with `test/smoke.sh --show`.
Do not link this folder into the extensions folder: removing or updating the extension then
deletes the repository.

## Test

GNOME internals stay in `takeover.js` (`dock.js` only reads `_delegate` of menus), version
differences live in `compat.js`.

```
gjs -m test/layout-test.js   # hover math
gjs -m test/clock-test.js    # all clock designs keep to the size
gjs -m test/colors-test.js   # GTK theme colors
gjs -m test/version-test.js  # version compare, release notes
test/smoke.sh                # headless GNOME Shell: enable/disable, settings, prefs, demo apps
test/smoke.sh --show         # the same in a window (needs mutter-dev-bin)
test/gnome.sh [46 47 ...]    # smoke.sh on GNOME 46 to 49 and 51 in podman, X11 too up to 48
```

The test shell has its own D-Bus and settings, the running session is not touched.
For a new GNOME release add it to `shell-version` in `metadata.json` and run the tests.

## Translations

`po/` holds the catalogs, `test/smoke.sh` compiles them into `locale/`. After changing texts:

```
xgettext --from-code=UTF-8 --language=JavaScript --keyword=_ --package-name=silver-dock -o po/silver-dock.pot clockprefs.js dock.js files.js media.js places.js prefs.js previews.js tray.js update.js weather.js
msgmerge --update po/de.po po/silver-dock.pot
```

A new language starts with `msginit -l <lang> -i po/silver-dock.pot -o po/<lang>.po`.

## Releases

The updater reads the latest GitHub release. It needs the tag `v` plus `version-name`, that version
in the tag's `metadata.json`, the ZIP as `silverdock-v<version>.zip`, and what is new as the release text.
Never remove or rename a settings key: until the next login the old code runs on the new files.

## License

GPL-2.0-or-later, see `LICENSE`. The outlines in `clockdata/fonts` come from free fonts, their licenses (OFL, Ubuntu Font
Licence) lie next to them.

Silver Dock is free of charge and comes as is, without warranty of any kind. As far as the law
allows, the author is not liable for damage from using, installing or updating it. Sections 11
and 12 of the license apply.
