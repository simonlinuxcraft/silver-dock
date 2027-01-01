import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DOCK_DATE, DOCK_TIME, Painter, clockProps} from './clockpainter.js';
import {Face, isAnalog} from './clockfaces.js';
import {luma} from './colors.js';
import {setVertical} from './compat.js';

const GAP = 48;
const SWEEP_STEP = 50;
const BRIGHT_WALLPAPER = 150;

class DrawnFace {
    constructor(props) {
        this.actor = new St.DrawingArea();
        this._painter = new Painter(props);
        this.actor.connect('repaint', () => this._paint());
        this.actor.connect('destroy', () => this._painter.clear());
    }

    set(props) {
        this._painter.clear();
        this._painter.set(props);
        this._failed = false;
    }

    update() {
        const [width, height] = this._painter.update();
        this.edge = this._painter.edge;
        this.size = [width, height];
        if (!this._painter.changed)
            return;
        this.actor.set_size(Math.ceil(width + 2 * this.edge), Math.ceil(height + 2 * this.edge));
        this.actor.queue_repaint();
    }

    _paint() {
        const cr = this.actor.get_context();
        try {
            if (!this._failed)
                this._painter.paint(cr, this.actor.get_resource_scale());
        } catch (e) {
            this._failed = true;
            console.warn(`Silver Dock: clock not drawn, ${e.message}`);
        } finally {
            cr.$dispose();
        }
    }
}

class DockFace {
    constructor(props, look) {
        this.edge = 0;
        this._look = look;
        this._time = new St.Label({style_class: 'silver-dock-desk-time', x_align: Clutter.ActorAlign.CENTER});
        this._date = new St.Label({style_class: 'silver-dock-desk-date', x_align: Clutter.ActorAlign.CENTER, opacity: 190});
        this.actor = new St.BoxLayout({style_class: 'silver-dock-desk-clock'});
        setVertical(this.actor, true);
        this.actor.add_child(this._time);
        this.actor.add_child(this._date);
        this.set(props);
    }

    set(props) {
        this._face = new Face(props);
        const look = this._look();
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const time = Math.round(props.size / scale * DOCK_TIME);
        const surface = !look || look.bare ? ''
            : `background-color: rgba(${look.bg}, ${look.opacity}); border: ${look.border}; border-radius: ${look.radius}px;`;
        this.actor.set_style(`color: rgb(${look?.text ?? '242, 243, 245'}); ` +
            `padding: ${Math.round(time * 0.25)}px ${Math.round(time * 0.5)}px; ${surface}`);
        if (surface && look.shadow && props.shadow)
            this.actor.add_style_class_name('silver-dock-shadow');
        else
            this.actor.remove_style_class_name('silver-dock-shadow');
        const shade = surface ? '' : 'text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);';
        this._time.set_style(`font-size: ${time}px; ${shade}`);
        this._date.set_style(`font-size: ${Math.max(11, Math.round(time * DOCK_DATE))}px; ${shade}`);
    }

    update() {
        const {time, date} = this._face.texts();
        this._time.text = time;
        this._date.text = date;
        this._date.visible = date !== '';
        const [, , width, height] = this.actor.get_preferred_size();
        this.size = [Math.ceil(width), Math.ceil(height)];
    }
}

class ClockView {
    constructor(owner, monitor) {
        this.monitor = monitor;
        this._owner = owner;
        this._settings = owner.settings;
        this.actor = new St.Widget({name: 'silver-dock-desk-clock'});
        this.actor.connect('destroy', () => {
            this._release();
            this.actor = this._face = null;
        });
        this.actor.connect('button-press-event', (_actor, event) => this._press(event));
        this.actor.connect('motion-event', (_actor, event) => this._move(event));
        this.actor.connect('button-release-event', () => this._drop());
        global.window_group.add_child(this.actor);
    }

    refresh(props) {
        if (!this.actor)
            return;
        const kind = props.design === 'dock' ? DockFace : DrawnFace;
        if (this._face instanceof kind) {
            this._face.set(props);
        } else {
            this._face?.actor.destroy();
            this._face = new kind(props, () => this._owner.look());
            this.actor.add_child(this._face.actor);
        }
        this.actor.reactive = !this._settings.get_boolean('click-through');
        this.draw();
    }

    draw() {
        if (!this._face || this._grab || global.display.get_monitor_in_fullscreen(this.monitor))
            return;
        this._face.update();
        this.place();
    }

    place(dx = this._settings.get_int('dx'), dy = this._settings.get_int('dy')) {
        if (!this._face?.size || !Main.layoutManager.monitors[this.monitor])
            return;
        const area = Main.layoutManager.getWorkAreaForMonitor(this.monitor);
        const place = this._settings.get_int('place');
        const along = (third, start, length, size, offset) => {
            const room = Math.max(0, length - size);
            const gap = Math.min(GAP, room / 2);
            const base = start + gap + (room - 2 * gap) * third / 2;
            const at = Math.max(start, Math.min(start + room, base + offset));
            return [Math.round(at), Math.round(at - base)];
        };
        const [width, height] = this._face.size;
        const [x, movedX] = along(place % 3, area.x, area.width, width, dx);
        const [y, movedY] = along(Math.floor(place / 3), area.y, area.height, height, dy);
        this._moved = [movedX, movedY];
        this.actor.set_position(Math.round(x - this._face.edge), Math.round(y - this._face.edge));
    }

