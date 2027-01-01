import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {BRIGHT, COLORS, INK, dockColors, parseColor} from './colors.js';
import {Color, HAS_ACCENT, setVertical, trustHover} from './compat.js';
import {badgeOf, countText, progressOf} from './launcher.js';
import {dropIndex, hover, rest, STYLES} from './layout.js';
import {TwoLineClock} from './clock.js';
import {RoundedMask} from './mask.js';
import {blurredWallpaper} from './backdrop.js';
import {mediaSection} from './media.js';
import {DOWNLOADS, SYSMON, TRASH, driveMounts, openPlace, placeActions, placeIcon, placeName} from './places.js';
import {downloadsSection, recentSection} from './files.js';
import {loadGraph, loadText} from './sysload.js';
import {clockButton, clockLabel, inTray, panelBoxes, restorePanel, takePanel} from './takeover.js';
import {WeatherButton} from './weather.js';

// Logical px, times the shell's scale factor on actors. CSS and icon sizes stay logical.
// px from the icons to the bar's inner side and to the screen edge (window dots)
const INNER = 6;
const OUTER = 8;
const MAX_DOTS = 4;
const HIDE_DELAY = 400;
const SLIDE_TIME = 200;
const LIFT_TIME = 300;
const WIGGLE_EVERY = 2500;
// angle and ms per swing, no repeatCount: after a 250 ms stall Clutter's autoReverse swings on for weeks
const WIGGLE = [[-8, 60], [8, 120], [-8, 120], [8, 120], [-8, 120], [8, 120], [0, 60]];
const MOVE_TIME = 150;
// with the panel buttons' 8 px padding this gives 12 px beside every separator
const EDGE = 4;
const SEP_MARGIN = 4;
// px between islands
const ISLAND_GAP = 8;
// icon size from which the clock takes two lines
const TWO_LINES = 28;
const MIN_ICON = 16;
const POP_TIME = 350;
const DOT = 5;
const DOT_LONG = 14;
const BUTTON_LIFT = 3;
const WARP_LIFT = 5;
const SCROLL_PAUSE = 150;
const LABEL_GAP = 6;
const FADE_TIME = 120;
// longer than WIGGLE_EVERY, so a waiting wiggle still shows
const REVEAL_TIME = 3000;
// the hidden background slides this much further, its shadow with it
const SHADOW = 16;
const NAV_KEYS = [Clutter.KEY_Tab, Clutter.KEY_ISO_Left_Tab, Clutter.KEY_Left, Clutter.KEY_Right, Clutter.KEY_Up, Clutter.KEY_Down];
// like GNOME's hot corner: px of push within ms
const PRESSURE = 100;
const PRESSURE_TIMEOUT = 1000;
const POOF_TIME = 400;
// Launchers, Wine above all, close and reopen their window while starting.
const STARTUP = 10000;
const SETTLE = 3000;
const MATCH_TIME = 1000;
const BOUNCE_MAX = 15000;
const PUFFS = 7;

const SIDES = {bottom: St.Side.BOTTOM, top: St.Side.TOP, left: St.Side.LEFT, right: St.Side.RIGHT};

// No ease for values already there: every ease keeps the compositor busy.
function settle(actor, props, immediate, params) {
    const busy = key => actor.get_transition(key.replaceAll('_', '-'));
    if (immediate) {
        Object.keys(props).forEach(key => busy(key) && actor.remove_transition(key.replaceAll('_', '-')));
        Object.assign(actor, props);
    } else if (Object.entries(props).some(([key, value]) => busy(key) || actor[key] !== value)) {
        actor.ease({...props, ...params});
    }
}

function setClass(actor, name, on) {
    if (on)
        actor.add_style_class_name(name);
    else
        actor.remove_style_class_name(name);
}

function findActor(actor, test) {
    if (test(actor))
        return actor;
    for (const child of actor.get_children()) {
        const found = findActor(child, test);
        if (found)
            return found;
    }
    return null;
}

function rocketOf(button) {
    return button?.has_style_class_name('arcmenu-panel-menu')
        ? findActor(button, actor => actor instanceof St.Icon && actor.has_style_class_name('arcmenu-menu-button'))
        : null;
}

// AppIndicator hands every click on a tray icon or its menu a launch token. An app living in the tray then
// counts as starting, even on Quit.
function fromTray() {
    const event = Clutter.get_current_event();
    let actor = event && global.stage.get_event_actor(event);
    while (actor) {
        if (actor.has_style_class_name?.('panel-button'))
            return Boolean(findActor(actor, child => child.has_style_class_name?.('appindicator-icon')));
        // A dummy menu names its own actor as the source.
        const source = actor._delegate?.sourceActor;
        actor = source && source !== actor ? source : actor.get_parent();
    }
    return false;
}

// "along" runs with the icon row, "across" from its inner side to the screen edge.
export class Dock {
    constructor(ext, monitorIndex, primary, intro) {
        this._ext = ext;
        this._settings = ext.settings;
        this._previews = ext.previews;
        this.monitorIndex = monitorIndex;
        this._primary = primary;
        this._items = [];
        this._laters = {};
        this._pointer = 0;
        this._hidden = false;
        this._fullscreen = false;
        this._hold = null;
        this._menuShown = false;
        this._gaps = [];
        this._restWidth = 0;
        this._centers = [];
        this._dropIndex = null;
        this._dragItem = null;
        this._dragging = false;
        this._intro = intro;
        this._hovered = null;
        this._keyFocus = null;
        this._scale = 1;

        this._bg = new St.Widget({style_class: 'silver-dock-bg'});
        // The islands' backgrounds, the bar's own stays clear then: menu, apps, clock, tray.
        this._pieces = [0, 1, 2, 3].map(() => new St.Widget({visible: false}));
        this._pieces.forEach(piece => this._bg.add_child(piece));
        this._islands = false;
        this._float = false;
        this._clock = null;
        this._weather = null;
        this._blur = null;
        // X11 only sends the pointer to tracked chrome, this covers the magnified icons.
        this._reach = new St.Widget({visible: false});
        // Named like the top bar, the moved panel buttons keep their theme styling.
        this._bar = new St.BoxLayout({name: 'panel', style_class: 'silver-dock', reactive: true, track_hover: true});
        setClass(this._bar, 'accent', HAS_ACCENT);
        this._row = new St.Widget({reactive: true, track_hover: true});
        [this._bar, this._row].forEach(trustHover);
        this._label = new St.Label({style_class: 'dash-label', visible: false});
        this._seps = [this._separator(), this._separator()];
        [this._seps[0], this._row, this._seps[1]].forEach(actor => this._bar.add_child(actor));
        this._boxes = [];
        this._rowSeps = [this._separator(), this._separator()];
        this._rowSeps.forEach(sep => this._row.add_child(sep));
        this._bounds = [0, 0];
        this._row._delegate = {
            handleDragOver: (source, actor, x, y) => this._dragOver(source, this._vertical ? y : x),
            acceptDrop: source => this._acceptDrop(source),
        };

        this._amount = new St.Adjustment({actor: this._row, lower: 0, upper: 1});
        this._amount.connectObject('notify::value', () => this._animate(), this);

        this._row.connectObject(
            'notify::hover', () => {
                this._easeAmount();
                // A very short visit may not move the amount at all.
                this._animate();
            },
            'motion-event', (actor, event) => {
                const [, x, y] = actor.transform_stage_point(...event.get_coords());
                this._pointer = this._vertical ? y : x;
                if (STYLES[this._style].eased && this._slotsAt(this._pointer) === this._animatedSlots)
                    this._placeLabel();
                else
                    this._animate();
                return Clutter.EVENT_PROPAGATE;
            }, this);
        // Moving the bar mid layout pass leaves it unallocated for a frame.
        this._bar.connectObject(
            'notify::width', () => this.queuePlace(),
            'notify::height', () => this.queuePlace(),
            'notify::hover', () => {
                // A springy slide overshoots and leaves the pointer behind for a moment, _slide syncs at the end.
                if (!this._bar.hover && this._bar.get_transition(this._across.replace('_', '-')))
                    return;
                this._syncHover();
            },
            'captured-event', (actor, event) => this._barEvent(event),
            // Only on a free spot, GNOME 46's top bar buttons pass their clicks on.
            'button-press-event', (actor, event) => {
                const target = global.stage.get_event_actor(event);
                if (event.get_button() !== Clutter.BUTTON_SECONDARY || (target !== this._bar && target !== this._row))
                    return Clutter.EVENT_PROPAGATE;
                this._openDockMenu(event.get_coords());
                return Clutter.EVENT_STOP;
            },
            // Icons and the volume button scroll themselves.
            'scroll-event', (actor, event) => {
                const target = global.stage.get_event_actor(event);
                if (!this._settings.get_boolean('scroll-workspaces') || (target !== this._bar && target !== this._row))
                    return Clutter.EVENT_PROPAGATE;
                return Main.wm.handleWorkspaceScroll(event);
            },
            // Only GNOME's teardown at logout, destroy() disconnects first.
            'destroy', () => ext.lost(), this);

        Main.layoutManager.addChrome(this._bg);
        this.trackBar();
        Main.layoutManager.addChrome(this._label);
        Main.layoutManager.addChrome(this._reach);
        Main.ctrlAltTabManager.addGroup(this._bar, _('Dock'), 'shell-focus-top-bar-symbolic');
    }

    destroy() {
        this._release();
        this.stopListening();
        this._setBlur(false);
        // ArcMenu's actors go back as they were.
        this._hoverButton(null, true);
        this._useRocket(null);
        this._amount.remove_transition('value');
        this._items.forEach(item => item.grow.remove_transition('value'));

        Main.ctrlAltTabManager.removeGroup(this._bar);
        // Off the stage before any child changes, or Clutter relayouts the destroyed bar.
        const actors = [this._bar, this._bg, this._label, this._reach];
        // Clutter can hold a chrome actor twice for relayout, flush it while still on stage.
        actors.forEach(actor => actor.get_stage() && actor.get_allocation_box());
        actors.forEach(actor => actor.get_parent() && Main.layoutManager.removeChrome(actor));
        this._items.forEach(item => this._destroyItem(item));
        this._dockMenu?.destroy();
        this._weather?.destroy();
        this._clock?.destroy();
        // The panel boxes would die with the bar.
        restorePanel(this._bar, this._boxes);
        this._undress();
        actors.forEach(actor => actor.destroy());
    }

    // Also at logout, when GNOME destroys the bar without disabling the extension.
    stopListening() {
        this._stopped = true;
        // GNOME drops the grab of a destroyed bar itself.
        this._hold = null;
        this._boxes.forEach(box => box.disconnectObject(this));
        this._row.disconnectObject(this);
        this._bar.disconnectObject(this);
        this._amount.disconnectObject(this);
        Object.values(this._laters).forEach(id => id && global.compositor.get_laters().remove(id));
        this._laters = {};
        ['_hideTimer', '_wiggleTimer', '_revealTimer', '_settleTimer', '_matchTimer'].forEach(name => this._stop(name));
        if (this._dragMonitor)
            DND.removeDragMonitor(this._dragMonitor);
        this._dragMonitor = null;
        this._removeBarrier();
    }

