// Run by smoke.sh. Checks every row is bound to its key both ways.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

GLib.setenv('GSETTINGS_BACKEND', 'memory', true);
Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();

const root = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${root}/metadata.json`)[1]));
const {default: Prefs} = await import(`file://${root}/prefs.js`);

Adw.init();
const prefs = new Prefs({...metadata, dir: Gio.File.new_for_path(root), path: root});
const settings = prefs.getSettings();
const window = new Adw.PreferencesWindow();
await prefs.fillPreferencesWindow(window);

const find = (test, widget = window, out = []) => {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        if (test(child))
            out.push(child);
        find(test, child, out);
    }
    return out;
};
const rows = {};
for (const row of find(child => child instanceof Adw.PreferencesRow))
    rows[row.title] ??= row; // an expander holds a header row of the same title
const check = (ok, msg) => {
    if (!ok)
        throw new Error(msg);
};

rows['Icon size'].value = 40;
check(settings.get_int('icon-size') === 40, 'icon size row not written to the int key');
settings.set_int('margin', 20);
check(rows['Distance from screen edge'].value === 20, 'margin key not shown in its row');
rows['Strength'].value = 55;
check(settings.get_int('blur-radius') === 55, 'blur strength row not written');
rows['Magnification'].value = 2;
check(settings.get_double('zoom') === 2, 'zoom row not written');
rows['Hover animation'].selected = 2;
check(settings.get_string('animation') === 'lift', 'animation combo not written');
settings.set_string('animation', 'ripple');
check(rows['Hover animation'].selected === 1, 'animation key not shown in the combo');
rows['Click on an app'].selected = 2;
check(settings.get_string('click-action') === 'minimize', 'click combo not written');
settings.set_string('middle-click', 'close');
check(rows['Middle click'].selected === 2, 'middle click key not shown in its combo');
rows['Colors from'].selected = 3;
check(settings.get_string('colors') === 'wallpaper', 'wallpaper colors not written');
check(!rows['Color'].visible && rows['Background opacity (%)'].visible, 'wrong color rows for wallpaper colors');
rows['Colors from'].selected = 2;
check(settings.get_string('colors') === 'custom', 'colors combo not written');
check(rows['Color'].visible && rows['Background opacity (%)'].visible, 'color rows hidden with an own color');
settings.set_string('color', '#ec0101');
check(rows['Color'].activatable_widget.rgba.to_string() === 'rgb(236,1,1)', 'color key not shown on its button');
const green = new Gdk.RGBA();
green.parse('#00ff00');
rows['Color'].activatable_widget.rgba = green;
check(settings.get_string('color') === 'rgb(0,255,0)', 'color button not written');
settings.set_string('icon-color', '#ec0101');
check(rows['Icon color'].activatable_widget.rgba.to_string() === 'rgb(236,1,1)', 'icon color key not shown on its button');
rows['Icon color'].activatable_widget.rgba = green;
check(settings.get_string('icon-color') === 'rgb(0,255,0)', 'icon color button not written');
settings.set_string('colors', 'theme');
check(rows['Colors from'].selected === 1, 'colors key not shown in the combo');
check(!rows['Color'].visible && !rows['Background opacity (%)'].visible, 'color rows shown with theme colors');
settings.set_boolean('shell-colors', true);
check(rows['Background opacity (%)'].visible && rows['Opaque while a window touches the bar'].visible &&
    rows['Blur the wallpaper behind the bar'].visible, 'surface rows hidden with the shell colors');
settings.set_boolean('shell-colors', false);
settings.set_string('colors', 'dock');
check(!rows['Color'].visible && rows['Background opacity (%)'].visible, 'wrong color rows for the dock colors');
settings.set_string('animation', 'lift');
check(!rows['Magnification'].visible, 'magnification shown for lift');
settings.set_string('animation', 'rise');
check(rows['Magnification'].visible, 'magnification hidden for lift and grow');
settings.set_string('animation', 'magnify');
check(rows['Magnification'].visible, 'magnification hidden for magnify');
settings.set_string('position', 'bottom');
settings.set_boolean('keep-top-bar', false);
check(rows['Keep the top bar'].visible && !rows['Top bar in the dock\'s look'].visible, 'top bar rows wrong at the bottom');
settings.set_boolean('keep-top-bar', true);
check(rows['Top bar in the dock\'s look'].visible, 'top bar look hidden with a kept top bar');
settings.set_string('position', 'left');
check(!rows['Keep the top bar'].visible && rows['Top bar in the dock\'s look'].visible, 'top bar rows wrong on the left');
const inDock = ['Buttons lift on hover instead of lighting up', 'Light up the button of an open menu',
    'Warp start for the ArcMenu button', 'Pill behind the tray icons'];
