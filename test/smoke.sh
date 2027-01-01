#!/bin/bash
# Headless GNOME Shell with its own D-Bus and dconf: enable/disable, settings, fails on errors.
# --show: in a window with Ubuntu's defaults and ArcMenu (needs mutter-dev-bin).
# --x11: X11 on Xvfb instead of Wayland, for GNOME before 50 (see test/gnome.sh).

# One block: bash reads a running script piecewise, an edit during --show would run fragments.
{
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
uuid=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$root/metadata.json")
schema=org.gnome.shell.extensions.silver-dock
show=
x11=
for arg in "$@"; do
    case $arg in
    --show) show=1 ;;
    --x11) x11=1 ;;
    *) echo "usage: $0 [--x11 | --show]" >&2; exit 2 ;;
    esac
done
work=$(mktemp -d)
ext=$work/data/gnome-shell/extensions
mkdir -p "$ext"
ln -s "$root" "$ext/$uuid"
glib-compile-schemas "$root/schemas"
for po in "$root"/po/*.po; do
    lang=$(basename "$po" .po)
    mkdir -p "$root/locale/$lang/LC_MESSAGES"
    msgfmt --check -o "$root/locale/$lang/LC_MESSAGES/silver-dock.mo" "$po"
done

mode=(--headless --virtual-monitor 1280x800 --virtual-monitor 1024x768)
if [[ $show ]]; then
    mode=(--devkit)
    if [[ -f /usr/share/gnome-shell/modes/ubuntu.json ]]; then
        mode+=(--mode=ubuntu)
    fi
    # Desktop Icons restarts in a loop without a desktop folder.
    mkdir -p "$work/config" "$work/desktop"
    printf 'XDG_DESKTOP_DIR="%s"\n' "$work/desktop" >"$work/config/user-dirs.dirs"
    arcmenu=${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/arcmenu@arcmenu.com
    if [[ -e $arcmenu ]]; then
        ln -s "$arcmenu" "$ext/"
    fi
fi

# Per run: a parallel run removing the shared change file leaves the other shell on stale
# settings. No hyphen, it ends up in a D-Bus object path.
db=silverdocktest$$
printf 'user-db:%s\n' "$db" >"$work/dconf-profile"
export DCONF_PROFILE="$work/dconf-profile" XDG_DATA_HOME="$work/data" XDG_CONFIG_HOME="$work/config" \
    XDG_STATE_HOME="$work/state" XDG_CACHE_HOME="$work/cache"
if [[ ! $show ]]; then
    export LC_ALL=C
    unset WAYLAND_DISPLAY DISPLAY
fi
if [[ $x11 ]]; then
    Xvfb -displayfd 3 -screen 0 1280x800x24 3>"$work/display" >"$work/xvfb.log" 2>&1 &
    xvfb=$!
    for _ in $(seq 50); do [[ -s $work/display ]] && break; sleep 0.1; done
    export DISPLAY=:$(cat "$work/display")
fi
# By hand, gio refuses to trash on /tmp.
mkdir -p "$XDG_DATA_HOME/Trash/files" "$XDG_DATA_HOME/Trash/info"
touch "$XDG_DATA_HOME/Trash/files/demo.txt"
printf '[Trash Info]\nPath=%s\nDeletionDate=2026-01-01T00:00:00\n' "$work/demo.txt" \
    >"$XDG_DATA_HOME/Trash/info/demo.txt.trashinfo"

mapfile -t bus < <(dbus-daemon --session --fork --print-address=1 --print-pid=1)
export DBUS_SESSION_BUS_ADDRESS=${bus[0]}
# Empty system bus, keeps the test shell away from logind and GDM.
mapfile -t sysbus < <(dbus-daemon --session --fork --print-address=1 --print-pid=1)
export DBUS_SYSTEM_BUS_ADDRESS=${sysbus[0]}

# Own PipeWire without devices for the devkit picture, the real one stalls on a hung USB camera.
export PIPEWIRE_RUNTIME_DIR=$work/pipewire
mkdir -p "$PIPEWIRE_RUNTIME_DIR"
pipewire >"$work/pipewire.log" 2>&1 &
pw=$!
for _ in $(seq 25); do [[ -S $PIPEWIRE_RUNTIME_DIR/pipewire-0 ]] && break; sleep 0.2; done
wireplumber --profile policy >>"$work/pipewire.log" 2>&1 &
wp=$!

if [[ $show ]]; then
    # Before the start: switched at runtime GNOME enabled ArcMenu twice.
    dconf write /org/gnome/shell/enabled-extensions "['arcmenu@arcmenu.com']"
    dconf write /org/gnome/shell/disabled-extensions "['ubuntu-dock@ubuntu.com']"
fi

# Killed within 60 s the test shell leaves GNOME's crash marker in the shared runtime dir,
# a crash of the real shell would then disable its extensions.
marker=${XDG_RUNTIME_DIR:-/run/user/$UID}/gnome-shell-disable-extensions
had_marker=
[[ -e $marker ]] && had_marker=1

wl=silverdocktest-$$
if [[ $x11 ]]; then
    shell_args=(--x11 --replace)
    client=(GDK_BACKEND=x11)
else
    shell_args=("${mode[@]}" --no-x11 --wayland-display "$wl")
    client=(WAYLAND_DISPLAY="$wl")
fi
# Line buffered, or the last messages are lost when the shell is killed.
setsid stdbuf -oL gnome-shell "${shell_args[@]}" >"$work/shell.log" 2>&1 &
shell=$!

cleanup() {
    # setsid made the shell a session leader, this only hits it and its helpers
    [[ $(ps -o sid= -p "$shell" | tr -d ' ') == "$shell" ]] && pkill -s "$shell" || true
    kill "${bus[1]}" "${sysbus[1]}" ${tray:-} ${viewer:-} ${wp:-} ${pw:-} ${xvfb:-} 2>/dev/null || true
    rm -f "${XDG_RUNTIME_DIR:-/run/user/$UID}"/{dconf/"$db","$wl","$wl.lock"}
    [[ $had_marker ]] || rm -f "$marker"
    echo "log: $work/shell.log"
}
trap cleanup EXIT

# The gnome-extensions tool gives nothing in the GNOME 46 container.
shell_call() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method "org.gnome.Shell.Extensions.$1" "${@:2}"
}
switch() { shell_call "$1Extension" "$2" >/dev/null 2>&1 || true; }
state() {
    shell_call GetExtensionInfo "$uuid" 2>/dev/null | sed -n "s/.*'state': <\([0-9]*\)\.0>.*/\1/p" |
        sed 's/^1$/ACTIVE/; s/^2$/INACTIVE/; s/^3$/ERROR/; s/^4$/OUT OF DATE/'
}
expect() {
    for _ in $(seq 50); do [[ $(state) == "$1" ]] && return; sleep 0.2; done
    echo "FAIL: expected state $1, got '$(state)'"
    exit 1
}
tray_items() {
    busctl --user get-property org.kde.StatusNotifierWatcher /StatusNotifierWatcher \
        org.kde.StatusNotifierWatcher RegisteredStatusNotifierItems 2>/dev/null | cut -d' ' -f2
}
set_key() { gsettings --schemadir "$root/schemas" set "$schema" "$@"; }

