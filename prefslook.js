import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {COLORS, dockColors, gtkColors, luma, wallpaperColor} from './colors.js';

const INK = '28, 29, 33';
const BRIGHT = '242, 243, 245';

const WHEEL_STEP = 40;
const WHEEL_LEAD = 120;

function findChild(widget, type) {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = child instanceof type ? child : findChild(child, type);
        if (found)
            return found;
    }
    return null;
}

export function softScroll(page) {
    const view = findChild(page, Gtk.ScrolledWindow);
    if (!view)
        return;
    const adj = view.vadjustment;
    const spring = new Adw.SpringAnimation({widget: view, spring_params: Adw.SpringParams.new(1, 1, 120),
        target: Adw.PropertyAnimationTarget.new(adj, 'value')});
    const wheel = new Gtk.EventControllerScroll({flags: Gtk.EventControllerScrollFlags.VERTICAL});
    wheel.connect('scroll', (_wheel, _dx, dy) => {
        if (wheel.get_unit() !== Gdk.ScrollUnit.WHEEL) {
            spring.pause();
            return false;
        }
        const moving = spring.state === Adw.AnimationState.PLAYING;
        const ahead = (moving ? spring.value_to - adj.value : 0) + dy * WHEEL_STEP;
        const target = adj.value + Math.max(-WHEEL_LEAD, Math.min(WHEEL_LEAD, ahead));
        spring.initial_velocity = moving ? spring.velocity : 0;
        spring.value_from = adj.value;
        spring.value_to = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, target));
        spring.reset();
        spring.play();
        return true;
    });
    view.add_controller(wheel);
}

export function dressWindow(window, settings, path) {
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const style = Adw.StyleManager.get_default();
    const display = window.get_display();
    const rules = new Gtk.CssProvider();
    const values = new Gtk.CssProvider();
    rules.load_from_path(`${path}/prefs.css`);
    for (const provider of [rules, values])
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    let closed = false;
    const paint = () => {
        if (closed)
            return;
        const dark = iface.get_string('color-scheme') === 'prefer-dark';
        const scheme = settings.get_string('scheme');
        const night = scheme === 'system' ? dark : scheme !== 'light';
        const themed = settings.get_string('colors') === 'theme';
        let colors;
        if (themed) {
            const bg = gtkColors(iface, paint).bg ?? COLORS.bg;
            const light = luma(bg) > 120;
            colors = {bg, fg: light ? INK : BRIGHT, border: 'none', light};
        } else {
            colors = dockColors(settings, night, () => wallpaperColor(background, dark, paint));
        }
        const radius = settings.get_int('radius');
        const text = colors.light ? INK : BRIGHT;
        style.color_scheme = colors.light ? Adw.ColorScheme.FORCE_LIGHT : Adw.ColorScheme.FORCE_DARK;
        values.load_from_string(`
@define-color dock_bg rgb(${colors.bg});
@define-color dock_fg rgb(${colors.fg});
@define-color dock_text rgb(${text});
window.silver-dock-prefs {
    background-color: rgb(${colors.bg});
}
window.silver-dock-prefs.csd:not(.maximized):not(.fullscreen) {
    border-radius: ${radius}px;
    outline: ${colors.border};
}`);
    };
    window.add_css_class('silver-dock-prefs');
    const stack = findChild(window, Adw.ViewStack);
    stack?.connect('notify::visible-child', () => {
        const page = stack.visible_child;
        if (!page)
            return;
        page.opacity = 0;
        new Adw.TimedAnimation({widget: page, value_from: 0, value_to: 1, duration: 180,
            target: Adw.PropertyAnimationTarget.new(page, 'opacity')}).play();
    });
    const watched = [[settings, ['colors', 'color', 'scheme', 'radius']],
        [iface, ['color-scheme', 'gtk-theme']],
        [background, ['picture-uri', 'picture-uri-dark', 'picture-options', 'primary-color']]];
    const handlers = watched.flatMap(([source, keys]) => keys.map(key => [source, source.connect(`changed::${key}`, paint)]));
    paint();
    window.connect('close-request', () => {
        closed = true;
        handlers.forEach(([source, id]) => source.disconnect(id));
        for (const provider of [rules, values])
            Gtk.StyleContext.remove_provider_for_display(display, provider);
        style.color_scheme = Adw.ColorScheme.DEFAULT;
        return false;
    });
}