settings.set_string('position', 'top');
check(!rows['Keep the top bar'].visible && inDock.every(title => rows[title].visible), 'top bar rows wrong at the top');
settings.set_string('position', 'bottom');
check(rows['Keep the top bar'].visible && !inDock.some(title => rows[title].visible), 'top bar rows wrong with a kept top bar');
settings.set_boolean('keep-top-bar', false);
check(inDock.every(title => rows[title].visible), 'top bar effects hidden with the top bar in the dock');
settings.set_string('position', 'left');
check(!inDock.some(title => rows[title].visible), 'top bar effects shown on the left');
settings.set_string('colors', 'custom');
check(!rows['Light or dark'].visible, 'light or dark shown with an own color');
settings.set_string('colors', 'dock');
rows['Light or dark'].selected = 3;
check(settings.get_string('scheme') === 'system' && rows['Light or dark'].visible, 'light or dark combo not written');
rows['Hide when a window overlaps the bar'].enable_expansion = true;
check(settings.get_boolean('autohide'), 'autohide switch not written');
rows['Bounce while an app starts'].active = false;
check(!settings.get_boolean('bounce'), 'bounce switch not written');
check(rows['Buy me a coffee']?.activatable &&
    rows['Buy me a coffee'].get_ancestor(Adw.PreferencesPage)?.title === 'About', 'ko-fi row missing or not on the about page');
for (const title of ['Downloads', 'Trash', 'System load', 'Weather next to the clock', 'Collect tray icons behind an arrow'])
    check(rows[title].get_ancestor(Adw.PreferencesPage)?.title === 'Contents', `${title} not on the contents page`);
check(Object.keys(rows).some(t => t.startsWith(`Silver Dock ${metadata['version-name']}, GNOME Shell `)), 'version line missing');
check(!rows['Installs three days after the release'].visible, 'auto update notice shown without auto updates');
rows['New versions'].selected = 2;
check(rows['Installs three days after the release'].visible, 'auto update notice hidden');
check(settings.get_string('updates') === 'auto', 'updates combo not written');
rows['Check for updates'].emit('activated');
check(settings.get_boolean('update-request'), 'update window not requested');
settings.set_boolean('update-looks', true);
check(window.visible_page?.title === 'Appearance' && !settings.get_boolean('update-looks'), 'appearance page not opened for the welcome note');
rows['Design'].selected = 1;
check(settings.get_string('design') === 'float', 'design combo not written');
check(!rows['Separate islands for menu, apps and clock'].visible, 'islands row shown with the floating design');
rows['Design'].selected = 0;
check(!rows['Separate islands for menu, apps and clock'].visible, 'islands row shown on the left');
settings.set_string('position', 'bottom');
const surface = ['Corner radius', 'Background opacity (%)', 'Light or dark', 'Opaque while a window touches the bar'];
const blur = rows['Blur the wallpaper behind the bar'];
check(blur.visible && surface.every(title => rows[title].visible), 'surface rows hidden with the silver design');
rows['Design'].selected = 2;
check(!blur.visible && !surface.some(title => rows[title].visible), 'surface rows shown with the transparent design');
check(rows['Shadow'].visible, 'shadow row hidden with the transparent design');
rows['Design'].selected = 1;
settings.set_string('position', 'left');
settings.set_boolean('style-top-bar', false);
check(!blur.visible && !rows['Shadow'].visible && !surface.some(title => rows[title].visible), 'surface rows shown for floating icons on the side');
rows['Design'].selected = 2;
settings.set_string('position', 'left');
settings.set_boolean('style-top-bar', true);
check(!blur.visible && surface.every(title => rows[title].visible), 'surface rows hidden though the top bar has one');
settings.set_string('position', 'bottom');
rows['Design'].selected = 0;
check(rows['Separate islands for menu, apps and clock'].visible, 'islands row hidden with the silver design');
settings.set_boolean('keep-top-bar', true);
check(!rows['Separate islands for menu, apps and clock'].visible, 'islands row shown with a kept top bar');
settings.set_boolean('keep-top-bar', false);
rows['Design'].selected = 1;
rows['Screen edge'].selected = 3;
check(settings.get_string('position') === 'right', 'position combo not written');
for (const [title, key] of [['Separators', 'separators'], ['Shadow', 'shadow'],
    ['Only come back when the pointer pushes against the edge', 'edge-pressure'],
    ['Count notifications of apps without their own badge', 'notification-badges'],
    ['A little cloud when an app is dragged off', 'poof'], ['Highlight the active app', 'highlight-active'],
    ['Blur the wallpaper behind the bar', 'blur'], ['Scroll on a free spot to switch workspaces', 'scroll-workspaces'],
    ['Media controls in the right click menu', 'media'], ['Opaque while a window touches the bar', 'dynamic-opacity'],
    ['Wiggle when an app asks for attention', 'attention'], ['Show app names on hover', 'tooltips'],
    ['Badges and progress on app icons', 'badges'], ['Trash', 'trash'], ['Removable drives (USB sticks, SD cards)', 'drives'],
    ['Drag to rearrange, pin and unpin apps', 'dnd'], ['Show window previews on hover', 'previews'],
    ['Top bar in the dock\'s look', 'style-top-bar'], ['Tint app icons', 'tint-icons'], ['Keep the top bar', 'keep-top-bar'],
    ['Apps pop in and out', 'pop'], ['Squash on click', 'squash'], ['Window dots glide', 'glide'],
    ['Rise in a wave after login and unlock', 'intro'], ['Badges pop up', 'badge-pop'],
    ['Bar springs back in after hiding', 'springy'], ['Windows minimize into their icon', 'minimize-to-icon'],
    ['Warp start for the ArcMenu button', 'warp'], ['Pill behind the tray icons', 'tray-pill'],
    ['Buttons lift on hover instead of lighting up', 'lift-buttons'], ['Light up the button of an open menu', 'open-highlight'], ['Internal drives too', 'internal-drives'],
    ['Show only that window while on its preview', 'peek'], ['A dock on every monitor', 'all-monitors'], ['Scroll over an icon to switch its windows', 'scroll']]) {
    const prop = rows[title] instanceof Adw.ExpanderRow ? 'enable_expansion' : 'active';
    rows[title][prop] = !settings.get_boolean(key);
    check(rows[title][prop] === settings.get_boolean(key), `${key} switch not written`);
}