for _ in $(seq 150); do [[ -n $(state) ]] && break; sleep 0.2; done
if [[ -z $(state) ]]; then
    echo "FAIL: extension not found in the test shell"
    shell_call GetExtensionInfo "$uuid" || true
    exit 1
fi
# GNOME starts with the overview open, a login on the desktop.
gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method \
    org.freedesktop.DBus.Properties.Set org.gnome.Shell OverviewActive '<false>' >/dev/null || true

if [[ $show ]]; then
    # The devkit window has its own session and would stay frozen.
    viewer=$(pgrep -P "$shell" -x mutter-devkit || true)
    # D-Bus started helpers (prefs, Nautilus) open in the test window.
    dbus-update-activation-environment WAYLAND_DISPLAY="$wl"
fi

switch Enable ubuntu-appindicators@ubuntu.com
switch Enable "$uuid"; expect ACTIVE
env "${client[@]}" python3 "$root/test/demo-apps.py" ${show:+--no-window} >"$work/demo.log" 2>&1 &
tray=$!
for _ in $(seq 50); do [[ $(tray_items) == 3 ]] && break; sleep 0.2; done
if [[ $(tray_items) != 3 ]]; then
    echo "FAIL: demo tray icons not registered, see $work/demo.log"
    exit 1
fi
# The prefs need the Extensions app's private libraries.
if ! env GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0 LD_LIBRARY_PATH=/usr/lib/gnome-shell \
    "${client[@]}" LC_ALL=C gjs -m "$root/test/prefs-test.js" >"$work/prefs.log" 2>&1; then
    echo "FAIL: preferences, see $work/prefs.log"
    exit 1
