import Cairo from 'cairo';
import GLib from 'gi://GLib';
import Rsvg from 'gi://Rsvg?version=2.0';

import {F, Face, T, WEIGHTS} from './clockfaces.js';

export const DOCK_TIME = 0.2;
export const DOCK_DATE = 0.26;
const EDGE = 24;
const WIDEST = {h: 22, m: 58, s: 58, ms: 0, y: 2026, mo: 12, d: 30};
const DATA = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), 'clockdata']);

const fonts = new Map();

function font(family, weight) {
    let name = family.split(',')[0].replaceAll("'", '');
    if (!Object.hasOwn(WEIGHTS, name))
        name = 'Barlow';
    const nearest = WEIGHTS[name].reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
    const file = `${name.replaceAll(' ', '')}-${nearest}.json`;
    if (!fonts.has(file)) {
        const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([DATA, 'fonts', file]));
        fonts.set(file, JSON.parse(new TextDecoder().decode(bytes)));
    }
    return fonts.get(file);
}

const glyph = (outlines, char) => outlines[char] ?? outlines[' '];

function textWidth(text, family, weight, size) {
    const outlines = font(family, weight);
    return [...text].reduce((sum, char) => sum + glyph(outlines, char)[0], 0) * size / 1000;
}

function textSvg(t) {
    const outlines = font(t.f, t.b);
    const chars = [...String(t.t)];
    const scale = t.z / 1000;
    const width = textWidth(chars, t.f, t.b, t.z) + t.l * chars.length;
    let x = Number(t.x) - ({middle: width / 2, end: width}[t.a] ?? 0);
    let paths = '';
    for (const char of chars) {
        const [advance, d] = glyph(outlines, char);
        if (d)
            paths += `<path transform="translate(${F(x)} ${t.y}) scale(${scale})" d="${d}"/>`;
        x += advance * scale + t.l;
    }
    return `<g fill="${t.c}" fill-opacity="${t.o}">${paths}</g>`;
}

function pathSvg(p) {
    if (!p.d)
        return '';
    return `<path d="${p.d}" fill="${p.f}" fill-opacity="${p.o}" stroke="${p.s}" stroke-width="${p.w}" ` +
        `stroke-opacity="${p.o}" stroke-linecap="${p.c}" stroke-linejoin="round"${p.t ? ` transform="${p.t}"` : ''}/>`;
}

function resample(source, divisor) {
    const width = Math.max(1, Math.ceil(source.getWidth() / divisor));
    const height = Math.max(1, Math.ceil(source.getHeight() / divisor));
    const target = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
    const cr = new Cairo.Context(target);
    const pattern = new Cairo.SurfacePattern(source);
    pattern.setFilter(Cairo.Filter.BILINEAR);
    cr.scale(1 / divisor, 1 / divisor);
    cr.setSource(pattern);
    cr.paint();
    cr.$dispose();
    return target;
}

function blurred(source, sigma) {
    const steps = Math.max(0, Math.floor(Math.log2(1.8 * sigma)));
    const first = Math.max(1, 1.8 * sigma / 2 ** steps);
    let image = resample(source, first);
    const again = divisor => {
        const next = resample(image, divisor);
        image.finish();
        image = next;
    };
    for (let i = 0; i < steps; i++)
        again(2);
    for (let i = 1; i < steps; i++)
        again(0.5);
    return [image, first * (steps > 0 ? 2 : 1)];
}

function paintShadow(cr, source, dx, dy, sigma, color) {
    const [image, scale] = blurred(source, sigma);
    const pattern = new Cairo.SurfacePattern(image);
    pattern.setFilter(Cairo.Filter.BILINEAR);
    cr.save();
    cr.translate(dx, dy);
    cr.scale(scale, scale);
    cr.setSourceRGBA(...color);
    cr.mask(pattern);
    cr.restore();
    image.finish();
}

function language() {
    const name = GLib.get_language_names()[0];
    return name.startsWith('de') ? 'de' : name.startsWith('en_US') ? 'us' : 'en';
}

export function clockProps(settings, system, {dark = false, still = false} = {}) {
    const get = key => settings.get_value(key).recursiveUnpack();
    const hours = get('hours');
    const accent = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(get('accent'));
    return {
        design: get('design'), size: get('size'), opacity: get('opacity'), font: get('font'), panel: get('panel'),
        accent: accent ? `#${accent.slice(1).map(c => Math.min(255, c).toString(16).padStart(2, '0')).join('')}` : '',
        shadow: get('shadow'), seconds: get('seconds'), sweep: get('sweep') && !still, still, dark,
        h24: hours === 'system' ? system.get_string('clock-format') === '24h' : hours === '24',
        date: get('date'), dateFormat: get('date-format'), weekday: get('weekday'), week: get('week'),
        zone: get('zone'), east: get('east'), language: language(),
    };
}