const clock = prefs.getSettings(`${metadata['settings-schema']}.clock`);
check(!clock.get_boolean('enabled') && !rows['Clock settings'].visible, 'desktop clock not off by default');
rows['Clock on the desktop'].active = true;
check(clock.get_boolean('enabled') && rows['Clock settings'].visible, 'clock switch not written');
rows['Clock settings'].emit('activated');
const clockRow = title => find(child => child instanceof Adw.PreferencesRow && child.title === title).at(-1);
check(clockRow('Size') && !clockRow('Accent color').visible, 'clock page wrong for the dock design');
clock.set_string('design', 'plain');
check(clockRow('Accent color').visible && clockRow('Font').visible, 'clock rows hidden for the plain design');
find(child => child instanceof Gtk.Scale, clockRow('Size')).at(-1).set_value(200);
check(clock.get_int('size') === 200, 'clock size not written');
clockRow('Design').emit('activated');
for (const id of ['Flat', 'Words', 'Silver Dock']) {
    find(child => child instanceof Gtk.ToggleButton && child.tooltip_text === id).at(-1).emit('clicked');
    check(clock.get_int('size') === 200, `clock size lost with ${id}`);
}
clockRow('Reset the clock')?.emit('activated');

// The tray list follows tray-known, written by the shell, and writes tray-pinned.
settings.set_strv('tray-known', ['steam\tSteam & Co', 'discord\tDiscord']);
const trayRows = find(child => child instanceof Adw.SwitchRow && ['Steam & Co', 'Discord'].includes(child.title));
check(trayRows.length === 2, `tray rows not built from tray-known (${trayRows.length})`);
check(trayRows.every(row => !row.use_markup), 'tray titles read as markup');
trayRows.find(row => row.title === 'Discord').active = true;
check(settings.get_strv('tray-pinned').join() === 'discord', 'tray pin not written');
trayRows.find(row => row.title === 'Discord').active = false;
check(settings.get_strv('tray-pinned').length === 0, 'tray unpin not written');
settings.set_strv('tray-known', ['livepatch\tUpdates', 'unattended-upgrade\tUpdates']);
const titles = find(child => child instanceof Adw.SwitchRow && child.title.startsWith('Updates')).map(row => row.title);
check(titles.join() === 'Updates (livepatch),Updates (unattended-upgrade)', `same tray titles not told apart (${titles})`);

// An empty place clears the weather location without asking the network.
settings.set_value('weather-location', new GLib.Variant('(sdd)', ['Berlin, Germany', 52.52, 13.41]));
rows['Place, the weather comes from Open-Meteo'].text = '';
rows['Place, the weather comes from Open-Meteo'].emit('apply');
check(settings.get_value('weather-location').deepUnpack()[0] === '', 'empty place not written');

// The lookup needs Open-Meteo, offline or on a timeout it is skipped, only a wrong answer fails.
const placeRow = rows['Place, the weather comes from Open-Meteo'];
placeRow.text = 'Berlin';
placeRow.emit('apply');
const loop = new GLib.MainLoop(null, false);
let waited = 0;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
    const done = settings.get_value('weather-location').deepUnpack()[0] || placeRow.has_css_class('error');
    if (done || ++waited > 50) {
        loop.quit();
        return GLib.SOURCE_REMOVE;
    }
    return GLib.SOURCE_CONTINUE;
});
loop.run();
const [found, lat] = settings.get_value('weather-location').deepUnpack();
if (found)
    check(found.startsWith('Berlin') && Math.abs(lat - 52.5) < 0.5, `wrong place for Berlin: ${found} ${lat}`);
else
    print('place lookup skipped, no answer from Open-Meteo');

const style = Adw.StyleManager.get_default();
settings.set_string('colors', 'dock');
settings.set_string('scheme', 'design');
check(window.has_css_class('silver-dock-prefs') && style.dark, 'preferences not in the dock look');
settings.set_string('scheme', 'light');
check(!style.dark, 'preferences stay dark with a light dock');
const stack = find(child => child instanceof Adw.ViewStack)[0];
check(stack.visible_child.opacity === 1, 'page left faded out');
window.emit('close-request');
check(style.color_scheme === Adw.ColorScheme.DEFAULT, 'dark style kept after closing');

print('prefs ok');