fi
switch Disable "$uuid"; expect INACTIVE
switch Enable "$uuid"; expect ACTIVE
set_key shell-colors true
set_key icon-size 48
set_key zoom 1.0
set_key margin 0
for style in ripple lift rise none magnify; do set_key animation "$style"; sleep 0.3; done
set_key bounce false
# A moment for both docks to be placed, or the next writes run before a frame.
set_key all-monitors true
sleep 1
for key in pop squash glide intro badge-pop springy minimize-to-icon lift-buttons warp; do set_key "$key" false; done
set_key separators false
set_key islands true
sleep 0.3
set_key shadow false
set_key notification-badges false
set_key poof false
set_key blur-radius 80
set_key highlight-active false
set_key design float
sleep 0.3
set_key design clear
sleep 0.3
set_key click-action minimize
set_key middle-click none
set_key scroll-workspaces false
set_key media false
for key in downloads system-monitor recent-files weather tray-overflow; do set_key "$key" true; done
set_key tray-pinned "['silver-dock-demo-1']"
# A few load samples get painted.
sleep 5
if [[ $(gsettings --schemadir "$root/schemas" get "$schema" update-seen) == "''" ]]; then
    echo "FAIL: the welcome note never came"
    exit 1
fi
set_key keep-top-bar true
set_key colors custom
set_key color "'rgb(236,1,1)'"
set_key color "'not a color'"
set_key colors wallpaper
sleep 1
set_key colors theme
set_key tint-icons true
set_key icon-color "'rgb(227,154,227)'"
# Only by hand, the color picker never writes it.
set_key icon-color "'rgb(300,0,0)'"
set_key dynamic-opacity true
set_key attention false
set_key tooltips false
set_key position top
sleep 0.3
set_key position left
sleep 0.3
set_key blur false
set_key badges false
set_key trash false
set_key downloads false
set_key system-monitor false
set_key drives false
set_key internal-drives true
set_key dnd false
set_key peek false
set_key scroll false
set_key previews false
set_key position right
set_key style-top-bar false
# Too long for the side: the icons have to shrink.
set_key icon-size 96
set_key autohide true
sleep 1
set_key edge-pressure false
sleep 1
set_clock() { gsettings --schemadir "$root/schemas" set "$schema.clock" "$@"; }
set_clock enabled true
sleep 1
set_clock screen all
set_clock seconds true
set_clock date true
set_clock week true
designs=$(sed -n "s/^    \([a-z]*\): x => .*/\1/p" "$root/clockfaces.js")
if (( $(wc -w <<<"$designs") != 25 )); then
    echo "FAIL: expected 25 clock designs, got $(wc -w <<<"$designs")"
    exit 1
fi
for design in $designs; do set_clock design "$design"; sleep 0.15; done
set_clock design flat
set_clock sweep true
set_clock accent "'rgb(300,0,0)'"
set_clock zone "'Not/AZone'"
set_clock place 8
set_clock dx 99999
sleep 1
set_clock design "'gone'"
sleep 0.3
set_clock design dock
for _ in 1 2 3; do set_clock enabled false; set_clock enabled true; done
sleep 0.5
switch Disable "$uuid"; expect INACTIVE
switch Enable "$uuid"; expect ACTIVE
sleep 0.5
gsettings --schemadir "$root/schemas" reset-recursively "$schema.clock"
gsettings --schemadir "$root/schemas" reset-recursively "$schema"
sleep 1
expect ACTIVE

# GNOME's own noise: outside 50 about moved top bar containers (at its startup too), on X11
# about window actors of a maximized window shrinking for any strut.
noise='^$'
if (( $(gnome-shell --version | sed 's/[^0-9]*\([0-9]*\).*/\1/') != 50 )); then
    noise="Can't update stage views actor unnamed \[StBin\]"
fi
if [[ $x11 ]]; then
    noise+="|Can't update stage views actor unnamed \[Meta(Window|Surface)ActorX11\]"
fi
if grep -nE 'Silver Dock: clock' "$work/shell.log" ||
    grep -n -B2 -A8 "$uuid" "$work/shell.log" | grep -iE 'error|warning|critical' | grep -vE "$noise" ||
    grep -nE 'Clutter-|St-CRITICAL|GObject-CRITICAL|GLSL' "$work/shell.log" | grep -vE "$noise"; then
    echo "FAIL: errors from the extension"
    exit 1
fi
echo "smoke ok ($(gnome-shell --version))"

if [[ $show ]]; then
    gnome-extensions prefs "$uuid" || true
    echo "Test shell is open. Close its window or press Ctrl+C to end."
    wait "$shell" || true
fi
exit
}