    _undress() {
        if (!this._dressed)
            return;
        Main.panel.set_style(this._panelStyle);
        for (const name of ['ink', 'bright', 'shadow', 'dressed'])
            Main.panel.remove_style_class_name(`silver-dock-${name}`);
        this._dressBoxes(panelBoxes());
        this._dressed = false;
    }

    paint() {
        const margin = this._settings.get_int('margin');
        const radius = this._settings.get_int('radius');
        const mode = this._settings.get_string('colors');
        const themed = mode === 'theme';
        const scheme = this._settings.get_string('scheme');
        const night = scheme === 'system' ? this._ext.prefersDark() : scheme !== 'light';
        const united = this._settings.get_boolean('shell-colors') && !this._clear;
        const colors = themed ? united ? this._ext.gtkThemeColors() : this._ext.themeColors()
            : dockColors(this._settings, night, () => this._ext.wallpaperColor());
        this._light = Boolean(colors.light);
        this._themed = themed && !united;
        this.colors = colors;
        const tint = this._settings.get_boolean('tint-icons') && parseColor(this._settings.get_string('icon-color'));
        const [red, green, blue] = tint ? tint.split(',').map(Number) : [];
        this._tint = tint ? new Color({red, green, blue, alpha: 255}) : null;
        this._fg = this._clear ? COLORS.fg : colors.fg;
        this._geom.opacity = this._themed ? colors.alpha : this._settings.get_int('opacity') / 100;
        const opacity = this._shownOpacity();
        const ink = this._light && opacity >= 0.5;
        const bright = !this._themed && !ink;
        this._inkBar(opacity);
        this._accent = colors.accent ?? null;
        // The stylesheet's system accent needs GNOME 47.
        setClass(this._bar, 'themed', themed && HAS_ACCENT);
        const shadow = this._settings.get_boolean('shadow');
        setClass(this._bg, 'silver-dock-shadow', shadow && !this._islands && !this._float);
        this._pieces.forEach(piece => setClass(piece, 'silver-dock-shadow', shadow));
        setClass(this._bar, 'shade', shadow && this._clear);
        this._setBlur(this._settings.get_boolean('blur') && !this._clear);

        if (this._primary && this._ownTopBar && this._settings.get_boolean('style-top-bar')) {
            if (!this._dressed) {
                this._panelStyle = Main.panel.get_style();
                this._dressed = true;
            }
            // The alpha comes last: dynamic opacity writes it again.
            this._panelCss = `margin: ${margin}px ${margin}px 0; padding: 3px; border: ${colors.border}; border-radius: ${radius}px; ` +
                `transition-duration: 250ms; background-color: rgba(${colors.bg}, `;
            Main.panel.set_style(`${this._panelCss}${opacity});`);
            setClass(Main.panel, 'silver-dock-ink', ink);
            setClass(Main.panel, 'silver-dock-bright', bright);
            setClass(Main.panel, 'silver-dock-shadow', shadow);
            Main.panel.add_style_class_name('silver-dock-dressed');
            this._dressBoxes(panelBoxes());
        } else {
            this._undress();
        }

        // Opacity on the actor, so dynamic opacity can ease it.
        const surface = `border-radius: ${radius}px; background-color: rgb(${colors.bg}); border: ${colors.border};`;
        // Floating: no bar, only the menu, the clock and the tray on chips.
        this._bg.set_style(this._islands || this._float ? null : surface);
        this._pieces.forEach((piece, i) => {
            piece.set_style(surface);
            piece.visible = this._islands && !(this._float && i === 1) && !this._clear;
        });
        this._bg.remove_transition('opacity');
        this._bg.opacity = this._bgOpacity = Math.round(255 * opacity);
        this._paintSurface(opacity);
        this._items.forEach(item => {
            item.fill.set_style(this._accent && `background-color: rgb(${this._accent});`);
            item.button.set_style(this._buttonStyle());
            this._tintIcon(item.icon);
        });
        this.updateDots();
        this.queueCheck();
        this._paintShell();
        if (this._primary)
            this._ext.deskClock?.restyle();
    }

    look() {
        const {opacity} = this._geom;
        const text = this._themed ? this.colors.fg : this._light && opacity >= 0.5 ? INK : BRIGHT;
        return {bg: this.colors.bg, border: this.colors.border, text, opacity, bare: this._clear,
            radius: this._settings.get_int('radius'), shadow: this._settings.get_boolean('shadow')};
    }

    _paintShell() {
        if (!this._primary)
            return;
        const get = key => this._settings.get_boolean(key);
        if (get('shell-colors') && !this._clear) {
            this._ext.shellColors.paint(this.colors, this._settings.get_int('radius'), get('shadow'),
                this._bgOpacity / 255);
        } else {
            this._ext.shellColors.clear();
        }
    }

    // What belongs to the bar's surface fades with its background: the separators and the tray's pill.
    _paintSurface(alpha) {
        for (const sep of [...this._seps, ...this._rowSeps])
            sep.set_style(`background-color: rgba(${this._fg}, ${this._islands && this._seps.includes(sep) ? 0 : 0.25});`);
        this._dressBoxes(this._boxes, alpha, this._settings.get_boolean('tray-pill') && this._fg,
            this._islands ? ISLAND_GAP + 2 * this._end : 0);
    }

    // pill: the tray on a faint pill of this color. gap: logical px between the clock and the tray.
    _dressBoxes(boxes, alpha = 1, pill = null, gap = 0) {
        const margin = gap ? `margin-${this._vertical ? 'top' : 'left'}: ${gap}px;` : '';
        boxes.forEach((box, i) => {
            if (i !== 2)
                box.set_style(null);
            else if (pill)
                box.set_style(`background-color: rgba(${pill}, ${0.1 * alpha}); border-radius: 99px; ` +
                    (this._vertical ? 'padding: 4px 0; margin: 0 7px;' : 'padding: 0 4px; margin: 7px 0;') + margin);
            else
                box.set_style(margin || null);
        });
    }

    _buttonStyle() {
        const {big, pad} = this._geom;
        const s = this._scale;
        return `border-radius: ${Math.round((big / 4 + pad) / s)}px; padding: ${pad / s}px;`;
    }

