import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

export function rowsFor(settings) {
    const spin = (g, key, title, lower, upper, step, digits = 0) => {
        const row = Adw.SpinRow.new_with_range(lower, upper, step);
        row.set_title(title);
        row.set_digits(digits);
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        put(g, row);
        return row;
    };
    const slider = (g, key, title, lower, upper, step) => {
        const scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, lower, upper, step);
        scale.set({width_request: 260, valign: Gtk.Align.CENTER, draw_value: true, digits: 0,
            value_pos: Gtk.PositionType.LEFT});
        scale.update_property([Gtk.AccessibleProperty.LABEL], [title]);
        settings.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        const row = new Adw.ActionRow({title});
        row.add_suffix(scale);
        put(g, row);
        return row;
    };
    const put = (g, row) => {
        if (!(row instanceof Adw.ComboRow))
            row.add_suffix(new Gtk.Image({pixel_size: 16, margin_start: 3}));
        return g instanceof Adw.ExpanderRow ? g.add_row(row) : g.add(row);
    };
    const toggle = (g, key, title) => {
        const row = new Adw.SwitchRow({title});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        put(g, row);
        return row;
    };
    const fold = (g, key, title) => {
        const row = new Adw.ExpanderRow({title, show_enable_switch: true});
        settings.bind(key, row, 'enable-expansion', Gio.SettingsBindFlags.DEFAULT);
        row.expanded = false;
        g.add(row);
        return row;
    };
    const choice = (g, key, title, options) => {
        const row = new Adw.ComboRow({title, model: Gtk.StringList.new(options.map(([, label]) => label))});
        let showing = false;
        const show = () => {
            showing = true;
            row.selected = Math.max(0, options.findIndex(([id]) => id === settings.get_string(key)));
            showing = false;
        };
        show();
        settings.connect(`changed::${key}`, show);
        row.connect('notify::selected', () => {
            if (!showing)
                settings.set_string(key, options[row.selected][0]);
        });
        put(g, row);
        return row;
    };
    const showIf = (row, test, ...keys) => {
        const fade = new Adw.TimedAnimation({widget: row, value_from: 0, value_to: 1, duration: 200,
            target: Adw.PropertyAnimationTarget.new(row, 'opacity')});
        const update = () => {
            const shown = row.visible;
            row.visible = test();
            if (row.visible && !shown)
                fade.play();
        };
        update();
        keys.forEach(key => settings.connect(`changed::${key}`, update));
    };
    const color = (g, key, title) => {
        const button = new Gtk.ColorDialogButton({dialog: new Gtk.ColorDialog({with_alpha: false}), valign: Gtk.Align.CENTER});
        const row = new Adw.ActionRow({title, activatable_widget: button});
        row.add_suffix(button);
        put(g, row);
        const show = () => {
            const rgba = new Gdk.RGBA();
            if (rgba.parse(settings.get_string(key)) && !rgba.equal(button.rgba))
                button.rgba = rgba;
        };
        show();
        settings.connect(`changed::${key}`, show);
        button.connect('notify::rgba', () => settings.set_string(key, button.rgba.to_string()));
        return row;
    };
    return {spin, slider, put, toggle, fold, choice, showIf, color};
}