export class Painter {
    constructor(props) {
        this._layers = new Map();
        this.set(props);
    }

    set(props) {
        this._props = props;
        this._face = new Face(props);
        const {W, H, inset} = new Face({...props, fixed: WIDEST}).scene().art;
        this._unit = props.size / (Math.max(W, H) - 2 * inset);
        this._now = null;
        this._drawn = null;
    }

    update() {
        const {x, art} = this._face.scene();
        const unit = this._unit;
        const em = this._props.size / 16 / unit;
        const layer = (list, svg) => (list ?? []).map(svg).join('');
        const inset = art.inset;
        let [W, H, left] = [art.W - 2 * inset, art.H - 2 * inset, 0];
        let date = '';
        if (x.showDate) {
            const family = x.dateFont;
            const size = (/Condensed|Garamond/.test(family) ? 1.4 : 1.15) * em;
            const top = H + 0.75 * em;
            date = textSvg({...T(x.dateText, art.W / 2, 0, size, x.ink, {f: family}), y: F(inset + top + size * 0.82)});
            left = Math.max(0, (textWidth(x.dateText, family, 500, size) - W) / 2);
            W += 2 * left;
            H = top + size;
        }
        this._now = {W, H, left: left - inset, top: -inset, unit, layers: [layer(art.back, pathSvg), layer(art.texts, textSvg), layer(art.top, pathSvg), date]};
        this.edge = EDGE * unit;
        const drawn = JSON.stringify(this._now);
        this.changed = drawn !== this._drawn;
        this._drawn = drawn;
        return [Math.ceil(W * unit), Math.ceil(H * unit)];
    }

    _layer(name, content, density) {
        const {W, H, unit} = this._now;
        const scale = unit * density;
        const width = Math.ceil((W + 2 * EDGE) * scale);
        const height = Math.ceil((H + 2 * EDGE) * scale);
        const key = `${width}x${height}|${content}`;
        const old = this._layers.get(name);
        if (old?.key === key)
            return old.surface;
        const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
        const cr = new Cairo.Context(surface);
        try {
            this._svg(cr, width, height, content);
        } finally {
            cr.$dispose();
        }
        old?.surface.finish();
        this._layers.set(name, {key, surface});
        return surface;
    }

    _svg(cr, width, height, content) {
        const {W, H, left, top} = this._now;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
            `viewBox="${F(-EDGE - left)} ${F(-EDGE - top)} ${F(W + 2 * EDGE)} ${F(H + 2 * EDGE)}" preserveAspectRatio="xMinYMin meet">` +
            `${content}</svg>`;
        Rsvg.Handle.new_from_data(new TextEncoder().encode(svg))
            .render_document(cr, new Rsvg.Rectangle({x: 0, y: 0, width, height}));
    }

    paint(cr, density = 1) {
        const now = this._now;
        if (!now)
            return;
        const layers = now.layers.map((content, i) => content && this._layer(i, content, density)).filter(Boolean);
        cr.save();
        cr.scale(1 / density, 1 / density);
        if (this._props.shadow && layers.length)
            this._castShadow(cr, layers, density);
        for (const surface of layers) {
            cr.setSourceSurface(surface, 0, 0);
            cr.paint();
        }
        cr.restore();
    }

    _castShadow(cr, layers, density) {
        const [width, height] = [layers[0].getWidth(), layers[0].getHeight()].map(size => Math.ceil(size / 4));
        const shape = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
        const shapeCr = new Cairo.Context(shape);
        shapeCr.scale(0.25, 0.25);
        for (const surface of layers) {
            const pattern = new Cairo.SurfacePattern(surface);
            pattern.setFilter(Cairo.Filter.BILINEAR);
            shapeCr.setSource(pattern);
            shapeCr.paint();
        }
        shapeCr.$dispose();
        const em = this._props.size / 16 * density;
        cr.save();
        cr.scale(4, 4);
        paintShadow(cr, shape, 0, em / 16, em / 8, [0, 0, 0, 0.35]);
        cr.restore();
        shape.finish();
    }

    clear() {
        for (const {surface} of this._layers.values())
            surface.finish();
        this._layers.clear();
    }
}
