import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {BRIGHT, INK, luma} from './colors.js';
import {Face, FONTED, isAnalog} from './clockfaces.js';
import {DOCK_DATE, DOCK_TIME, Painter, clockProps} from './clockpainter.js';
import {softScroll} from './prefslook.js';
import {rowsFor} from './rows.js';

const TILE = [96, 76];
const PREVIEW = [300, 250];
const PREVIEW_SCALE = 0.5;
const WITH_PANEL = ['plain', 'overlay', 'matrix', 'serif', 'stripes', 'words', 'stack', 'bars'];
const WITH_FACE = ['flat', 'paper', 'square', 'roman', 'seventies', 'deco', 'aurora', 'wedge',
    'pill', 'tiles', 'terminal', 'segment', 'ruler'];

const accentsOf = _ => [
    ['ff6a3d', _('Orange')],
    ['f2a93b', _('Amber')],
    ['8fbf6a', _('Moss green')],
    ['e5484d', _('Red')],
    ['e58fa0', _('Rose')],
    ['3fa79a', _('Teal')],
    ['c9cdd0', _('Silver')],
];

const groupsOf = _ => [
    [_('Analog'), [['flat', _('Flat')], ['paper', _('Paper')], ['square', _('Square')], ['outline', _('Outline')],
        ['roman', _('Roman')], ['seventies', _('Seventies')],
        ['deco', _('Art deco')], ['aurora', _('Northern lights')], ['wedge', _('Wedge')], ['rings', _('Rings')], ['orbit', _('Orbit')]]],
    [_('Digital'), [['plain', _('Plain')], ['pill', _('Pill')],
        ['tiles', _('Mini dock')], ['overlay', _('Overlay')], ['segment', _('Segments')], ['matrix', _('Dot matrix')],
        ['ruler', _('Timeline')], ['serif', _('Serif')], ['stripes', _('Stripes')],
        ['terminal', _('Terminal')], ['stack', _('Stack')],
        ['bars', _('Bars')], ['dots', _('Dots')], ['words', _('Words')]]],
];

function picture(props, [width, height], space = 0) {
    const painter = new Painter(props());
    const area = new Gtk.DrawingArea({content_width: width, content_height: height});
    area.set_draw_func((_area, cr, w, h) => {
        try {
            const wanted = props();
            painter.set(wanted);
            const [w0, h0] = painter.update();
            const fit = Math.min(1, (w - space) / w0, (h - space) / h0);
            painter.set({...wanted, size: wanted.size * fit});
            const [w1, h1] = painter.update();
            cr.translate((w - w1) / 2 - painter.edge, (h - h1) / 2 - painter.edge);
            painter.paint(cr, area.scale_factor);
        } catch (e) {
            console.warn(`Silver Dock: clock not drawn, ${e.message}`);
        } finally {
            cr.$dispose();
        }
    });
    area.connect('unrealize', () => painter.clear());
    return area;
}

const fontSize = px => Pango.AttrList.from_string(`0 -1 absolute-size ${Math.round(px * Pango.SCALE)}`);

function dockCard(props) {
    const time = new Gtk.Label({css_classes: ['numeric']});
    const date = new Gtk.Label({css_classes: ['dim-label']});
    const card = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER, css_classes: ['silver-dock-clock-card']});
    card.append(time);
    card.append(date);
    const show = () => {
        const wanted = props();
        const texts = new Face({...wanted, design: 'dock'}).texts();
        time.attributes = fontSize(wanted.size * DOCK_TIME);
        date.attributes = fontSize(Math.max(8, wanted.size * DOCK_TIME * DOCK_DATE));
        time.label = texts.time;
        date.label = texts.date;
        date.visible = texts.date !== '';
    };
    show();
    return [card, show];
}