    _separator() {
        return new St.Widget({
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    // Only the wallpaper: GNOME's live blur can't take rounded corners.
    _setBlur(on) {
        const m = Main.layoutManager.monitors[this.monitorIndex];
        if (on && !this._blur && m) {
            this._wallpaper = blurredWallpaper(this.monitorIndex);
            this._clone = new Clutter.Clone({source: this._wallpaper.actor});
            this._blur = new St.Widget({clip_to_allocation: true});
            this._blur.add_child(this._clone);
            this._mask = new RoundedMask();
            this._blur.add_effect(this._mask);
            this._blur.visible = !this._fullscreen;
            Main.layoutManager.addChrome(this._blur);
            Main.layoutManager.uiGroup.set_child_below_sibling(this._blur, this._bg);
        } else if (!on && this._blur) {
            this._blur.get_allocation_box();
            Main.layoutManager.removeChrome(this._blur);
            this._blur.destroy();
            this._wallpaper.destroy();
            this._blur = this._clone = this._mask = this._wallpaper = null;
        }
        if (!this._blur)
            return;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._wallpaper.effect.radius = this._settings.get_int('blur-radius') * scale;
    }

    _placeBlur(x, y, width, height, spans) {
        if (!this._blur)
            return;
        this._blur.set_position(x, y);
        this._blur.set_size(width, height);
        this._clone.set_position(this._wallpaper.actor.x - x, this._wallpaper.actor.y - y);
        this._mask.setShape(width, height, this._settings.get_int('radius') * this._scale, this._vertical, spans);
    }

    // [start, length] of menu, apps, clock and tray from the background's start, empty ones zero.
    // Floating, the apps have no island.
    _islandSpans(startShift, endShift, total) {
        const end = this._end * this._scale;
        const [first, second] = this._seps.map(sep => {
            const box = sep.get_allocation_box();
            return this._vertical ? [box.y1, box.get_height()] : [box.x1, box.get_width()];
        });
        const filled = box => box.get_children().some(child => child.visible);
        const [left, center, right] = this._boxes;
        const shift = endShift - startShift;
        const appsStart = first[0] + first[1] - end;
        const appsEnd = second[0] + shift + end;
        const sysStart = second[0] + second[1] + shift - end;
        const menu = filled(left) ? [0, first[0] + end] : [0, 0];
        const apps = this._float ? [0, 0] : filled(left) ? [appsStart, appsEnd - appsStart] : [0, appsEnd];
        const clock = filled(center);
        if (!filled(right))
            return [menu, apps, clock ? [sysStart, total - sysStart] : [0, 0], [0, 0]];
        const box = right.get_allocation_box();
        const trayStart = (this._vertical ? box.y1 : box.x1) + shift - end;
        const gap = (ISLAND_GAP + 2 * this._end) * this._scale;
        const tray = clock ? trayStart : sysStart;
        return [menu, apps, clock ? [sysStart, trayStart + 2 * end - gap - sysStart] : [0, 0], [tray, total - tray]];
    }

    _xy(along, across) {
        return this._vertical ? [across, along] : [along, across];
    }

    // Both axes: after a position change the old offset sits on the other one.
    _resetSlide() {
        this._hidden = false;
        for (const actor of [this._bar, this._bg, this._blur].filter(Boolean)) {
            actor.remove_transition('translation-x');
            actor.remove_transition('translation-y');
            actor.translation_x = actor.translation_y = 0;
        }
    }

    trackBar() {
        // Struts follow the transformed position, a slid out bar would reserve 1 px.
        this._resetSlide();
        const params = {affectsStruts: !this._settings.get_boolean('autohide')};
        // Taking the bar off stage would reset hover and menus.
        if (this._bar.get_parent()) {
            Main.layoutManager.untrackChrome(this._bar);
            Main.layoutManager.trackChrome(this._bar, params);
        } else {
            Main.layoutManager.addChrome(this._bar, params);
        }
    }

    // refit: a bar shrunk to fit tries the set size again.
    refresh(refit = false) {
        if (refit)
            this._fitIcon = null;
        // Before the axes change, a lifted button drops on the axis it rose on.
        this._hoverButton(null, true);
        // Without scale-monitor-framebuffer (GNOME 46 to 49) actors count physical px.
        const s = this._scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const icon = Math.min(this._settings.get_int('icon-size') * s, this._fitIcon ?? Infinity);
        const zoom = this._settings.get_double('zoom');
        const margin = this._settings.get_int('margin');
        const radius = this._settings.get_int('radius');
        const design = this._settings.get_string('design');
        this._float = design !== 'silver';
        this._clear = design === 'clear';
        setClass(this._bar, 'clear', this._clear);

        this._style = this._settings.get_string('animation');
        this._position = this._settings.get_string('position');
        this._side = SIDES[this._position];
        this._vertical = this._position === 'left' || this._position === 'right';
        this._edgeFirst = this._position === 'top' || this._position === 'left';
        this._dir = this._edgeFirst ? 1 : -1;
        this._along = this._vertical ? 'translation_y' : 'translation_x';
        this._across = this._vertical ? 'translation_x' : 'translation_y';
        // Only magnify and ripple grow the icons, rendered any bigger they would only lose detail scaled down.
        const peak = 1 + (zoom - 1) * STYLES[this._style].zoom;
        // big and pad whole logical px, St draws icons and padding in those.
        this._geom = {
            icon,
            zoom,
            peak,
            margin: margin * s,
            inner: INNER * s,
            outer: OUTER * s,
            slot: icon + Math.round(icon / 5),
            big: Math.round(icon * peak / s) * s,
            thick: (INNER + OUTER) * s + icon,
        };
        // Room around the icon, at rest as wide as a slot.
        this._geom.pad = Math.floor((this._geom.slot - icon) / 2 * peak / s) * s;

        // The strut needs the bar on the screen edge, the gap is padding.
        const end = this._end = Math.round(radius / 2) + 4;
        this._bar.set_style({
            bottom: `padding: 0 ${end}px ${margin}px;`,
            top: `padding: ${margin}px ${end}px 0;`,
            left: `padding: ${end}px 0 ${end}px ${margin}px;`,
            right: `padding: ${end}px ${margin}px ${end}px 0;`,
        }[this._position]);
        setVertical(this._bar, this._vertical);
        setClass(this._bar, 'vertical', this._vertical);
        this._bar.set_size(-1, -1);
        if (this._vertical)
            this._bar.width = this._geom.thick + this._geom.margin;
        else
            this._bar.height = this._geom.thick + this._geom.margin;
        this._ownTopBar = this._vertical ||
            (this._position === 'bottom' && this._settings.get_boolean('keep-top-bar'));
        const wantPanel = this._primary && !this._ownTopBar;
        if (wantPanel && !this._boxes.length) {
            this._boxes = takePanel(this._bar, this._seps[0], this._seps[1]);
        } else if (!wantPanel && this._boxes.length) {
            restorePanel(this._bar, this._boxes);
            this._boxes = [];
        }
        // Islands need the top bar's boxes, the bar holds only icons otherwise.
        this._islands = this._boxes.length > 0 && (this._float || this._settings.get_boolean('islands'));
        this._weather?.destroy();
        this._weather = null;
        this._clock?.destroy();
        this._clock = null;
        const label = this._boxes.length ? clockLabel() : null;
        const clock = label && this._bar.contains(label);
        if (clock && icon >= TWO_LINES * s)
            this._clock = new TwoLineClock(label, this._vertical);
        // A side bar is too narrow for it.
        if (this._ext.weather && !this._vertical && clock)
            this._weather = new WeatherButton(this._ext.weather, clockButton(), this._side);
        for (const key of ['lift-buttons', 'warp', 'glide'])
            setClass(this._bar, key, this._settings.get_boolean(key));
        setClass(this._bar, 'quiet-menus', !this._settings.get_boolean('open-highlight'));
        // Opens to the old side otherwise.
        this._dockMenu?.destroy();
        this._dockMenu = null;
        this.paint();
        const sepSize = this._xy(s, Math.round(icon * 0.6));
        for (const sep of [...this._seps, ...this._rowSeps])
            sep.set_size(...sepSize);
        for (const sep of this._seps) {
            // Between islands a clear gap with each island's end padding.
            sep.visible = (this._settings.get_boolean('separators') || this._islands) && this._boxes.length > 0;
            if (this._islands)
                sep.set_size(...this._xy(ISLAND_GAP * s + 2 * end * s, 1));
            const m = this._islands ? 0 : SEP_MARGIN * s;
            [sep.margin_left, sep.margin_right, sep.margin_top, sep.margin_bottom] = this._vertical
                ? [0, 0, m, m] : [m, m, 0, 0];
        }
        this._resetSlide();
        for (const actor of [...this._boxes, ...this._seps, ...this._rowSeps])
            actor.translation_x = actor.translation_y = 0;

        this._items.forEach(item => this._destroyItem(item));
        this._items = [];
        this._fresh = true;
        this.sync();
        this._fresh = false;
        // The barrier follows settings that leave the bar's size alone.
        this.queuePlace();
    }

    // Keeps existing icons, a rebuild would close their open menus.
    sync() {
        const favorites = AppFavorites.getAppFavorites().getFavorites();
        const favIds = new Set(favorites.map(app => app.get_id()));
        const pos = new Map(this._items.map((item, i) => [item.key, i]));
        const last = this._items.length;
        const live = new Set(Shell.AppSystem.get_default().get_running());
        const settling = this._settling(live);
        const unmatched = this._unmatched(live);
        const running = [...live, ...settling.map(item => item.app)]
            .filter(app => !favIds.has(app.get_id()) && !unmatched.has(app))
            .sort((a, b) => (pos.get(a) ?? last) - (pos.get(b) ?? last));
        const places = [
            ...this._settings.get_boolean('downloads') ? [DOWNLOADS] : [],
            ...driveMounts(this._ext.volumes, this._settings.get_boolean('drives'),
                this._settings.get_boolean('internal-drives')),
            ...this._settings.get_boolean('trash') ? [TRASH] : [],
            // Several settings written at once: the icon waits for its service.
            ...this._settings.get_boolean('system-monitor') && this._ext.load ? [SYSMON] : [],
        ];

        // Not on a rebuild, every icon would pop.
        const pop = this._settings.get_boolean('pop') && this._items.length > 0;
        const prev = this._items;
        // A shrinking icon comes back when its app does, a live one wins.
        const old = new Map([...prev.filter(item => item.leaving), ...prev.filter(item => !item.leaving)]
            .map(item => [item.key, item]));
        const sections = [favorites, running, places];
        const created = [];
        const items = sections.flatMap((keys, section) => keys.map(key => {
            let item = old.get(key);
            if (item?.leaving) {
                item.leaving = false;
                item.button.reactive = true;
                // Replaces the shrink, whose onComplete then never comes.
                this._popIn(item, false);
            } else if (!item) {
                item = this._createItem(key);
                created.push(item);
                if (pop)
                    this._popIn(item);
            }
            old.delete(key);
            item.section = section;
            return item;
        }));
        const gone = [...old.values()].filter(item => !item.leaving);
        for (const item of gone) {
            if (pop)
                item.leaving = true;
            else
                this._destroyItem(item);
        }
        // Shrinking icons stay behind their old neighbour.
        prev.forEach((item, i) => {
            if (!item.leaving)
                return;
            const before = prev.slice(0, i).reverse().find(other => items.includes(other));
            items.splice(before ? items.indexOf(before) + 1 : 0, 0, item);
        });
        // A window that remaps or matches late swaps its app, popping out and in would widen the bar.
        for (const item of pop ? created.filter(({section}) => section === 1) : []) {
            const leaving = items.filter(other => other.leaving && other.section === 1);
            const i = items.indexOf(item);
            const twin = leaving.find(other => other.name === item.name) ??
                [items[i - 1], items[i + 1]].find(other => leaving.includes(other));
            if (!twin)
                continue;
            item.icon.set_scale(twin.icon.scale_x, twin.icon.scale_y);
            item.grow.value = twin.grow.value;
            this._popIn(item, false);
            items.splice(i, 1);
            items.splice(items.indexOf(twin), 1, item);
            if (gone.includes(twin))
                gone.splice(gone.indexOf(twin), 1);
            this._destroyItem(twin);
        }
        this._items = items;
        // Tab goes by child order, new and moved icons were added at the end.
        const order = items.flatMap(item => [item.button, item.indicator, item.progress, item.badge]);
        if (this._row.get_children().filter(actor => order.includes(actor)).some((actor, i) => actor !== order[i]))
            order.forEach(actor => this._row.set_child_above_sibling(actor, null));

        const separators = this._settings.get_boolean('separators');
        const start = section => {
            const i = items.findIndex(item => item.section >= section);
            return i < 0 ? items.length : i;
        };
        this._bounds = [start(1), start(2)];
        this._rowSeps.forEach((sep, i) => {
            const at = this._bounds[i];
            sep.visible = separators && at > 0 && at < items.length && (i === 1 || this._bounds[1] > this._bounds[0]);
        });

        this._layout();
        if (this._intro && this._settings.get_boolean('intro'))
            this._wave();
        this._intro = false;
        this.updateDots();
        this.updateBadges();
        // Last: without animations the ease ends at once and syncs again.
        if (pop)
            gone.forEach(item => this._popOut(item));
    }

    // A young app that just lost its window keeps its icon a moment, it may come right back.
    _settling(live) {
        const now = GLib.get_monotonic_time() / 1000;
        const settling = this._items.filter(item => {
            if (!item.app || live.has(item.app)) {
                item.goneAt = null;
                return false;
            }
            item.goneAt ??= now;
            // A window-backed app never comes back, its window gets a new one.
            return item.section === 1 && !item.leaving && !item.app.is_window_backed() &&
                now - item.born < STARTUP && now - item.goneAt < SETTLE;
        });
        this._stop('_settleTimer');
        if (settling.length) {
            const wait = Math.min(...settling.map(item => item.goneAt + SETTLE - now));
            this._start('_settleTimer', Math.ceil(wait) + 1, () => this.sync());
        }
        return settling;
    }

    _unmatched(live) {
        const now = GLib.get_monotonic_time() / 1000;
        const shown = new Set(this._items.map(item => item.app));
        this._seenAt = new Map([...live].filter(app => app.is_window_backed())
            .map(app => [app, this._seenAt?.get(app) ?? (this._fresh ? 0 : now)]));
        const waiting = [...this._seenAt].filter(([app, at]) => !shown.has(app) && now - at < MATCH_TIME);
        this._stop('_matchTimer');
        if (waiting.length)
            this._start('_matchTimer', Math.ceil(Math.min(...waiting.map(([, at]) => at + MATCH_TIME - now))) + 1, () => this.sync());
        return new Set(waiting.map(([app]) => app));
    }

    _popIn({icon, grow}, fromNothing = true) {
        if (fromNothing) {
            icon.set_scale(0, 0);
            grow.value = 0;
        }
        icon.ease({scale_x: 1, scale_y: 1, delay: POP_TIME * 0.4, duration: POP_TIME * 0.6, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        grow.ease(1, {duration: POP_TIME, mode: Clutter.AnimationMode.EASE_IN_OUT_CUBIC});
    }

    _popOut(item) {
        item.button.reactive = false;
        item.grow.ease(0, {duration: POP_TIME * 0.7, mode: Clutter.AnimationMode.EASE_IN_OUT_CUBIC});
        this._hideLabel(item);
        this._previews.forget(item.button);
        item.icon.ease({
            scale_x: 0,
            scale_y: 0,
            duration: POP_TIME * 0.7,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                this._items = this._items.filter(other => other !== item);
                this._destroyItem(item);
                this.sync();
            },
        });
    }

    _wave() {
        const {big} = this._geom;
        this._items.forEach(({icon}, i) => {
            icon[this._across] = -this._dir * big;
            icon.opacity = 0;
            const delay = i * 40;
            icon.ease({[this._across]: 0, delay, duration: 450, mode: Clutter.AnimationMode.EASE_OUT_BACK});
            icon.ease({opacity: 255, delay, duration: 250, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        });
    }

    _squash({icon}) {
        const [x, y] = this._xy(1.15, 0.8);
        const [along, across] = this._xy('scale_x', 'scale_y');
        icon.ease({
            scale_x: x,
            scale_y: y,
            duration: 90,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                // No overshoot below 1 along the bar, it would take the neighbours' room.
                icon.ease({[along]: 1, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
                icon.ease({[across]: 1, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_BACK});
            },
        });
    }

    _tintIcon(icon) {
        icon.remove_effect_by_name('silver-dock-tint');
        if (this._tint)
            icon.add_effect_with_name('silver-dock-tint', new Clutter.ColorizeEffect({tint: this._tint}));
        return icon;
    }

    _createItem(key) {
        const {icon: size, big, slot, pad} = this._geom;
        const s = this._scale;
        const app = key instanceof Shell.App ? key : null;
        const name = app ? app.get_name() : placeName(key);
        const icon = app ? app.create_icon_texture(big / s)
            : key === SYSMON ? loadGraph(this._ext.load, big) : placeIcon(key, big / s, this._ext.trash?.full);
        icon.set_pivot_point(0.5, 0.5);
        // Drawn smaller than rendered while at rest, mipmaps keep the edges from aliasing.
        const smooth = child => child.set_content_scaling_filters(Clutter.ScalingFilter.TRILINEAR, Clutter.ScalingFilter.LINEAR);
        icon.get_children().forEach(smooth);
        icon.connectObject('child-added', (actor, child) => smooth(child), this);
        this._tintIcon(icon);

        const font = Math.max(10, Math.round(size / s / 3));
        const badge = new St.Label({
            style_class: 'silver-dock-badge',
            style: `font-size: ${font}px; min-width: ${Math.round(font * 1.1)}px; border-radius: ${font}px;`,
            visible: false,
        });
        const progress = new St.Widget({
            style_class: 'silver-dock-progress',
            height: Math.max(3 * s, Math.round(size * 0.1)),
            visible: false,
        });
        const fill = new St.Widget({style_class: 'silver-dock-progress-fill'});
        if (this._accent)
            fill.set_style(`background-color: rgb(${this._accent});`);
        progress.add_child(fill);

        const button = new St.Button({
            style_class: 'silver-dock-app',
            style: this._buttonStyle(),
            child: icon,
            accessible_name: name,
            can_focus: true,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE,
            width: big + 2 * pad,
            height: big + 2 * pad,
        });
        // On the icon's outer edge, not the tile's.
        button.set_pivot_point(...this._xy(0.5, (this._edgeFirst ? pad : pad + big) / (big + 2 * pad)));

        const dots = new St.BoxLayout({
            style_class: 'silver-dock-dots',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        setVertical(dots, this._vertical);
        // Named to tell its warnings from GNOME's own containers, see smoke.sh.
        const indicator = new St.Bin({name: 'silver-dock-indicator', child: dots});
        indicator.set_size(...this._xy(slot, -1));

        const item = {key, app, name, icon, badge, progress, fill, fraction: 0, button, indicator, dots, menu: null, room: 1,
            // After a rebuild (settings, unlock) start times are unknown, the apps count as settled.
            born: this._fresh ? 0 : GLib.get_monotonic_time() / 1000};
        badge.set_pivot_point(0.5, 0.5);
        // room: share of its slot the icon takes, a popping icon pushes its neighbours aside.
        item.grow = new St.Adjustment({actor: button, lower: 0, upper: 1, value: 1});
        item.grow.connect('notify::value', () => {
            item.room = item.grow.value;
            this._queue('room', () => {
                this._layout();
                // In the same frame, the bar's own notify comes a frame late.
                this._place();
            });
        });
        button.connect('clicked', (b, mouseButton) => {
            if (this._settings.get_boolean('squash'))
                this._squash(item);
            this._hideLabel(item);
            if (mouseButton === 3) {
                this._openMenu(item);
            } else if (app) {
                this._activate(item, mouseButton);
            } else if (key === DOWNLOADS) {
                this._openMenu(item);
            } else {
                this._previews.hide();
                openPlace(key);
            }
        });
        button.connect('scroll-event', (actor, event) => this._scroll(item, event));
        // GNOME's app menu calls it for New Window and the app's actions.
        button.animateLaunch = () => this._launched(item);
        // Menu key or Shift+F10
        button.connect('popup-menu', () => this._openMenu(item));
        button.connect('key-focus-in', () => this._focusItem(item));
        button.connect('key-focus-out', () => this._focusItem(null));
        trustHover(button);
        button.connect('notify::hover', () => {
            if (button.hover) {
                this._hoverItem(item);
            } else {
                this._hideLabel(item);
                this._previews.leaveIcon();
            }
        });
        app?.connectObject('windows-changed', () => {
            this.updateDots();
            // One preview for all docks, the one showing it rebuilds it.
            if (this._ownsPreviews())
                this._previews.refresh(app);
        }, button);
        if (app && this._settings.get_boolean('dnd'))
            this._makeDraggable(item);

        [button, indicator, progress, badge].forEach(actor => this._row.add_child(actor));
        return item;
    }

    _destroyItem(item) {
        this._hideLabel(item);
        this._previews.forget(item.button);
        item.menu?.destroy();
        item.grow.remove_transition('value');
        [item.button, item.indicator, item.progress, item.badge].forEach(actor => actor.destroy());
    }

    _layout(animate = false) {
        const {icon, big, slot, thick, pad, inner, outer} = this._geom;
        const s = this._scale;
        const n = this._items.length;
        const sepGap = Math.round(slot * 0.4);
        let gaps = new Array(n + 1).fill(0);
        gaps[0] += EDGE * s;
        gaps[n] += EDGE * s;
        const edges = [0, ...this._bounds, n];
        const room = (a, b) => this._items.slice(a, b).reduce((sum, item) => sum + item.room, 0);
        this._rowSeps.forEach((sep, i) => {
            if (!sep.visible)
                return;
            const at = this._bounds[i];
            const after = Math.min(...edges.filter(e => e > at));
            gaps[at] += sepGap * Math.min(1, room(0, at), room(at, after));
        });
        this._items.forEach(({room}, i) => {
            gaps[i] -= (1 - room) * slot / 2;
            gaps[i + 1] -= (1 - room) * slot / 2;
        });
        let {centers, width} = rest(n, slot, gaps);
        const own = this._dragItem ? this._items.indexOf(this._dragItem) : -1;
        const drop = gaps.slice();
        if (own >= 0) {
            drop[own] -= this._dragItem.room * slot / 2;
            drop[own + 1] -= this._dragItem.room * slot / 2;
            this._dragItem.button.opacity = this._dropIndex === null ? 80 : 0;
            for (const actor of [this._dragItem.indicator, this._dragItem.badge, this._dragItem.progress])
                actor.opacity = this._dropIndex === null ? 255 : 0;
        }
        this._restNoDrop = rest(n, slot, drop);
        if (own >= 0)
            this._restNoDrop.centers[own] += slot / 2;
        if (this._dropIndex !== null) {
            drop[this._dropIndex] += slot;
            gaps = drop;
            ({centers, width} = rest(n, slot, gaps));
        }
        this._gaps = gaps;
        this._centers = centers;
        this._restWidth = width;

        const move = (actor, along, across) => {
            const [x, y] = this._xy(Math.round(along), Math.round(across));
            if (animate && actor !== this._dragItem?.button && actor !== this._dragItem?.indicator) {
                actor.ease({x, y, duration: MOVE_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            } else {
                actor.remove_transition('x');
                actor.remove_transition('y');
                actor.set_position(x, y);
            }
        };
        this._items.forEach((item, i) => {
            move(item.button, centers[i] - big / 2 - pad, (this._edgeFirst ? outer : inner + icon - big) - pad);
            move(item.indicator, centers[i] - slot / 2, this._edgeFirst ? outer - 7 * s : inner + icon + 2 * s);
        });
        this._rowSeps.forEach((sep, i) => {
            const at = this._bounds[i];
            // A drop at the end of the favorites lands before the separator, so does its hole.
            const hole = this._dropIndex === at ? slot : 0;
            if (at > 0 && at < n) {
                const shown = at - 1 === own && this._dropIndex !== null ? 0 : this._items[at - 1].room;
                const end = centers[at] - slot / 2 - gaps[at] - (1 - shown) * slot / 2;
                move(sep, end + hole + sepGap / 2, (this._edgeFirst ? outer : inner) + icon * 0.2);
            }
        });
        this._row.set_size(...this._xy(width, thick));
        this._bar.queue_relayout();
        this._animate();
    }

    updateDots() {
        const focused = Shell.WindowTracker.get_default().focus_app;
        const glide = this._settings.get_boolean('glide');
        const mode = Clutter.AnimationMode.EASE_OUT_QUAD;
        const highlight = this._settings.get_boolean('highlight-active');
        for (const {app, dots, button} of this._items) {
            button.checked = highlight && Boolean(app) && app === focused;
            const n = app?.state === Shell.AppState.RUNNING
                ? Math.min(Math.max(app.get_n_windows(), 1), MAX_DOTS) : 0;
            const size = this._xy((app === focused ? DOT_LONG : DOT) * this._scale, DOT * this._scale);
            const changed = dots.has_style_class_name('focused') !== (app === focused);
            while (dots.get_n_children() > n)
                dots.get_last_child().destroy();
            while (dots.get_n_children() < n) {
                const dot = new St.Widget({style_class: 'silver-dock-dot'});
                dot.set_size(...size);
                if (glide) {
                    dot.opacity = 0;
                    dot.ease({opacity: 255, duration: 250, mode});
                }
                dots.add_child(dot);
            }
            dots.style_class = app === focused ? 'silver-dock-dots focused' : 'silver-dock-dots';
            const color = this._accent && `background-color: rgba(${this._accent}, ${app === focused ? 1 : 0.55});`;
            dots.get_children().forEach(dot => dot.set_style(color || null));
            if (!changed)
                continue;
            for (const dot of dots.get_children()) {
                if (glide)
                    dot.ease({width: size[0], height: size[1], duration: 250, mode});
                else
                    dot.set_size(...size);
            }
        }
    }

    onAppState(app) {
        this.sync();
        const item = this._items.find(other => other.app === app && !other.leaving);
        if (!item || app.state !== Shell.AppState.STARTING || fromTray())
            return;
        // A bounce from a click on the icon ends with the start too.
        item.starting = true;
        if (this._settings.get_boolean('bounce'))
            this._bounce(item);
    }

    // Download progress can update many times a second.
    queueBadges() {
        this._queue('badges', () => this.updateBadges());
    }

    updateBadges() {
        const shown = this._settings.get_boolean('badges');
        for (const item of this._items) {
            const entry = shown && item.app ? this._ext.launcher?.get(item.app.get_id()) : null;
            const notes = shown && item.app && this._settings.get_boolean('notification-badges')
                ? this._ext.notifications?.get(item.app.get_id()) : 0;
            const text = badgeOf(entry) ?? countText(notes);
            // Not on the first update, a rebuild would pop every badge.
            if (item.badgeText !== undefined && text !== null && text !== item.badgeText &&
                this._settings.get_boolean('badge-pop')) {
                item.badge.set_scale(0.3, 0.3);
                item.badge.ease({scale_x: 1, scale_y: 1, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_BACK});
            }
            item.badgeText = text;
            item.badge.visible = text !== null;
            item.badge.text = text ?? '';
            const fraction = progressOf(entry);
            item.progress.visible = fraction !== null;
            item.fraction = fraction ?? 0;
        }
        this.updateAttention();
        this._animate();
    }

    // Next to the scaled button, not in it: text scaled down from the big rendering blurs.
    _placeExtras(item, center, scale) {
        const {icon, inner, outer} = this._geom;
        const size = icon * scale;
        const across = this._edgeFirst ? outer : inner + icon - size;
        const [x, y] = this._xy(center - size / 2, across);
        const {badge, progress, fill} = item;
        if (badge.visible)
            badge.set_position(Math.round(x + size - badge.width * 0.8), Math.round(y - badge.height * 0.2));
        if (progress.visible) {
            const inset = Math.round(size * 0.12);
            const width = Math.round(size - 2 * inset);
            progress.set_position(Math.round(x + inset), Math.round(y + size - progress.height - inset / 2));
            progress.width = width;
            fill.set_size(Math.round(item.fraction * width), progress.height);
        }
    }

    holdsPanel() {
        return this._boxes.length > 0;
    }

    updateWeather() {
        this._weather?.update();
    }

    updateLoad() {
        this._items.find(item => item.key === SYSMON)?.icon.queue_repaint();
        if (this._labelItem?.key === SYSMON) {
            this._label.text = loadText(this._ext.load);
            this._placeLabel();
        }
    }

    updateTrash() {
        const item = this._items.find(i => i.key === TRASH);
        if (item)
            item.icon.icon_name = this._ext.trash?.full ? 'user-trash-full' : 'user-trash';
    }

    // The icon moves, its button carries the hover transform. While GNOME reports the start the bounce ends
    // with it, also when it fails. Else (no StartupNotify) until the first window.
    _bounce(item) {
        const {icon} = item;
        // Unmapped (fullscreen) or without animations an ease ends at once: the hops would recurse.
        // Hidden nobody sees it, an ease keeps the compositor busy.
        const live = () => icon.mapped && !this._hidden && St.Settings.get().enable_animations && !inTray(item.app);
        if (!live() || icon.get_transition(this._across.replace('_', '-')))
            return;
        const until = GLib.get_monotonic_time() + BOUNCE_MAX * 1000;
        const hop = () => icon.ease({
            [this._across]: this._dir * Math.round(this._geom.big * 0.4),
            duration: 300,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            repeatCount: 1,
            autoReverse: true,
            onComplete: () => {
                const waiting = item.starting ? item.app.state === Shell.AppState.STARTING : !item.app.get_n_windows();
                if (live() && !item.leaving && waiting && GLib.get_monotonic_time() < until)
                    hop();
            },
        });
        hop();
    }

    // Bursts and pauses: an ease disables direct scanout (fullscreen games).
    updateAttention() {
        const enabled = this._settings.get_boolean('attention');
        const now = GLib.get_monotonic_time();
        let fresh = false;
        for (const item of this._items) {
            const attention = enabled && Boolean(item.app) &&
                (this._ext.launcher?.get(item.app.get_id())?.urgent ||
                 item.app.get_windows().some(win => this._ext.wantsAttention(win)));
            // A rebuild forgets the state, a request still standing is not a new one.
            const was = item.attention ?? (!item.born && attention);
            item.attention = attention;
            if (was && !item.attention)
                item.calm = now;
            // Steam flashes its urgent flag on and off, that is one request.
            fresh ||= item.attention && !was && now - (item.calm ?? 0) > WIGGLE_EVERY * 1000;
        }
        // Before the wiggle, which a hidden bar skips.
        if (fresh && this._settings.get_boolean('autohide'))
            this._reveal();
        // Ends on its own, a flag going off and on must not restart the burst at once.
        if (this._items.some(item => item.attention) && !this._wiggleTimer) {
            this._wiggle();
            this._wiggleTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WIGGLE_EVERY, () => {
                if (this._items.some(item => item.attention)) {
                    this._wiggle();
                    return GLib.SOURCE_CONTINUE;
                }
                this._wiggleTimer = 0;
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _wiggle() {
        if (!this._bar.visible || this._hidden)
            return;
        const mode = Clutter.AnimationMode.EASE_IN_OUT_SINE;
        const swing = (icon, [[angle, duration], ...rest]) => icon.ease({
            rotation_angle_z: angle, duration, mode,
            onComplete: () => rest.length && swing(icon, rest),
        });
        for (const {attention, icon} of this._items) {
            if (attention && !icon.get_transition('rotation-angle-z'))
                swing(icon, WIGGLE);
        }
    }

    _stop(name) {
        if (this[name])
            GLib.source_remove(this[name]);
        this[name] = 0;
    }

    _start(name, delay, fn) {
        this._stop(name);
        this[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this[name] = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    _reveal() {
        this._start('_revealTimer', REVEAL_TIME, () => this._updateAutohide());
        this._updateAutohide();
    }

    _away() {
        return this._hidden || Boolean(this._bar.get_transition(this._across.replace('_', '-')));
    }

    _hoverItem(item) {
        if (this._away())
            return;
        const {app, button} = item;
        if (app && this._settings.get_boolean('previews') && !this._dragging && !this._menuOpen() && !this._hold)
            this._previews.hoverIcon(app, button, this._side);
        this._showLabel(item);
    }

    // Fades in only from hidden, between icons it just moves.
    _showLabel(item) {
        if (!this._settings.get_boolean('tooltips') || this._hidden || this._dragging || this._menuOpen() ||
            this._previews.shown)
            return;
        this._labelItem = item;
        this._label.text = item.key === SYSMON ? loadText(this._ext.load) : item.name;
        if (!this._label.visible) {
            this._label.opacity = 0;
            this._label.show();
        }
        settle(this._label, {opacity: 255}, false, {duration: FADE_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._placeLabel();
    }

    _hideLabel(item) {
        if ((item && item !== this._labelItem) || !this._label.visible)
            return;
        this._labelItem = null;
        this._label.ease({
            opacity: 0,
            duration: FADE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this._label.hide(),
        });
    }

    _placeLabel() {
        const button = this._labelItem?.button;
        if (!button)
            return;
        const [x, y] = button.get_transformed_position();
        const [w, h] = button.get_transformed_size();
        // Where an eased lift ends up.
        const lift = this._labelItem.lift;
        const pending = lift === undefined ? 0 : this._dir * lift - button[this._across];
        const [dx, dy] = this._xy(0, pending);
        const {width: lw, height: lh} = this._label;
        const [lx, ly] = {
            [St.Side.BOTTOM]: [x + (w - lw) / 2, y + dy - lh - LABEL_GAP * this._scale],
            [St.Side.TOP]: [x + (w - lw) / 2, y + dy + h + LABEL_GAP * this._scale],
            [St.Side.LEFT]: [x + dx + w + LABEL_GAP * this._scale, y + (h - lh) / 2],
            [St.Side.RIGHT]: [x + dx - lw - LABEL_GAP * this._scale, y + (h - lh) / 2],
        }[this._side];
        this._label.set_position(Math.round(lx), Math.round(ly));
    }

    _openMenu(item) {
        this._previews.hide();
        if (!item.menu) {
            if (item.app) {
                item.menu = new AppMenu(item.button, this._side, {favoritesSection: true, showSingleWindows: true});
                item.menu.setApp(item.app);
                if (this._settings.get_boolean('recent-files'))
                    item.fillMenu = recentSection(item.menu, item.app);
                if (this._settings.get_boolean('media'))
                    item.fillMedia = mediaSection(item.menu, this._ext.media, item.app);
            } else {
                item.menu = new PopupMenu.PopupMenu(item.button, 0.5, this._side);
                const rows = placeActions(item.key).map(([label, action]) => item.menu.addAction(label, action));
                if (item.key === DOWNLOADS)
                    item.fillMenu = downloadsSection(item.menu);
                else if (item.key === TRASH)
                    item.fillMenu = () => rows[1].setSensitive(this._ext.trash?.full !== false);
            }
            Main.uiGroup.add_child(item.menu.actor);
            // One manager each: a shared one opens the menu of whatever icon or bar spot the pointer enters.
            new PopupMenu.PopupMenuManager(item.button).addMenu(item.menu);
        }
        item.fillMenu?.();
        item.fillMedia?.();
        item.menu.open(BoxPointer.PopupAnimation.FULL);
    }

    _openDockMenu([x, y]) {
        if (!this._dockMenu) {
            this._dockMenu = new PopupMenu.PopupMenu(this._bar, 0.5, this._side);
            this._dockMenu.addAction(_('Dock Settings'), () => this._ext.openPreferences());
            Main.uiGroup.add_child(this._dockMenu.actor);
            this._dockMenu.actor.hide();
            new PopupMenu.PopupMenuManager(this._bar).addMenu(this._dockMenu);
        }
        // Relative to the content box, like the BoxPointer.
        const box = this._bar.get_theme_node().get_content_box(this._bar.get_allocation_box());
        const [bx, by] = this._bar.get_transformed_position();
        this._dockMenu.setSourceAlignment(this._vertical
            ? (y - by - box.y1) / box.get_height()
            : (x - bx - box.x1) / box.get_width());
        this._hideLabel();
        this._previews.hide();
        this._dockMenu.open(BoxPointer.PopupAnimation.FULL);
    }

    _focusItem(item) {
        const was = this._keyFocus;
        this._keyFocus = item;
        if (item) {
            this._pointer = this._centers[this._items.indexOf(item)] ?? this._pointer;
            this._updateAutohide();
            this._showLabel(item);
        } else {
            this._hideLabel(was);
        }
        // Later: focus also leaves while items die, and without animations an ease runs at once.
        this._queue('focus', () => {
            this._easeAmount();
            this._animate();
        });
    }

    _easeAmount() {
        if (STYLES[this._style].eased)
            return;
        this._amount.ease(this._row.hover && !this._away() || this._keyFocus ? 1 : 0, {
            duration: 150,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    // Stable order, so each step goes on from the window the last one raised.
    _scroll({app}, event) {
        let step = {
            [Clutter.ScrollDirection.UP]: -1,
            [Clutter.ScrollDirection.LEFT]: -1,
            [Clutter.ScrollDirection.DOWN]: 1,
            [Clutter.ScrollDirection.RIGHT]: 1,
        }[event.get_scroll_direction()];
        // A touchpad only sends smooth deltas, one wheel notch is 1.
        if (event.get_scroll_direction() === Clutter.ScrollDirection.SMOOTH) {
            const [dx, dy] = event.get_scroll_delta();
            const delta = dy || dx;
            // A rest from another icon or the other way must not count.
            if (this._smoothApp !== app || Math.sign(delta) !== Math.sign(this._smooth))
                this._smooth = 0;
            this._smoothApp = app;
            this._smooth += delta;
            if (Math.abs(this._smooth) >= 1) {
                step = Math.sign(this._smooth);
                this._smooth = 0;
            }
        }
        if (!app || !step || !this._settings.get_boolean('scroll'))
            return Clutter.EVENT_PROPAGATE;
        const now = GLib.get_monotonic_time();
        if (now - (this._scrolled ?? 0) < SCROLL_PAUSE * 1000)
            return Clutter.EVENT_STOP;
        this._scrolled = now;
        const windows = app.get_windows().sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
        if (!windows.length)
            return Clutter.EVENT_STOP;
        const at = windows.indexOf(global.display.focus_window);
        const next = at < 0 ? (step > 0 ? 0 : windows.length - 1) : (at + step + windows.length) % windows.length;
        this._previews.hide();
        Main.activateWindow(windows[next]);
        return Clutter.EVENT_STOP;
    }

    _activate(item, mouseButton) {
        const {app, button} = item;
        const windows = app.get_windows();
        const middle = mouseButton === 2;
        const action = this._settings.get_string(middle ? 'middle-click' : 'click-action');
        // The previews take no keyboard focus.
        if (!middle && action === 'previews' && windows.length > 1 && this._previews.anchor !== button &&
            Clutter.get_current_event()?.type() !== Clutter.EventType.KEY_RELEASE) {
            this._previews.show(app, button, this._side);
            return;
        }
        this._previews.hide();
        if (middle && action !== 'new-window') {
            if (action === 'minimize' && windows.length && windows.every(win => win.minimized)) {
                windows.forEach(win => win.unminimize());
                app.activate();
            } else if (action === 'minimize') {
                windows.forEach(win => win.minimize());
            } else if (action === 'close') {
                app.request_quit();
            }
            return;
        }
        // GNOME only reports a start for apps with StartupNotify.
        if (!windows.length)
            this._launched(item);
        if (middle)
            app.open_new_window(-1);
        else if (!windows.length || action === 'raise' || Shell.WindowTracker.get_default().focus_app !== app) {
            // All put away by the click before: activate() alone brings back one.
            if (action === 'minimize' && windows.every(win => win.minimized))
                windows.forEach(win => win.unminimize());
            app.activate();
        }
        else if (action === 'minimize' || windows.length === 1)
            windows.forEach(win => win.minimize());
        else
            Main.activateWindow(windows[windows.length - 1]);
    }

    _launched(item) {
        item.starting = false;
        if (this._settings.get_boolean('bounce'))
            this._bounce(item);
    }

    _queue(key, fn) {
        // Focus leaves the icons while destroy() takes them down.
        if (this._stopped)
            return;
        this._laters[key] ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laters[key] = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    queuePlace() {
        this._queue('place', () => this._place());
    }

    queueCheck() {
        // Also on key focus changes, as when a grab ends.
        this._queue('check', () => {
            if (this._dragGrab && global.stage.get_grab_actor() !== this._dragGrab)
                this.endDrag();
            if (this._refit) {
                this._refit = false;
                this._place();
            }
            this._updateFullscreen();
            this._updateOpacity();
            this._updateAutohide();
        });
    }

    // Not trackFullscreen: it also counts a maximized window once the top bar sits in an autohiding dock.
    _updateFullscreen() {
        const windows = global.workspace_manager.get_active_workspace().list_windows()
            .filter(win => win.get_monitor() === this.monitorIndex && win.showing_on_its_workspace() &&
                (!win.is_skip_taskbar() || win.is_fullscreen()));
        const top = !Main.overview.visible &&
            Boolean(global.display.sort_windows_by_stacking(windows).at(-1)?.is_fullscreen());
        const grab = global.stage.get_grab_actor();
        // GNOME places a menu only on a mapped source, ArcMenu's hotkey would open it where it last was.
        const tray = Boolean(this._ext.tray?.openIn(this._bar));
        const menu = tray || Boolean(this._grabSource());
        // A menu of the bar closed by a click on the bar: the bar stays, like a menu, for the volume and the like.
        // Only with no grab above, dropping one below a menu takes the menu's key focus and closes it.
        const pointed = () => this._bar.contains(global.stage.get_actor_at_pos(
            Clutter.PickMode.REACTIVE, ...global.get_pointer().slice(0, 2)));
        if (!grab || grab === this._bar) {
            if (!top || tray || (this._menuShown && !pointed()))
                this._release();
            else if (this._menuShown && !this._hold)
                this._hold = Main.pushModal(this._bar, {actionMode: Shell.ActionMode.NORMAL});
        }
        this._menuShown = top && menu;
        const fullscreen = top && !menu && !this._hold;
        if (fullscreen === this._fullscreen)
            return;
        this._fullscreen = fullscreen;
        for (const actor of [this._bar, this._bg, this._blur].filter(Boolean))
            actor.visible = !fullscreen;
        this._updateBarrier();
    }

    _release() {
        if (this._hold)
            Main.popModal(this._hold);
        this._hold = null;
    }

    queueAttention() {
        this._queue('attention', () => this.updateAttention());
    }

    iconRect(app) {
        const button = app && this._items.find(item => item.app === app && !item.leaving)?.button;
        if (!button?.get_stage())
            return null;
        const [x, y] = button.get_transformed_position();
        const [width, height] = button.get_transformed_size();
        return new Mtk.Rectangle({
            x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height),
        });
    }

    previewsChanged() {
        // destroy() hides the previews of its icons.
        if (this._stopped)
            return;
        if (this._previews.shown)
            this._hideLabel();
        this._updateAutohide();
        this.queueCheck();
    }

    _place() {
        const m = Main.layoutManager.monitors[this.monitorIndex];
        if (!m)
            return;

        const area = this._vertical ? Main.layoutManager.getWorkAreaForMonitor(this.monitorIndex) : m;
        const [w, h] = this._bar.get_size();
        const room = this._vertical ? area.height : m.width;
        if (this._fit(this._vertical ? h : w, room))
            return;
        const centerX = m.x + Math.round((m.width - w) / 2);
        const centerY = area.y + Math.round((area.height - h) / 2);
        const [x, y] = {
            bottom: [centerX, m.y + m.height - h],
            top: [centerX, m.y],
            left: [m.x, centerY],
            right: [m.x + m.width - w, centerY],
        }[this._position];
        // Popping icons resize the bar every frame and move it at once, other jumps (a tray icon) glide.
        const [prop, along, across] = this._vertical ? ['y', y, x] : ['x', x, y];
        const glide = this._along.replace('_', '-');
        const size = this._vertical ? 'height' : 'width';
        // Rounded, the row's fractional width while popping leaves float noise.
        const others = Math.round((this._vertical ? h : w) - this._row[size]);
        if (this._placedAcross !== across || !this._bar.mapped) {
            this._bar.remove_transition(glide);
            this._bar[this._along] = 0;
        } else if (others !== this._others && this._bar[prop] !== along) {
            const offset = this._bar[prop] + this._bar[this._along] - along;
            this._bar.remove_transition(glide);
            this._bar[this._along] = offset;
            this._bar.ease({[this._along]: 0, duration: MOVE_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this._bar.get_transition(glide)?.connect_after('new-frame', () => this._animate());
        }
        this._bar.set_position(x, y);
        this._placedAcross = across;
        this._others = others;
        this._updateBarrier();
        this._animate();
        this._updateOpacity();
        this._updateAutohide();
    }

    // Not on an edge shared with another monitor, the barrier would block the way over.
    // now: else a moved or resized bar gets its new barrier once it rests, not every frame of a pop or glide.
    _updateBarrier(now = false) {
        const m = Main.layoutManager.monitors[this.monitorIndex];
        if (!m)
            return;
        const [along, length] = this._barAxes();
        const edge = {bottom: m.y + m.height, top: m.y, left: m.x, right: m.x + m.width}[this._position];
        const touches = {
            bottom: n => n.y === edge,
            top: n => n.y + n.height === edge,
            left: n => n.x + n.width === edge,
            right: n => n.x === edge,
        }[this._position];
        const beside = n => {
            const [start, size] = this._vertical ? [n.y, n.height] : [n.x, n.width];
            return start < along + length && start + size > along;
        };
        const shared = Main.layoutManager.monitors.some(n => n !== m && touches(n) && beside(n));
        // A fullscreen app keeps the edge, a push would slide the dock in and break direct scanout.
        const wanted = this._settings.get_boolean('autohide') && this._settings.get_boolean('edge-pressure') &&
            !shared && !this._fullscreen &&
            global.backend.capabilities & Meta.BackendCapabilities.BARRIERS;
        const [start, room] = this._vertical ? [m.y, m.height] : [m.x, m.width];
        const [x1, y1] = this._xy(Math.max(along, start), edge);
        const [x2, y2] = this._xy(Math.min(along + length, start + room), edge);
        const key = wanted ? `${x1} ${y1} ${x2} ${y2} ${this._position}` : null;
        if (key === this._barrierKey)
            return;
        if (!now && key && this._barrierKey) {
            this._start('_barrierTimer', MOVE_TIME, () => this._updateBarrier(true));
            return;
        }
        this._removeBarrier();
        if (!wanted)
            return;
        this._barrierKey = key;
        this._barrier = new Meta.Barrier({
            backend: global.backend, x1, y1, x2, y2,
            directions: {
                bottom: Meta.BarrierDirection.NEGATIVE_Y,
                top: Meta.BarrierDirection.POSITIVE_Y,
                left: Meta.BarrierDirection.POSITIVE_X,
                right: Meta.BarrierDirection.NEGATIVE_X,
            }[this._position],
        });
        this._pressure = new Layout.PressureBarrier(PRESSURE, PRESSURE_TIMEOUT, Shell.ActionMode.NORMAL);
        this._pressure.addBarrier(this._barrier);
        this._pressure.connect('trigger', () => {
            if (!this._hidden)
                return;
            this._slide(false);
            this._updateAutohide();
        });
    }

    _removeBarrier() {
        this._stop('_barrierTimer');
        this._pressure?.destroy();
        this._barrier?.destroy();
        this._pressure = this._barrier = this._barrierKey = null;
    }

    // Returns true when a rebuild is on its way.
    _fit(length, room) {
        // The rebuild would destroy a dragged icon, open menus and previews. The check redoes it.
        if (this._dragging || this._menuOpen() || this._ownsPreviews()) {
            this._refit = true;
            return false;
        }
        const {icon} = this._geom;
        const wanted = this._settings.get_int('icon-size') * this._scale;
        // px of bar per px of icon size: a slot is 1.2 icons, a separator gap 0.4 slots
        const seps = this._rowSeps.filter(sep => sep.visible).length;
        const perIcon = (this._items.length + 0.4 * seps) * 1.2;
        if (!perIcon)
            return false;
        let fit = this._fitIcon;
        const min = MIN_ICON * this._scale;
        if (length > room && icon > min)
            fit = Math.max(min, Math.floor(icon - (length - room) / perIcon) - 1);
        // A slot to spare, or rounding makes it swing.
        else if (fit != null && length + (wanted - icon) * perIcon + wanted * 1.2 <= room)
            fit = null;
        if (fit === this._fitIcon)
            return false;
        this._fitIcon = fit;
        this._queue('refit', () => this.refresh());
        return true;
    }

    // [along start, along size, across start, thickness] at rest
    _barAxes() {
        const {x, y, width, height} = this._bar;
        return this._vertical ? [y, height, x, width] : [x, width, y, height];
    }

    _slotsAt(pointer) {
        return this._centers.flatMap((c, i) => Math.abs(pointer - c) / this._geom.slot <= 0.5 ? [i] : []).join();
    }

    _animate() {
        const {zoom, peak, slot, margin} = this._geom;
        const n = this._items.length;
        const eased = STYLES[this._style].eased;
        // The row moves under a resting pointer when an icon pops in or the bar glides.
        if (this._row.hover && !this._keyFocus) {
            const [px, py] = global.get_pointer();
            const [ok, x, y] = this._row.transform_stage_point(px, py);
            if (ok)
                this._pointer = this._vertical ? y : x;
        }
        this._animatedSlots = this._slotsAt(this._pointer);
        const hovered = eased ? Number(this._row.hover && !this._away() || this._keyFocus !== null) : this._amount.value;
        const {scales, lifts, shifts, left, right} = hover(
            this._style, n, slot, this._pointer, zoom, this._dragging ? 0 : hovered, this._gaps);

        this._items.forEach((item, i) => {
            const {button, indicator} = item;
            // A new eased button starts at rest, it would shrink from full size otherwise.
            if (!eased || item.lift === undefined)
                button.set_scale(scales[i] / peak, scales[i] / peak);
            button[this._along] = shifts[i];
            indicator[this._along] = shifts[i];
            this._placeExtras(item, this._centers[i] + shifts[i], scales[i]);
            const lifted = [button, item.badge, item.progress];
            if (!eased) {
                lifted.forEach(actor => (actor[this._across] = this._dir * lifts[i]));
            } else if (item.lift !== lifts[i]) {
                item.lift = lifts[i];
                lifted.forEach(actor => actor.ease({
                    [this._across]: this._dir * lifts[i],
                    ...actor === button && {scale_x: scales[i] / peak, scale_y: scales[i] / peak},
                    duration: LIFT_TIME,
                    mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                }));
            }
        });
        this._rowSeps.forEach((sep, i) => {
            const at = this._bounds[i];
            sep[this._along] = at > 0 && at < n ? (shifts[at - 1] + shifts[at]) / 2 : 0;
        });

        // Only visually wider, the bar and its strut keep their size and windows never resize.
        const startShift = Math.min(0, Math.round(left));
        const endShift = Math.max(0, Math.round(right - this._restWidth));
        const [firstBox, ...otherBoxes] = this._boxes;
        const [firstSep, secondSep] = this._seps;
        [firstBox, firstSep].forEach(actor => actor && (actor[this._along] = startShift));
        [secondSep, ...otherBoxes].forEach(actor => actor && (actor[this._along] = endShift));

        const [rest, length, across, thick] = this._barAxes();
        // Where a glide has it now.
        const along = rest + this._bar[this._along];
        const bgAt = this._xy(along + startShift, across + (this._edgeFirst ? margin : 0));
        const width = length - startShift + endShift;
        const bgSize = this._xy(width, thick - margin);
        this._bg.set_position(...bgAt);
        this._bg.set_size(...bgSize);
        const spans = this._islands ? this._islandSpans(startShift, endShift, width) : this._float ? [] : [[0, width]];
        if (this._islands) {
            this._pieces.forEach((piece, i) => {
                const [at, size] = spans[i];
                piece.set_position(...this._xy(at, 0));
                piece.set_size(...this._xy(size, thick - margin));
            });
        }
        this._placeBlur(...bgAt, ...bgSize, spans.filter(([, size]) => size > 0));
        // Growth plus the highest lift (ripple, 0.3 slot) stays below one slot.
        const over = this._geom.big - this._geom.icon + slot;
        this._reach.set_position(...this._xy(along + startShift, this._edgeFirst ? across + thick : across - over));
        this._reach.set_size(...this._xy(width, over));
        this._placeLabel();
    }

    // Top bar buttons belong to GNOME and other extensions, only watched, never connected to.
    _barEvent(event) {
        const type = event.type();
        const press = type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.TOUCH_BEGIN;
        if (press || type === Clutter.EventType.KEY_PRESS)
            setClass(this._bar, 'key-nav', !press && NAV_KEYS.includes(event.get_key_symbol()));
        // The click that ends a hold does not reach the game.
        if (this._hold && (type === Clutter.EventType.KEY_PRESS ? event.get_key_symbol() === Clutter.KEY_Escape
            : press && !this._bar.contains(global.stage.get_event_actor(event)))) {
            this._release();
            return Clutter.EVENT_STOP;
        }
        // On the strip of a hidden bar a press brings it out, the button under it stays untouched.
        if (this._hidden && press) {
            this._reveal();
            return Clutter.EVENT_STOP;
        }
        if (type !== Clutter.EventType.MOTION && !press)
            return Clutter.EVENT_PROPAGATE;
        let button = global.stage.get_event_actor(event);
        while (button && button !== this._bar && !button.has_style_class_name?.('panel-button'))
            button = button.get_parent();
        if (button === this._bar)
            button = null;
        if (!press)
            this._hoverButton(this._away() ? null : button);
        // A right click opens ArcMenu's context menu, not the menu.
        else if (this._settings.get_boolean('warp') &&
            (type === Clutter.EventType.TOUCH_BEGIN || event.get_button() !== Clutter.BUTTON_SECONDARY))
            this._launch(rocketOf(button));
        return Clutter.EVENT_PROPAGATE;
    }

    _hoverButton(button, immediate = false) {
        if (button === this._hovered)
            return;
        if (this._hovered) {
            this._hovered.disconnectObject(this);
            this._liftButton(this._hovered, false, immediate);
        }
        this._hovered = button;
        if (button) {
            button.connectObject('destroy', () => (this._hovered = null), this);
            this._liftButton(button, true);
        }
    }

    _rocketPose(up) {
        const scale = up ? 1.12 : 1;
        return {translation_y: up ? this._dir * WARP_LIFT * this._scale : 0, scale_x: scale, scale_y: scale};
    }

    // Off hover back to rest, whatever the settings say by now.
    _liftButton(button, up, immediate = false) {
        const rocket = rocketOf(button);
        const warp = up && Boolean(rocket) && this._settings.get_boolean('warp');
        const lift = up && !warp && this._settings.get_boolean('lift-buttons');
        const params = up
            ? {duration: 300, mode: Clutter.AnimationMode.EASE_OUT_BACK}
            : {duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD};
        const content = button.get_first_child();
        if (content)
            settle(content, {[this._across]: lift ? this._dir * BUTTON_LIFT * this._scale : 0}, immediate, params);
        if (warp)
            this._useRocket(rocket);
        if (rocket && (immediate || !this._flying))
            settle(rocket, this._rocketPose(warp), immediate, params);
    }

    _useRocket(rocket) {
        if (rocket === this._rocket)
            return;
        if (this._rocket) {
            this._rocket.disconnectObject(this);
            settle(this._rocket, {...this._rocketPose(false), opacity: 255}, true);
            this._rocket.set_pivot_point(0, 0);
        }
        this._rocket = rocket;
        if (rocket) {
            rocket.set_pivot_point(0.5, 0.5);
            rocket.connectObject('destroy', () => (this._rocket = null), this);
        }
    }

    _launch(rocket) {
        if (!rocket || this._flying)
            return;
        this._useRocket(rocket);
        this._flying = true;
        const away = this._dir * this._bar.height;
        const step = (props, duration, mode, next) => rocket.ease({
            ...props, duration, mode,
            onStopped: finished => {
                if (finished)
                    return next();
                this._flying = false;
                settle(rocket, {opacity: 255}, true);
            },
        });
        step({scale_x: 0.8, scale_y: 1.3}, 110, Clutter.AnimationMode.EASE_OUT_QUAD, () =>
            step({translation_y: away, scale_x: 0.6, scale_y: 1.6, opacity: 0}, 170,
                Clutter.AnimationMode.EASE_IN_QUAD, () => this._land(rocket, -away / 2)));
    }

    _land(rocket, from) {
        this._flying = false;
        Object.assign(rocket, {translation_y: from, scale_x: 1, scale_y: 1});
        rocket.ease({
            ...this._rocketPose(rocketOf(this._hovered) === rocket),
            duration: 380, mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
        rocket.ease({opacity: 255, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    _makeDraggable(item) {
        const {app, button, icon} = item;
        let dragActor = null;
        let unpin = false;
        let escaped = false;
        const delegate = {
            app,
            getDragActor: () => (dragActor = this._tintIcon(app.create_icon_texture(Math.round(this._geom.icon / this._scale)))),
            getDragActorSource: () => icon,
        };
        button._delegate = delegate;
        // GNOME's drag outlives its destroyed source (app quit, dock rebuilt).
        let alive = true;
        button.connect('destroy', () => (alive = false));
        const draggable = DND.makeDraggable(button);
        draggable.connect('drag-begin', () => {
            unpin = escaped = false;
            this._dragItem = item;
            this._layout(true);
            Main.overview.beginItemDrag(delegate);
        });
        // Escape never unpins, though GNOME cancels once more on the release after it.
        draggable.connect('drag-cancelled', () => {
            this._setDropIndex(null);
            Main.overview.cancelledItemDrag(delegate);
            const type = Clutter.get_current_event()?.type();
            escaped ||= type === Clutter.EventType.KEY_PRESS;
            const released = type === Clutter.EventType.BUTTON_RELEASE || type === Clutter.EventType.TOUCH_END;
            unpin = !this._stopped && !escaped && released && this._farFromBar() &&
                AppFavorites.getAppFavorites().isFavorite(app.get_id());
            if (unpin && dragActor && this._settings.get_boolean('poof')) {
                this._poof(app, dragActor);
                // Hidden, the fly back ends at once, flush its relayout before GNOME destroys it.
                dragActor.hide();
                dragActor.get_allocation_box();
            }
        });
        draggable.connect('drag-end', (d, time, success) => {
            this._dragItem = null;
            if (alive)
                button.opacity = item.indicator.opacity = item.badge.opacity = item.progress.opacity = 255;
            Main.overview.endItemDrag(delegate);
            if (!success && unpin)
                AppFavorites.getAppFavorites().removeFavorite(app.get_id());
        });
    }

    _poof(app, from) {
        const [x, y] = from.get_transformed_position();
        const [size] = from.get_transformed_size();
        const mode = Clutter.AnimationMode.EASE_OUT_QUAD;
        const ghost = this._tintIcon(app.create_icon_texture(Math.round(size / this._scale)));
        ghost.set_position(Math.round(x), Math.round(y));
        ghost.set_pivot_point(0.5, 0.5);
        Main.uiGroup.add_child(ghost);
        ghost.ease({scale_x: 1.5, scale_y: 1.5, opacity: 0, duration: POOF_TIME * 0.6, mode, onComplete: () => ghost.destroy()});
        const d = Math.round(size * 0.45);
        for (let i = 0; i < PUFFS; i++) {
            const puff = new St.Widget({style_class: 'silver-dock-poof', style: `border-radius: ${d / this._scale}px;`, width: d, height: d});
            puff.set_position(Math.round(x + (size - d) / 2), Math.round(y + (size - d) / 2));
            puff.set_pivot_point(0.5, 0.5);
            puff.set_scale(0.4, 0.4);
            Main.uiGroup.add_child(puff);
            const angle = 2 * Math.PI * (i + 0.25) / PUFFS;
            puff.ease({
                translation_x: Math.cos(angle) * size * 0.7,
                translation_y: Math.sin(angle) * size * 0.7,
                scale_x: 1.8,
                scale_y: 1.8,
                opacity: 0,
                duration: POOF_TIME,
                mode,
                onComplete: () => puff.destroy(),
            });
        }
    }

    _farFromBar() {
        const [x, y] = global.get_pointer();
        const [, , across, thick] = this._barAxes();
        const p = this._vertical ? x : y;
        return global.display.get_current_monitor() !== this.monitorIndex || p < across - thick || p > across + 2 * thick;
    }

    // Also for drags from the overview or menus.
    startDrag(grab = null) {
        if (this._dragging)
            return;
        this._dragging = true;
        // Escape on a drag from a menu tells no monitor, only the drag's grab ends.
        this._dragGrab = grab;
        this._hideLabel();
        this._previews.hide();
        this._dragMonitor = {
            dragMotion: event => {
                if (!this._row.contains(event.targetActor))
                    this._setDropIndex(null);
                return DND.DragMotionResult.CONTINUE;
            },
            // After acceptDrop, which needs the drop index.
            dragDrop: () => {
                this._queue('drop', () => this.endDrag());
                return DND.DragDropResult.CONTINUE;
            },
        };
        DND.addDragMonitor(this._dragMonitor);
        this._updateAutohide();
        this._animate();
    }

    endDrag() {
        if (!this._dragging)
            return;
        this._dragging = false;
        this._dragGrab = null;
        DND.removeDragMonitor(this._dragMonitor);
        this._dragMonitor = null;
        this._setDropIndex(null);
        this.queueCheck();
    }

    _setDropIndex(index) {
        if (this._stopped || index === this._dropIndex)
            return;
        this._dropIndex = index;
        this._layout(true);
    }

    _dragOver(source, along) {
        const app = source?.app;
        // GNOME cannot store a favorite without a .desktop file.
        if (!this._settings.get_boolean('dnd') || !(app instanceof Shell.App) || app.is_window_backed())
            return DND.DragMotionResult.NO_DROP;
        this.startDrag(global.stage.get_grab_actor());
        const own = this._dragItem?.app === app ? this._items.indexOf(this._dragItem) : -1;
        const from = own >= 0 ? -1 : AppFavorites.getAppFavorites().getFavorites().indexOf(app);
        const open = this._dropIndex ?? (own >= 0 ? own : null);
        this._setDropIndex(dropIndex(this._restNoDrop.centers, this._geom.slot, along, open, this._bounds[0], from));
        return this._dropIndex === null ? DND.DragMotionResult.NO_DROP : DND.DragMotionResult.MOVE_DROP;
    }

    _acceptDrop(source) {
        const app = source?.app;
        if (!(app instanceof Shell.App) || this._dropIndex === null)
            return false;
        // Shrinking icons are no favorites anymore.
        const pos = this._dropIndex - this._items.slice(0, this._dropIndex).filter(item => item.leaving).length;
        this.endDrag();
        const favorites = AppFavorites.getAppFavorites();
        const from = favorites.getFavorites().indexOf(app);
        // moveFavoriteToPos counts with the app already taken out.
        if (from >= 0 && (pos === from || pos === from + 1))
            return true;
        if (from >= 0)
            favorites.moveFavoriteToPos(app.get_id(), pos > from ? pos - 1 : pos);
        else
            favorites.addFavoriteAtPos(app.get_id(), pos);
        return true;
    }

    _ownsPreviews() {
        const anchor = this._previews.anchor;
        return Boolean(anchor) && this._bar.contains(anchor);
    }

    _menuOpen() {
        return Boolean(this._dockMenu?.isOpen || this._items.some(item => item.menu?.isOpen) ||
            (this._boxes.length && Main.panel.menuManager.activeMenu) ||
            this._grabSource());
    }

    // ArcMenu has its own menu manager, its grab still names the button in the bar.
    _grabSource() {
        const source = global.stage.get_grab_actor()?._delegate?.sourceActor;
        return source && this._bar.contains(source) ? source : null;
    }

    // grow: px on the screen side, to catch windows that only touch the bar.
    _windowsOverlap(grow = 0) {
        const [along, length, across, thick] = this._barAxes();
        const [x, y] = this._xy(along, this._edgeFirst ? across : across - grow);
        const [width, height] = this._xy(length, thick + grow);
        const rect = new Mtk.Rectangle({x, y, width, height});
        // Skip-taskbar windows are desktop icons and docks.
        return global.workspace_manager.get_active_workspace().list_windows().some(win =>
            win.showing_on_its_workspace() && !win.is_skip_taskbar() && win.get_frame_rect().overlap(rect));
    }

    _shownOpacity() {
        return this._touched ? Math.max(this._geom.opacity, 0.95) : this._geom.opacity;
    }

    _updateOpacity() {
        this._touched = this._settings.get_boolean('dynamic-opacity') && this._windowsOverlap(4 * this._scale);
        const target = Math.round(255 * this._shownOpacity());
        if (target === this._bgOpacity)
            return;
        this._bgOpacity = target;
        this._bg.ease({opacity: target, duration: 250, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this._paintShell()});
        this._inkBar(target / 255);
        if (this._dressed)
            Main.panel.set_style(`${this._panelCss}${target / 255});`);
    }

    // Text dark on a light color that shows, light on any other of ours. Themes may write either.
    _inkBar(alpha) {
        const ink = this._light && alpha >= 0.5;
        for (const actor of this._dressed ? [this._bar, Main.panel] : [this._bar]) {
            const bare = this._clear && actor === this._bar;
            setClass(actor, 'silver-dock-ink', ink && !bare);
            setClass(actor, 'silver-dock-bright', bare || !this._themed && !ink);
        }
    }

    _shouldHide() {
        const focus = global.stage.key_focus;
        // With a barrier up, the pointer on the 1 px strip needs to push first.
        const hover = this._bar.hover && !(this._hidden && this._barrier);
        return this._settings.get_boolean('autohide') && !hover && !this._dragging && !this._menuOpen() &&
            !this._ext.tray?.openIn(this._bar) && !this._ownsPreviews() && !this._revealTimer && !(focus && this._bar.contains(focus)) &&
            !Main.overview.visible && this._windowsOverlap();
    }

    _updateAutohide() {
        if (!this._shouldHide()) {
            this._stop('_hideTimer');
            this._slide(false);
            return;
        }
        if (this._hidden || this._hideTimer)
            return;
        this._start('_hideTimer', HIDE_DELAY, () => {
            if (this._shouldHide())
                this._slide(true);
        });
    }

    _syncHover() {
        this._reach.visible = this._bar.hover;
        if (!this._bar.hover)
            this._hoverButton(null);
        this._updateAutohide();
    }

    _slide(hidden) {
        if (this._hidden === hidden)
            return;
        this._hidden = hidden;
        if (hidden) {
            this._hideLabel();
            if (this._ownsPreviews())
                this._previews.hide();
            this._removeBarrier();
            this._updateBarrier(true);
        }
        const spring = !hidden && this._settings.get_boolean('springy');
        const params = !hidden && this._grabSource() ? {duration: 0} : spring
            ? {duration: SLIDE_TIME * 1.75, mode: Clutter.AnimationMode.EASE_OUT_BACK}
            : {duration: SLIDE_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD};
        const out = -this._dir;
        const [, , , thick] = this._barAxes();
        const shadow = this._settings.get_boolean('shadow') ? SHADOW * this._scale : 0;
        const target = hidden ? out * (thick + shadow) : 0;
        if (!hidden)
            this._bar[this._across] = this._bg[this._across];
        this._bar.ease({...params, [this._across]: target, onComplete: () => {
            // A 1 px strip stays on screen and catches the pointer.
            if (hidden)
                this._bar[this._across] = out * (thick - 1);
            this._syncHover();
            if (!hidden) {
                this._easeAmount();
                this._animate();
                const item = this._items.find(({button}) => button.hover);
                if (item)
                    this._hoverItem(item);
            }
            // Otherwise ArcMenu's hotkey opens the menu off its button on a hidden bar.
            if (!hidden && this._grabSource())
                global.stage.get_grab_actor().queue_relayout();
        }});
        for (const actor of [this._bg, this._blur].filter(Boolean))
            actor.ease({...params, [this._across]: target});
    }
}