    _press(event) {
        if (event.get_button() === Clutter.BUTTON_SECONDARY) {
            this._owner.openPrefs();
            return Clutter.EVENT_STOP;
        }
        if (event.get_button() !== Clutter.BUTTON_PRIMARY || this._grab || !this._moved || this._settings.get_boolean('locked'))
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        this._from = [x - this._moved[0], y - this._moved[1]];
        this._grab = global.stage.grab(this.actor);
        return Clutter.EVENT_STOP;
    }

    _move(event) {
        if (!this._grab)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        this.place(x - this._from[0], y - this._from[1]);
        return Clutter.EVENT_STOP;
    }

    _drop() {
        if (!this._grab)
            return Clutter.EVENT_PROPAGATE;
        const [dx, dy] = this._moved;
        this._release();
        this._settings.set_int('dx', dx);
        this._settings.set_int('dy', dy);
        return Clutter.EVENT_STOP;
    }

    _release() {
        this._grab?.dismiss();
        this._grab = null;
    }

    destroy() {
        this.actor?.destroy();
    }
}

export class DeskClock {
    constructor(ext, settings) {
        this._ext = ext;
        this.settings = settings;
        this._views = [];
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const update = () => this.update();
        const place = () => this._views.forEach(view => view.actor && view.place());
        settings.connectObject('changed', (_settings, key) => {
            if (key === 'screen')
                this._build();
            else if (['dx', 'dy', 'place'].includes(key))
                place();
            else if (!['enabled', 'open-page', 'locked'].includes(key))
                update();
        }, this);
        this._iface.connectObject('changed::clock-format', update, 'changed::enable-animations', update, this);
        Main.layoutManager.connectObject('monitors-changed', () => this._build(), this);
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', update, this);
        global.display.connectObject('restacked', () => this._restack(), 'workareas-changed', place,
            'in-fullscreen-changed', () => this._draw(), this);
        this._build();
    }

    look() {
        return this._ext.clockLook();
    }

    openPrefs() {
        this.settings.set_boolean('open-page', true);
        const title = this._ext.metadata.name;
        const open = global.get_window_actors().map(actor => actor.meta_window).find(window => window.title === title);
        if (open)
            Main.activateWindow(open);
        else
            this._ext.openPreferences();
    }

    restyle() {
        if (this.settings.get_string('design') === 'dock')
            this.update();
    }

    _build() {
        this._views.forEach(view => view.destroy());
        const {monitors, primaryIndex} = Main.layoutManager;
        const all = monitors.map((_monitor, i) => i);
        const screen = this.settings.get_string('screen');
        const wanted = screen === 'all' ? all
            : [screen === 'other' ? all.find(i => i !== primaryIndex) ?? primaryIndex : primaryIndex];
        this._views = wanted.filter(i => monitors[i]).map(i => new ClockView(this, i));
        this.update();
        this._restack();
    }

    update() {
        const still = !this._iface.get_boolean('enable-animations');
        const props = clockProps(this.settings, this._iface, {still, dark: this._darkInk()});
        props.size *= St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._step = !still && props.sweep && props.seconds && isAnalog(props.design) ? SWEEP_STEP : 0;
        this._guard(() => this._views.forEach(view => view.refresh(props)));
        this._tick();
    }

    _darkInk() {
        const ink = this.settings.get_string('ink');
        if (ink !== 'auto')
            return ink === 'dark';
        const color = this._ext.wallpaperColor();
        return Boolean(color) && luma(color) > BRIGHT_WALLPAPER;
    }

    _draw() {
        this._guard(() => this._views.forEach(view => view.draw()));
    }

    _guard(draw) {
        try {
            draw();
        } catch (e) {
            if (e.message !== this._lastError)
                console.warn(`Silver Dock: clock, ${e.message}`);
            this._lastError = e.message;
        }
    }

    _tick() {
        this._stop();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._step || 1005 - Date.now() % 1000, () => {
            this._timer = 0;
            if (!Main.overview.visible)
                this._draw();
            const second = Math.floor(Date.now() / 1000);
            if (second !== this._second)
                this._restack();
            this._second = second;
            this._tick();
            return GLib.SOURCE_REMOVE;
        });
    }

    _stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    _restack() {
        const group = global.window_group;
        const own = this._views.map(view => view.actor).filter(Boolean);
        const others = group.get_children().filter(child => !own.includes(child));
        const ground = others.findLast(child => child === Main.layoutManager._backgroundGroup ||
            child.meta_window?.get_window_type() === Meta.WindowType.DESKTOP);
        if (!ground)
            return;
        for (const actor of own) {
            const children = group.get_children();
            const below = children.slice(0, children.indexOf(actor)).filter(child => !own.includes(child));
            if (below.at(-1) !== ground)
                group.set_child_above_sibling(actor, ground);
        }
    }

    destroy() {
        this._stop();
        this.settings.disconnectObject(this);
        this._iface.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        global.display.disconnectObject(this);
        this._views.forEach(view => view.destroy());
        this._views = [];
    }
}