export function addClockGroup(window, home, group, settings, dock, _) {
    const system = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const designs = groupsOf(_);
    const names = new Map([['dock', _('Silver Dock')], ...designs.flatMap(([, list]) => list)]);
    const {slider, toggle, choice, showIf} = rowsFor(settings);
    const is = (...ids) => ids.includes(settings.get_string('design'));
    const props = () => clockProps(settings, system);

    const subpage = (title, content) => {
        const view = new Adw.ToolbarView({content});
        view.add_top_bar(new Adw.HeaderBar());
        const page = new Adw.NavigationPage({title, child: view});
        softScroll(content);
        return page;
    };
    const section = (page, title = null) => {
        const g = new Adw.PreferencesGroup({title});
        page.add(g);
        return g;
    };
    const arrow = (title, subtitle, activated) => {
        const row = new Adw.ActionRow({title, subtitle, activatable: true});
        row.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
        row.connect('activated', activated);
        return row;
    };

    const gallery = () => {
        const page = new Adw.PreferencesPage();
        const tiles = new Map();
        const tile = (id, child) => {
            const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 4});
            child.vexpand = true;
            box.append(child);
            box.append(new Gtk.Label({label: names.get(id), css_classes: ['caption'], ellipsize: 3}));
            const button = new Gtk.ToggleButton({child: box, active: is(id), tooltip_text: names.get(id),
                css_classes: ['flat', 'silver-dock-clock-tile'], height_request: TILE[1] + 40});
            button.update_property([Gtk.AccessibleProperty.LABEL], [names.get(id)]);
            button.connect('clicked', () => {
                settings.set_string('design', id);
                tiles.forEach((other, key) => (other.active = key === id));
            });
            tiles.set(id, button);
            return button;
        };
        const flow = () => new Gtk.FlowBox({selection_mode: Gtk.SelectionMode.NONE, homogeneous: true,
            min_children_per_line: 2, max_children_per_line: 5, column_spacing: 6, row_spacing: 6});
        const add = (box, button) => {
            box.append(button);
            button.get_parent().focusable = false;
        };
        const [card] = dockCard(() => ({...props(), size: 110, seconds: false}));
        const first = flow();
        add(first, tile('dock', card));
        section(page, _('In the look of the dock')).add(first);
        for (const [title, list] of designs) {
            const box = flow();
            for (const [id] of list) {
                add(box, tile(id, picture(() => ({...props(), design: id, size: 100, opacity: 100, date: false,
                    shadow: false, panel: false, seconds: isAnalog(id), sweep: false, still: true}), TILE)));
            }
            section(page, title).add(box);
        }
        return subpage(_('Design'), page);
    };

    const details = () => {
        const page = new Adw.PreferencesPage();
        const small = () => ({...props(), size: settings.get_int('size') * PREVIEW_SCALE});
        const [card, showCard] = dockCard(small);
        const drawn = picture(() => ({...small(), design: is('dock') ? 'flat' : settings.get_string('design')}), PREVIEW, 24);
        const stage = new Gtk.Stack({css_classes: ['silver-dock-clock-preview'], height_request: PREVIEW[1] + 30});
        stage.add_child(card);
        stage.add_child(drawn);
        const refresh = () => {
            stage.visible_child = is('dock') ? card : drawn;
            showCard();
            drawn.queue_draw();
        };
        section(page).add(stage);

        const look = section(page, _('Look'));
        const design = arrow(_('Design'), '', () => window.push_subpage(gallery()));
        look.add(design);
        slider(look, 'size', _('Size'), 160, 420, 10);
        showIf(slider(look, 'opacity', _('Opacity (%)'), 0, 100, 5), () => is(...WITH_FACE) ||
            (settings.get_boolean('panel') && is(...WITH_PANEL)), 'design', 'panel');

        const button = new Gtk.ColorDialogButton({dialog: new Gtk.ColorDialog({with_alpha: false}), valign: Gtk.Align.CENTER});
        const reset = new Gtk.Button({icon_name: 'edit-undo-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
            tooltip_text: _('Color of the design')});
        const accent = new Adw.ActionRow({title: _('Accent color'), activatable_widget: button});
        accent.add_suffix(reset);
        const dots = new Map();
        for (const [hex, name] of accentsOf(_)) {
            const dot = new Gtk.ToggleButton({tooltip_text: name, valign: Gtk.Align.CENTER,
                css_classes: ['silver-dock-clock-dot', `silver-dock-clock-dot-${hex}`]});
            const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
            dot.update_property([Gtk.AccessibleProperty.LABEL], [name]);
            dot.connect('clicked', () => {
                settings.set_string('accent', `rgb(${r},${g},${b})`);
                showAccent();
            });
            dots.set(`rgb(${r},${g},${b})`, dot);
            accent.add_suffix(dot);
        }
        accent.add_suffix(button);
        look.add(accent);
        let showing = false;
        const showAccent = () => {
            const rgba = new Gdk.RGBA();
            const own = settings.get_string('accent');
            reset.visible = own !== '';
            dots.forEach((dot, color) => (dot.active = color === own));
            showing = true;
            if (rgba.parse(own || 'rgb(141,146,150)'))
                button.rgba = rgba;
            showing = false;
        };
        showAccent();
        settings.connect('changed::accent', showAccent);
        button.connect('notify::rgba', () => {
            if (!showing)
                settings.set_string('accent', button.rgba.to_string());
        });
        reset.connect('clicked', () => settings.set_string('accent', ''));
        showIf(accent, () => !is('dock'), 'design');
        showIf(choice(look, 'ink', _('Text color'), [['auto', _('Fits the wallpaper')], ['light', _('Light')],
            ['dark', _('Dark')]]), () => !is('dock'), 'design');
        showIf(choice(look, 'font', _('Font'), [['', _('Font of the design')], ['Barlow, sans-serif', 'Barlow'], ['Inter, sans-serif', 'Inter'],
            ['Ubuntu, sans-serif', 'Ubuntu'], ['JetBrains Mono, monospace', 'JetBrains Mono']]), () => is(...Object.keys(FONTED)), 'design');
        toggle(look, 'shadow', _('Shadow'));
        showIf(toggle(look, 'panel', _('Surface behind it')), () => is(...WITH_PANEL), 'design');

        const time = section(page, _('Time'));
        choice(time, 'zone', _('Time zone'), [['', _('As the system')], ['Europe/Berlin', _('Berlin')],
            ['Europe/London', _('London')], ['America/New_York', _('New York')], ['America/Los_Angeles', _('Los Angeles')],
            ['Asia/Tokyo', _('Tokyo')], ['UTC', 'UTC']]);
        showIf(choice(time, 'hours', _('Time format'), [['system', _('As the system')], ['24', _('24 hours')],
            ['12', _('AM and PM')]]), () => !is('words') && (!isAnalog(settings.get_string('design')) ||
            is('rings', 'orbit')), 'design');
        showIf(toggle(time, 'seconds', _('Seconds')), () => !is('words'), 'design');
        const sweep = toggle(time, 'sweep', _('The second hand glides'));
        sweep.subtitle = _('Takes a little more computing');
        showIf(sweep, () => isAnalog(settings.get_string('design')) && settings.get_boolean('seconds'),
            'design', 'seconds');
        const german = GLib.get_language_names()[0].startsWith('de');
        showIf(toggle(time, 'east', _('“Viertel drei” instead of “Viertel nach zwei”')), () => german && is('words'), 'design');

        const date = section(page, _('Date'));
        const withDate = () => settings.get_boolean('date');
        toggle(date, 'date', _('Show the date'));
        showIf(choice(date, 'date-format', _('Date format'), [['long', _('Month as a word')], ['short', _('Only numbers')],
            ['iso', '2026-12-29']]), withDate, 'date');
        showIf(toggle(date, 'weekday', _('Weekday')), withDate, 'date');
        showIf(toggle(date, 'week', _('Week number')), withDate, 'date');

        const position = section(page, _('Position'));
        const labels = [_('Top left'), _('Top center'), _('Top right'), _('Center left'), _('Center'), _('Center right'),
            _('Bottom left'), _('Bottom center'), _('Bottom right')];
        const grid = new Gtk.Grid({row_spacing: 4, column_spacing: 4, margin_top: 10, margin_bottom: 10});
        const spots = labels.map((label, i) => {
            const spot = new Gtk.ToggleButton({tooltip_text: label, width_request: 48, height_request: 28,
                css_classes: ['silver-dock-clock-spot']});
            spot.update_property([Gtk.AccessibleProperty.LABEL], [label]);
            spot.connect('clicked', () => {
                settings.set_int('dx', 0);
                settings.set_int('dy', 0);
                settings.set_int('place', i);
                showSpot();
            });
            grid.attach(spot, i % 3, Math.floor(i / 3), 1, 1);
            return spot;
        });
        const showSpot = () => spots.forEach((spot, i) => (spot.active = i === settings.get_int('place')));
        showSpot();
        settings.connect('changed::place', showSpot);
        const where = new Adw.ActionRow({title: _('Place on the screen'), subtitle: _('The mouse can drag the clock too')});
        where.add_suffix(grid);
        position.add(where);
        choice(position, 'screen', _('Monitor'), [['primary', _('Primary monitor')], ['other', _('Second monitor')],
            ['all', _('All monitors')]]);
        toggle(position, 'locked', _('Lock the position'));
        toggle(position, 'click-through', _('Clicks go through to the desktop')).subtitle =
            _('A right click on the clock then no longer opens these settings');

        const all = section(page);
        const defaults = new Adw.ActionRow({title: _('Reset the clock'), activatable: true});
        defaults.add_prefix(new Gtk.Image({icon_name: 'edit-undo-symbolic'}));
        defaults.connect('activated', () => settings.settings_schema.list_keys()
            .filter(key => key !== 'enabled').forEach(key => settings.reset(key)));
        all.add(defaults);

        const show = () => {
            design.subtitle = names.get(settings.get_string('design')) ?? '';
            refresh();
        };
        show();
        settings.connect('changed', show);
        let timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            refresh();
            return GLib.SOURCE_CONTINUE;
        });
        window.connect('close-request', () => {
            if (timer)
                GLib.source_remove(timer);
            timer = 0;
            return false;
        });
        return subpage(_('Desktop clock'), page);
    };

    let page = null;
    const open = () => {
        page ??= details();
        window.set_visible_page(home);
        if (!page.get_parent())
            window.push_subpage(page);
    };
    toggle(group, 'enabled', _('Clock on the desktop'));
    const row = arrow(_('Clock settings'), _('Design, time, date and position'), open);
    group.add(row);
    showIf(row, () => settings.get_boolean('enabled'), 'enabled');
    const asked = () => {
        if (!settings.get_boolean('open-page'))
            return;
        settings.set_boolean('open-page', false);
        open();
    };
    settings.connect('changed::open-page', asked);
    asked();
}
