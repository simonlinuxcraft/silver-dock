const F = v => (Math.round(v * 100) / 100).toString();
const TAU = 2 * Math.PI;
const two = n => String(n).padStart(2, '0');
const at = (f, r, x = 100, y = 100) => [x + r * Math.sin(f * TAU), y - r * Math.cos(f * TAU)];
const seq = (n, fn) => [...Array(n)].map((_, i) => fn(i));
const dot = (x, y, r) =>
    `M${F(x - r)} ${F(y)} a${F(r)} ${F(r)} 0 1 1 ${F(2 * r)} 0 a${F(r)} ${F(r)} 0 1 1 ${F(-2 * r)} 0 Z `;
const box = (x, y, w, h, r = 0) =>
    `M${F(x + r)} ${F(y)} h${F(w - 2 * r)} a${r} ${r} 0 0 1 ${r} ${r} v${F(h - 2 * r)} a${r} ${r} 0 0 1 ${-r} ${r} h${F(
        2 * r - w
    )} a${r} ${r} 0 0 1 ${-r} ${-r} v${F(2 * r - h)} a${r} ${r} 0 0 1 ${r} ${-r} Z `;
const line = (f, a, b, x = 100, y = 100) => {
    const [p, q] = at(f, a, x, y),
        [s, t] = at(f, b, x, y);
    return `M${F(p)} ${F(q)} L${F(s)} ${F(t)} `;
};
const ticks = (a, b, n, pick = () => true) => seq(n, i => (pick(i) ? line(i / n, a, b) : '')).join('');
const dots = (r, n, q, pick = () => true) => seq(n, i => (pick(i) ? dot(...at(i / n, r), q) : '')).join('');
const arc = (r, f, from = 0) => {
    const g = Math.min(Math.max(f, 0.0005), 0.9995),
        [a, b] = at(from, r),
        [x, y] = at(from + g, r);
    return `M${F(a)} ${F(b)} A${r} ${r} 0 ${g > 0.5 ? 1 : 0} 1 ${F(x)} ${F(y)}`;
};
const mix = (a, b, t) =>
    '#' +
    [1, 3, 5]
        .map(i =>
            Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
                .toString(16)
                .padStart(2, '0')
        )
        .join('');
const lum = c =>
    [1, 3, 5].reduce((a, i, k) => {
        const v = parseInt(c.slice(i, i + 2), 16) / 255;
        return a + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][k];
    }, 0);
const contrast = (a, b) => {
    const p = lum(a),
        q = lum(b);
    return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
};
const visible = (c, bg, min) => {
    const to = lum(bg) > 0.3 ? '#000000' : '#ffffff';
    let v = c;
    for (let t = 0; t <= 1 && contrast((v = mix(c, to, t)), bg) < min; t += 0.04);
    return v;
};
const P = (d, f, o = {}) => ({d, f, s: 'none', w: 0, o: 1, t: '', c: 'butt', ...o});
const L = (d, s, w, o = {}) => P(d, 'none', {s, w, ...o});
const COND = "'Barlow Condensed', sans-serif",
    BAR = 'Barlow, sans-serif',
    INTER = 'Inter, sans-serif',
    UBUNTU = 'Ubuntu, sans-serif',
    MONO = 'JetBrains Mono',
    ROMAN = "'Cormorant Garamond', serif",
    ROUND = 'Round, sans-serif';
const RISE = {[ROMAN]: 0.315};
const T = (t, x, y, z, c, o = {}) => {
    const f = o.f || BAR;
    return {
        t,
        x: F(x),
        y: F(y + z * (f.startsWith(MONO) ? 0.365 : (RISE[f] ?? 0.352))),
        z,
        c,
        f,
        b: o.b || 500,
        o: o.o ?? 1,
        a: o.a || 'middle',
        l: o.l || 0,
    };
};
const digits = (str, x, y, z, step, c, o = {}) => [...str].map((t, i) => T(t, x + step * (i + 0.5), y, z, c, o));
const turned = (list, deg) => list.map(p => ({...p, t: `rotate(${F(deg)} 100 100)`}));
const second = (x, f, c, tip = 16, tail = 124, w = 1.3) =>
    x.secs
        ? turned(
              [P(`M${100 - w / 2} ${tip} h${w} V100 l${w * 0.6} ${tail - 100} h${-w * 2.2} L${100 - w / 2} 100 Z`, c)],
              f * 360
          )
        : [];
const rest = i => i % 5 !== 0;
const GRAPHITE = '#1c1d21',
    SILVER = '#d6dae2';
const surface = x => (x.dark ? '#f0f2f0' : GRAPHITE);
const edge = (x, X, Y, W, H, r) => L(box(X + 0.6, Y + 0.6, W - 1.2, H - 1.2, r - 0.6), x.dark ? '#8d929c' : SILVER, 1.2, {o: 0.35 * x.op});
const backing = (x, W, H) =>
    x.panel ? [P(box(0, 0, W, H, 20), surface(x), {o: x.op * 0.8}), edge(x, 0, 0, W, H, 20)] : [];
const pointers = (x, c, [w, hour], [v, minute], back = 0) => [
    ...turned([P(box(100 - w / 2, 100 - hour, w, hour + back + w / 2, w / 2), c)], x.ha),
    ...turned([P(box(100 - v / 2, 100 - minute, v, minute + back + v / 2, v / 2), c)], x.ma),
];
const centered = (x, y, z, c) => {
    const s = z * 0.58,
        gap = z * 0.3,
        left = 100 - ((x.H.length + 2) * s + gap) / 2,
        o = {b: 500};
    return [
        ...digits(x.H, left, y, z, s, c, o),
        T(':', left + x.H.length * s + gap / 2, y - z * 0.06, z, c, {...o, o: 0.6}),
        ...digits(x.M, left + x.H.length * s + gap, y, z, s, c, o),
        ...(x.ampm ? [T(x.ampm, 100, y + z * 0.8, z * 0.38, c, {b: 500, o: 0.65})] : []),
    ];
};

const numerals = (r, z, c, o = {}, label = i => i || 12) => seq(12, i => T(label(i), ...at(i / 12, r), z, c, o));

const ANALOG = {
    flat: x => {
        const c = x.fg('#f2f4f4');
        return {
            back: [P(dot(100, 100, 97), '#25344a', {o: x.op})],
            texts: numerals(77, 21, c, {b: 600}),
            top: [
                ...turned([P(box(94, 56, 12, 50, 6), x.accent)], x.ha),
                ...turned([P(box(96.5, 38, 7, 65.5, 3.5), c)], x.ma),
                ...(x.secs ? [P(dot(...at(x.sf, 91), 3), x.accent)] : []),
            ],
        };
    },
    paper: x => {
        const c = x.fg('#1b1e20');
        return {
            back: [
                P(dot(100, 100, 97), '#f4f5f3', {o: x.op}),
                L(ticks(88, 91, 60, rest), c, 0.8, {o: 0.4}),
                L(ticks(86, 91, 12), c, 1.6, {o: 0.8}),
                L(box(87, 128, 26, 20, 4), c, 1, {o: 0.35}),
            ],
            texts: [...numerals(73, 20, c, {f: INTER, b: 300}), T(x.n.d, 100, 138, 14, x.accent, {f: INTER})],
            top: [
                ...pointers(x, c, [5, 44], [3.4, 66], 12),
                ...second(x, x.sf, x.accent, 16, 120, 1.2),
                P(dot(100, 100, 4), x.accent),
            ],
        };
    },
    square: x => {
        const spots = [[100, 31], [139, 33], [167, 61], [169, 100], [167, 139], [139, 167]],
            spot = i => (i < 6 ? spots[i] : spots[i - 6].map(v => 200 - v)),
            now = x.n.h % 12,
            [X, Y] = spot(now);
        return {
            back: [
                P(box(4, 4, 192, 192, 46), surface(x), {o: x.op}),
                edge(x, 4, 4, 192, 192, 46),
                P(box(X - 17, Y - 17, 34, 34, 11), x.ink, {o: 0.16}),
                P(box(X - 5, Y + 11, 10, 2.6, 1.3), x.accent),
            ],
            texts: seq(12, i =>
                T(i || 12, spot(i)[0], spot(i)[1] - (i === now ? 2 : 0), 19, x.ink, {b: 600, o: i === now ? 1 : 0.55})
            ),
            top: [
                ...pointers(x, x.ink, [8, 32], [5, 46]),
                ...second(x, x.sf, x.accent, 50, 114, 1.4),
                P(dot(100, 100, 3.6), x.accent),
            ],
        };
    },
    roman: x => {
        const c = x.fg('#1f1d1b'),
            g = x.fg('#b3935a');
        const names = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
        return {
            back: [
                P(dot(100, 100, 97), '#f6f2e8', {o: x.op}),
                L(dot(100, 100, 95), g, 4),
                L(dot(100, 100, 55.5), g, 0.8, {o: 0.7}),
                L(ticks(85, 89, 60, rest), g, 0.9),
                L(ticks(84, 89, 12), g, 2.2),
            ],
            texts: numerals(69, 21, c, {b: 600, f: ROMAN}, i => names[i]),
            top: [
                ...turned([P('M100 50 L103.6 88 L101.4 112 H98.6 L96.4 88 Z', c)], x.ha),
                ...turned([P('M100 20 L102.6 86 L101 115 H99 L97.4 86 Z', c)], x.ma),
                ...second(x, x.sf, x.accent, 17, 118, 0.9),
                P(dot(100, 100, 4), g),
            ],
        };
    },
    seventies: x => {
        const c = x.fg('#fdf1d8');
        const band = (r, color) => P(dot(100, 100, r), color, {o: x.op});
        return {
            back: [
                band(97, '#5a2a16'),
                band(60, '#a23f1b'),
                band(49, x.accent),
                band(38, '#f0b23e'),
                band(27, '#fbe6b4'),
            ],
            texts: seq(12, i => T(i || 12, ...at(i / 12, 78), 22, c, {f: ROUND, b: 400})),
            top: [
                ...pointers(x, x.fg('#2c1007'), [10, 42], [7, 64], 6),
                ...second(x, x.sf, c, 34, 118, 1.6),
                P(dot(100, 100, 5), c),
            ],
        };
    },
    deco: x => {
        const g = x.fg('#d9b56d');
        const blade = (tip, w) => P(`M100 ${tip} L${100 + w} 80 L100 112 L${100 - w} 80 Z`, g);
        return {
            back: [
                P(dot(100, 100, 97), '#12302c', {o: x.op}),
                L(dot(100, 100, 92) + dot(100, 100, 88), g, 1.2),
                L(seq(48, i => (i % 4 ? line(i / 48, i % 2 ? 50 : 42, 58) : '')).join(''), g, 1.2, {o: 0.7}),
                L(ticks(34, 58, 12), g, 1.8, {o: 0.9}),
            ],
            texts: numerals(73, 25, g, {f: COND, b: 600}),
            top: [
                ...turned([blade(56, 6)], x.ha),
                ...turned([blade(30, 4)], x.ma),
                ...second(x, x.sf, x.accent, 20, 116, 1),
                P(dot(100, 100, 3), x.accent),
            ],
        };
    },
    aurora: x => {
        const c = x.fg('#e6ebf2'),
            now = x.n.h % 12 || 12;
        return {
            back: [
                P(dot(100, 100, 97), '#1b222c', {o: x.op}),
                ...seq(12, i =>
                    L(arc(86, 0.055, i / 12 + 0.014), i < now ? mix(x.accent, '#8f9cff', i / 11) : c, 7, {
                        c: 'round',
                        o: i < now ? 1 : 0.12,
                    })
                ),
            ],
            texts: numerals(67, 18, c, {f: UBUNTU, b: 500}),
            top: [
                ...pointers(x, c, [7, 36], [5, 54]),
                ...second(x, x.sf, x.accent, 46, 116, 1.4),
                P(dot(100, 100, 5), x.accent),
            ],
        };
    },
    wedge: x => {
        const c = x.fg('#1b1e20');
        return {
            back: [P(dot(100, 100, 97), '#f4f5f3', {o: x.op}), L(ticks(88, 92, 60, rest), c, 1, {o: 0.4}), L(ticks(86, 92, 12), c, 2.2)],
            texts: numerals(74, 14, c, {f: INTER, b: 500}, i => i * 5),
            top: [
                P(`${arc(61, x.mf)} L100 100 Z`, x.accent),
                ...turned([P(box(96, 62, 8, 42, 4), c)], x.ha),
                P(dot(100, 100, 12), c),
                ...(x.secs ? [P(dot(...at(x.sf, 89), 3.4), x.accent)] : []),
            ],
        };
    },
    outline: x => ({
        back: [
            L(ticks(67, 71, 60, rest), x.ink, 1, {o: 0.4, c: 'round'}),
            L(ticks(63, 71, 12), x.accent, 2.6, {c: 'round'}),
        ],
        texts: numerals(86, 21, x.ink, {f: BAR, b: 500}),
        top: [
            ...pointers(x, x.ink, [6.4, 38], [4.6, 57]),
            ...second(x, x.sf, x.accent, 32, 116, 1.1),
            P(dot(100, 100, 4.6), x.ink),
            P(dot(100, 100, 2), x.accent),
        ],
    }),
    rings: x => ({
        back: [
            L(dot(100, 100, 90), x.ink, 8, {o: 0.16}),
            L(dot(100, 100, 76), x.ink, 8, {o: 0.16}),
            ...(x.secs ? [L(dot(100, 100, 65), x.ink, 3, {o: 0.16})] : []),
        ],
        texts: centered(x, 100, 34, x.ink),
        top: [
            L(arc(90, x.mf), x.accent, 8, {c: 'round'}),
            L(arc(76, x.hf), x.ink, 8, {c: 'round'}),
            ...(x.secs ? [L(arc(65, x.sf), x.accent, 3, {c: 'round'})] : []),
        ],
    }),
    orbit: x => ({
        back: [
            L(dot(100, 100, 84), x.ink, 1.6, {o: 0.35}),
            L(dot(100, 100, 46), x.ink, 1.6, {o: 0.35}),
            P(dot(100, 100, 3), x.ink, {o: 0.6}),
            ...(x.secs ? [P(dot(...at(x.sf, 84), 3), x.accent)] : []),
            P(dot(...at(x.hf, 46), 18), x.accent),
            P(dot(...at(x.mf, 84), 15), x.ink),
        ],
        texts: [
            T(x.H, ...at(x.hf, 46), 21, x.onAccent, {b: 600}),
            T(x.M, ...at(x.mf, 84), 17, x.dark ? '#f2f4f4' : '#17191a', {b: 600}),
        ],
    }),
};

const SEG = {
    a: 'M9 4 L13 0 H43 L47 4 L43 8 H13 Z ',
    g: 'M9 50 L13 46 H43 L47 50 L43 54 H13 Z ',
    d: 'M9 96 L13 92 H43 L47 96 L43 100 H13 Z ',
    f: 'M7 6 L11 10 V44 L7 48 L3 44 V10 Z ',
    b: 'M49 6 L53 10 V44 L49 48 L45 44 V10 Z ',
    e: 'M7 52 L11 56 V90 L7 94 L3 90 V56 Z ',
    c: 'M49 52 L53 56 V90 L49 94 L45 90 V56 Z ',
};
const DIGIT = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const GLYPH = {
    0: '01110 10001 10001 10001 10001 10001 01110',
    1: '00100 01100 00100 00100 00100 00100 01110',
    2: '01110 10001 00001 00110 01000 10000 11111',
    3: '11110 00001 00001 01110 00001 00001 11110',
    4: '00010 00110 01010 10010 11111 00010 00010',
    5: '11111 10000 11110 00001 00001 10001 01110',
    6: '00110 01000 10000 11110 10001 10001 01110',
    7: '11111 00001 00010 00100 01000 01000 01000',
    8: '01110 10001 10001 01110 10001 10001 01110',
    9: '01110 10001 10001 01111 00001 00010 01100',
    ':': '0 0 1 0 1 0 0',
};

const DIGITAL = {
    plain: x => {
        const z = 78,
            s = 44,
            n = x.H.length,
            pad = x.panel ? 16 : 0,
            side = x.secs || x.ampm ? 34 : 0,
            w = (n + 2) * s + 6,
            W = w + side + pad * 2,
            y = pad + 28,
            H = 65 + pad * 2,
            l = W - pad * 2,
            f = x.secs ? x.sf : x.mf,
            m = pad + n * s + 6;
        return {
            W,
            H,
            back: [
                ...backing(x, W, H),
                P(box(pad, pad + 63, l, 1.6, 0.8), x.ink, {o: 0.2}),
                P(box(pad, pad + 62.6, Math.max(2.4, l * f), 2.4, 1.2), x.accent),
            ],
            texts: [
                ...digits(x.H, pad, y, z, s, x.ink, {f: x.font, b: 700}),
                ...digits(x.M, m, y, z, s, x.ink, {f: x.font, b: 300}),
                ...(x.secs ? digits(x.S, W - pad - 32, y - 17.5, 25, 15, x.accent, {f: x.font, b: 500}) : []),
                ...(x.ampm ? [T(x.ampm, W - pad - 17, y + 18, 15, x.ink, {b: 500, o: 0.7})] : []),
            ],
        };
    },
    pill: x => {
        const o = {f: x.font, b: 600},
            e = 76 + 58,
            W = e + (x.secs ? 40 : 0) + (x.ampm ? 32 : 0) + 22;
        return {
            W,
            H: 72,
            back: [P(box(0, 0, W, 72, 36), surface(x), {o: x.op}), edge(x, 0, 0, W, 72, 36), P(dot(36, 36, 29), x.accent)],
            texts: [
                ...digits(x.H, 36 - x.H.length * 11.5, 36, 38, 23, x.onAccent, o),
                ...digits(x.M, 76, 36, 48, 29, x.ink, {...o, b: 300}),
                ...(x.secs ? digits(x.S, e + 8, 43, 24, 14, x.ink, {...o, b: 500, o: 0.55}) : []),
                ...(x.ampm ? [T(x.ampm, W - 34, 46, 14, x.ink, {...o, o: 0.55})] : []),
            ],
        };
    },
    tiles: x => {
        const list = [x.H, x.M, ...(x.secs ? [x.S] : [])],
            W = list.length * 74 + 14,
            last = list.length - 1;
        return {
            W,
            H: 92,
            back: [
                P(box(0, 0, W, 92, 24), surface(x), {o: x.op}),
                edge(x, 0, 0, W, 92, 24),
                P(list.map((_t, i) => box(12 + i * 74, 10, 64, 64, 17)).join(''), x.ink, {o: 0.12}),
                P(list.map((_t, i) => (i < last ? dot(39.5 + i * 74, 82, 2.2) + dot(48.5 + i * 74, 82, 2.2) : '')).join(''), x.ink, {
                    o: 0.5,
                }),
                P(box(34 + last * 74, 79.8, 20, 4.4, 2.2), x.accent),
            ],
            texts: [
                ...list.flatMap((t, i) =>
                    digits(t, 44 + i * 74 - t.length * 12.5, 42, 42, 25, i === last ? x.accent : x.ink, {f: x.font, b: 500})
                ),
                ...(x.ampm ? [T(x.ampm, 44, 66, 10, x.ink, {f: x.font, o: 0.65})] : []),
            ],
        };
    },
    overlay: x => {
        const pad = x.panel ? 16 : 0,
            s = 98,
            w = x.H.length * s,
            W = w + 62 + pad * 2,
            H = 120 + pad * 2,
            o = {f: x.font, b: 700},
            side = [x.secs && x.S, x.ampm].filter(Boolean).join(' ');
        return {
            W,
            H,
            back: backing(x, W, H),
            texts: [
                ...digits(x.H, pad, pad + 60, 172, s, x.ink, {...o, o: 0.26}),
                ...digits(x.M, W - pad - 106, pad + 88.5, 90, 53, x.accent, o),
                ...(side ? [T(side, W - pad - 3, pad + 36, 20, x.ink, {...o, b: 500, a: 'end', o: 0.8})] : []),
            ],
        };
    },
    segment: x => {
        const cells = [];
        let X = 14;
        const put = (text, q, Y) =>
            [...text].forEach(c => {
                cells.push([c, `translate(${F(X)} ${Y}) scale(${q})`]);
                X += 66 * q;
            });
        put(x.H, 0.7, 15);
        const colon = X + 3;
        X += 12;
        put(x.M, 0.7, 15);
        X += 5;
        if (x.secs) put(x.S, 0.36, 49);
        const W = Math.max(X, colon + 105 + (x.ampm ? 34 : 0)) + 11;
        return {
            W,
            H: 100,
            back: [
                P(box(0, 0, W, 100, 18), surface(x), {o: x.op}),
                edge(x, 0, 0, W, 100, 18),
                ...cells.map(([, t]) => P(Object.values(SEG).join(''), x.ink, {t, o: 0.07})),
                ...cells.map(([c, t]) => P([...DIGIT[c]].map(k => SEG[k]).join(''), x.accent, {t})),
                P(box(colon - 3, 34, 6, 6, 1.5) + box(colon - 3, 60, 6, 6, 1.5), x.accent),
            ],
            texts: x.ampm ? [T(x.ampm, W - 26, 26, 14, x.accent, {b: 600})] : [],
        };
    },
    matrix: x => {
        const u = 8.4,
            pad = x.panel ? 16 : 0,
            lit = [[], []],
            off = [];
        let cols = 0;
        [...`${x.H}:${x.M}`].forEach(c => {
            const rows = GLYPH[c].split(' ');
            rows.forEach((row, j) =>
                [...row].forEach((v, i) => {
                    const spot = dot(pad + (cols + i + 0.5) * u, pad + (j + 0.5) * u, 3.3);
                    if (v === '1') lit[c === ':' ? 1 : 0].push(spot);
                    else if (c !== ':') off.push(spot);
                })
            );
            cols += rows[0].length + 1;
        });
        cols--;
        const now = Math.round((x.n.s / 59) * (cols - 1)),
            row = i => dot(pad + (i + 0.5) * u, pad + 8.7 * u, 2);
        return {
            W: cols * u + pad * 2,
            H: (x.secs || x.ampm ? 8.95 : 7) * u + pad * 2 + (x.ampm ? 16 : 0),
            back: [
                ...backing(x, cols * u + pad * 2, (x.secs || x.ampm ? 8.95 : 7) * u + pad * 2 + (x.ampm ? 16 : 0)),
                P(off.join(''), x.ink, {o: 0.12}),
                P(lit[0].join(''), x.ink),
                P(lit[1].join(''), x.accent),
                ...(x.secs
                    ? [
                          P(seq(cols, i => (i > now ? row(i) : '')).join(''), x.ink, {o: 0.2}),
                          P(seq(now + 1, row).join(''), x.accent),
                      ]
                    : []),
            ],
            texts: x.ampm ? [T(x.ampm, pad + (cols * u) / 2, pad + 10.4 * u, 14, x.ink, {b: 600, o: 0.65})] : [],
        };
    },
    ruler: x => {
        const W = 250,
            step = 66,
            now = x.n.h + x.n.m / 60 + x.n.s / 3600,
            time = `${x.H}:${x.M}${x.secs ? `:${x.S}` : ''}${x.ampm ? ` ${x.ampm}` : ''}`;
        const marks = seq(31, i => Math.floor(now) * 6 - 12 + i)
            .map(k => [k, W / 2 + (k / 6 - now) * step])
            .filter(([, X]) => X > 12 && X < W - 12);
        const fade = X => F(1 - 0.8 * Math.abs(X / W - 0.5) * 2);
        const hour = k => (((k / 6) % 24) + 24) % 24;
        return {
            W,
            H: 104,
            back: [
                P(box(0, 0, W, 104, 22), surface(x), {o: x.op}),
                edge(x, 0, 0, W, 104, 22),
                ...marks.map(([k, X]) => P(box(X - 1, 48, 2, k % 6 ? (k % 3 ? 9 : 14) : 22, 1), x.ink, {o: fade(X)})),
                P(box(W / 2 - 1.8, 42, 3.6, 34, 1.8), x.accent),
            ],
            texts: [
                T(time, W / 2, 24, 26, x.accent, {b: 600}),
                ...marks
                    .filter(([k]) => k % 6 === 0)
                    .map(([k, X]) => T(x.h24 ? two(hour(k)) : hour(k) % 12 || 12, X, 87, 18, x.ink, {b: 500, o: fade(X)})),
            ],
        };
    },
    serif: x => {
        const z = 104,
            s = 50,
            n = x.H.length,
            pad = x.panel ? 18 : 0,
            m = pad + n * s + 24,
            W = m + 2 * s + pad,
            H = 107.4 + pad * 2 + (x.secs || x.ampm ? 22 : 0),
            y = pad + 42,
            o = {f: ROMAN, b: 600},
            below = [x.secs && x.S, x.ampm].filter(Boolean).join(' ');
        return {
            W,
            H,
            back: [
                ...backing(x, W, H),
                P(box(pad, pad, W - 2 * pad, 1.4) + box(pad, pad + 106, W - 2 * pad, 1.4), x.ink, {o: 0.5}),
                P(dot(m - 12, y + 2, 4) + dot(m - 12, y + 29, 4), x.accent),
            ],
            texts: [
                ...digits(x.H, pad, y, z, s, x.ink, o),
                ...digits(x.M, m, y, z, s, x.ink, o),
                ...(below ? [T(below, W / 2, pad + 120, 24, x.ink, {...o, o: 0.75})] : []),
            ],
        };
    },
    stripes: x => {
        const z = 88,
            s = 54,
            n = x.H.length,
            pad = x.panel ? 16 : 0,
            m = pad + n * s + 14,
            W = m + 2 * s + pad,
            H = 101 + pad * 2,
            y = pad + 31,
            l = W - 2 * pad,
            o = {f: ROUND, b: 400},
            side = [x.secs && x.S, x.ampm].filter(Boolean).join(' '),
            w = side ? l - 16 - side.length * 13 : l;
        return {
            W,
            H,
            back: [
                ...backing(x, W, H),
                ...[x.accent, '#ec9a3c', '#f4cf73'].map((color, i) => P(box(pad, pad + 72 + i * 11, w, 7, 3.5), color)),
            ],
            texts: [
                ...digits(x.H, pad, y, z, s, x.ink, o),
                ...digits(x.M, m, y, z, s, x.ink, o),
                ...(side ? [T(side, W - pad, pad + 86.5, 24, x.ink, {...o, a: 'end'})] : []),
            ],
        };
    },
    terminal: x => {
        const c = x.fg('#dfe8e2'),
            t = [two(x.hh), x.M, ...(x.secs ? [x.S] : [])].join(':'),
            s = 25.2,
            W = Math.max(30 + t.length * s + 14 + (x.ampm ? 28 : 0), 176),
            fmt = x.h24 ? (x.secs ? '%T' : '%R') : x.secs ? '%r' : '%I:%M %p',
            o = {f: MONO};
        return {
            W,
            H: 92,
            back: [
                P(box(0, 0, W, 92, 13), FACE.terminal, {o: x.op}),
                L(box(0.5, 0.5, W - 1, 91, 12.5), '#ffffff', 1, {o: 0.14 * x.op}),
                L('M18.5 19 L22.5 23 L18.5 27', x.accent, 2, {c: 'round'}),
                P(box(20 + t.length * s, 42, 3, 34, 1), x.accent),
            ],
            texts: [
                T(`date +${fmt}`, 33, 23, 12.5, c, {...o, a: 'start', o: 0.7}),
                ...digits(t, 15, 59, 42, s, c, o),
                ...(x.ampm ? [T(x.ampm, W - 21, 70, 12.5, x.accent, o)] : []),
            ],
        };
    },
    stack: x => {
        const z = 116,
            s = 51,
            pad = x.panel ? 14 : 0,
            W = 2 * s + (x.ampm ? 36 : x.secs ? 25 : 17) + pad * 2,
            H = 168 + pad * 2,
            bx = pad + 2 * s + 12,
            top = pad,
            h = 166,
            p = x.secs ? x.sf : x.mf,
            o = {f: COND, b: 600};
        return {
            W,
            H,
            back: [
                ...backing(x, W, H),
                P(box(bx, top, 5, h - (x.secs ? 24 : 0), 2.5), x.ink, {o: 0.18}),
                P(
                    box(bx, top + (h - (x.secs ? 24 : 0)) * (1 - p), 5, Math.max(5, (h - (x.secs ? 24 : 0)) * p), 2.5),
                    x.accent
                ),
            ],
            texts: [
                ...digits(x.H, pad + (2 - x.H.length) * s, top + 40, z, s, x.ink, o),
                ...digits(x.M, pad, top + 127, z, s, x.accent, o),
                ...(x.secs ? digits(x.S, bx - 6, top + 158, 20, 9.5, x.ink, o) : []),
                ...(x.ampm ? [T(x.ampm, bx + 16, top + 6, 13, x.ink, {...o, a: 'middle', o: 0.8})] : []),
            ],
        };
    },
    bars: x => {
        const rows = [
                [x.H, x.h24 ? (x.n.h + x.n.m / 60) / 24 : x.hf, x.ink, x.ampm || x.say.units[0]],
                [x.M, x.mf, x.accent, x.say.units[1]],
                ...(x.secs ? [[x.S, x.sf, x.ink, x.say.units[2]]] : []),
            ],
            pad = x.panel ? 14 : 0,
            W = 214 + pad * 2,
            H = rows.length * 41 - 5 + pad * 2,
            back = backing(x, W, H),
            texts = [];
        rows.forEach(([t, f, c, u], i) => {
            const y = pad + i * 41,
                w = 214,
                e = 50 + (w - 50) * f,
                on = c === x.accent ? x.onAccent : x.dark ? '#f2f4f4' : '#17191a';
            back.push(
                P(box(pad, y, w, 36, 11), x.ink, {o: 0.13}),
                P(box(pad, y, e, 36, 11), c, {o: i === 2 ? 0.55 : 1})
            );
            texts.push(T(t, pad + 25, y + 18, 27, on, {b: 600}));
            if (e < w - 42) texts.push(T(u, pad + w - 12, y + 18, 11, x.ink, {a: 'end', b: 500, o: 0.65}));
            else if (x.ampm && !i) texts.push(T(u, pad + e - 12, y + 18, 11, on, {a: 'end', b: 600}));
        });
        return {W, H, back, texts};
    },
    dots: x => {
        const now = x.secs ? x.n.s : x.n.m;
        const mark = pick => seq(60, i => (pick(i) ? dot(...at(i / 60, 90), 2.6) : '')).join('');
        return {
            back: [
                P(mark(i => i > now), x.ink, {o: 0.22}),
                P(mark(i => i < now), x.ink, {o: 0.8}),
                P(dot(...at(now / 60, 90), 4.6), x.accent),
            ],
            texts: centered(x, 100, 48, x.ink),
        };
    },
    words: x => {
        const [a, b] = x.words,
            m = x.n.m % 5,
            z = Math.min(36, 216 / (a.length * 0.535));
        return {
            W: 240,
            H: 134,
            back: [
                ...backing(x, 240, 134),
                P(seq(4, i => (i < m ? dot(103.5 + i * 11, 121, 2.8) : '')).join(''), x.accent),
                P(seq(4, i => (i < m ? '' : dot(103.5 + i * 11, 121, 2.8))).join(''), x.ink, {o: 0.22}),
            ],
            texts: [
                T(x.say.itIs, 120, 18, 22, x.ink, {b: 400, o: 0.65}),
                T(a, 120, 48, z, x.ink, {b: 300}),
                T(b, 120, 87, 50, x.accent, {b: 600}),
            ],
        };
    },
};

const FACE = {
    flat: '#25344a',
    paper: '#f4f5f3',
    roman: '#f6f2e8',
    seventies: '#5a2a16',
    deco: '#12302c',
    aurora: '#1b222c',
    wedge: '#f4f5f3',
    terminal: '#101514',
};
const SILVERED = ['flat', 'paper', 'seventies', 'aurora', 'wedge'];
const INSET = {square: 4, outline: 7, rings: 6, orbit: 1, dots: 5.4};
const DATEFONT = {
    roman: ROMAN,
    deco: COND,
    serif: ROMAN,
    seventies: ROUND,
    stripes: ROUND,
    stack: COND,
    terminal: MONO,
    square: INTER,
};
const ACCENT = {
    overlay: '#f2a93b',
    segment: '#ff5b4a',
    ruler: '#6fb1ff',
    roman: '#a8452c',
    seventies: '#e07b26',
    deco: '#f3e3b8',
    aurora: '#5fd6b4',
    wedge: '#e5484d',
    serif: '#c79a4b',
    stripes: '#d9512c',
    terminal: '#8fbf6a',
    orbit: '#f2a93b',
    rings: '#8fbf6a',
    square: '#f2a93b',
    pill: '#8fbf6a',
    stack: '#f2a93b',
    dots: '#3fa79a',
    words: '#ff8a5c',
};
const FONTED = {
    plain: BAR,
    pill: BAR,
    tiles: INTER,
    overlay: BAR,
};

export const WEIGHTS = {
    Barlow: [300, 400, 500, 600, 700],
    'Barlow Condensed': [600],
    Inter: [300, 500, 700],
    Ubuntu: [300, 500, 700],
    'JetBrains Mono': [300, 500, 700],
    'Cormorant Garamond': [600],
    Round: [400],
};

const WORDS = {
    en: {
        hours: ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'],
        itIs: 'it is',
        units: ['Hr', 'Min', 'Sec'],
        week: 'Week',
        full: h => [h, "o'clock"],
        steps: [
            '',
            'five past',
            'ten past',
            'quarter past',
            'twenty past',
            'twenty-five past',
            'half past',
            'twenty-five to',
            'twenty to',
            'quarter to',
            'ten to',
            'five to',
        ],
        next: 7,
    },
    de: {
        hours: ['zwölf', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf'],
        itIs: 'es ist',
        units: ['Std', 'Min', 'Sek'],
        week: 'KW',
        full: h => [h === 'eins' ? 'ein' : h, 'Uhr'],
        steps: [
            '',
            'fünf nach',
            'zehn nach',
            'Viertel nach',
            'zwanzig nach',
            'fünf vor halb',
            'halb',
            'fünf nach halb',
            'zwanzig vor',
            'Viertel vor',
            'zehn vor',
            'fünf vor',
        ],
        next: 5,
    },
};
export const DESIGNS = [...Object.keys(ANALOG), ...Object.keys(DIGITAL)];
export const isAnalog = id => Object.hasOwn(ANALOG, id);

function words({h, m}, say, east) {
    const step = Math.floor(m / 5);
    const hour = say.hours[h % 12];
    const next = say.hours[(h + 1) % 12];
    if (step === 0) return say.full(hour);
    if (east && say === WORDS.de && (step === 3 || step === 9)) return [step === 3 ? 'viertel' : 'dreiviertel', next];
    return [say.steps[step], step < say.next ? hour : next];
}

function weekNumber(day) {
    const thursday = new Date(day);
    thursday.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
    return Math.ceil(((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

export class Face {
    constructor(props) {
        this.props = props;
        this._say = WORDS[props.language] ?? WORDS.en;
        this._locale = props.design === 'dock' ? undefined : {de: 'de-DE', us: 'en-US'}[props.language] ?? 'en-GB';
        const options = {
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        };
        try {
            this._parts = new Intl.DateTimeFormat('en-GB', {...options, timeZone: props.zone || undefined});
        } catch {
            this._parts = new Intl.DateTimeFormat('en-GB', options);
        }
    }

    _now() {
        if (this.props.fixed) return this.props.fixed;
        const time = new Date();
        const o = {};
        this._parts.formatToParts(time).forEach(({type, value}) => (o[type] = Number(value)));
        return {h: o.hour, m: o.minute, s: o.second, ms: time.getMilliseconds(), y: o.year, mo: o.month, d: o.day};
    }

    _dateText(n, day) {
        const {dateFormat, weekday, week} = this.props;
        const format = options => day.toLocaleDateString(this._locale, {timeZone: 'UTC', ...options});
        const long = format({day: 'numeric', month: 'long'});
        const short = format({day: '2-digit', month: '2-digit', year: 'numeric'});
        const iso = `${n.y}-${two(n.mo)}-${two(n.d)}`;
        const parts = [{short, iso}[dateFormat] ?? long];
        if (weekday) parts.unshift(format({weekday: ['short', 'iso'].includes(dateFormat) ? 'short' : 'long'}));
        return parts.join(', ') + (week ? ` · ${this._say.week} ${weekNumber(day)}` : '');
    }

    texts() {
        const {seconds, h24, date} = this.props;
        const n = this._now();
        const time = [h24 ? two(n.h) : n.h % 12 || 12, two(n.m), ...(seconds ? [two(n.s)] : [])].join(':');
        return {
            time: h24 ? time : `${time} ${n.h < 12 ? 'AM' : 'PM'}`,
            date: date ? this._dateText(n, new Date(Date.UTC(n.y, n.mo - 1, n.d))) : '',
        };
    }

    scene() {
        const p = this.props;
        const id = ANALOG[p.design] || DIGITAL[p.design] ? p.design : 'flat';
        const n = this._now();
        const day = new Date(Date.UTC(n.y, n.mo - 1, n.d));
        const op = p.opacity / 100;
        const low = op < 0.4;
        const ink = p.dark ? '#17191a' : '#f2f4f4';
        const ground = (!low && FACE[id]) || (p.dark ? '#d5dbd6' : '#272d2c');
        const accent = visible(p.accent || ACCENT[id] || '#ff6a3d', ground, lum(ground) > 0.3 ? 1.9 : 2.6);
        const s = n.s + (p.sweep ? n.ms / 1000 : 0);
        const hh = p.h24 ? n.h : n.h % 12 || 12;
        const x = {
            n,
            op,
            ink,
            accent,
            secs: p.seconds,
            h24: p.h24,
            dark: p.dark,
            panel: p.panel,
            font: p.font || FONTED[id] || BAR,
            dateFont: (Object.hasOwn(FONTED, id) && p.font) || FONTED[id] || DATEFONT[id] || BAR,
            onAccent: contrast(accent, '#17191a') > contrast(accent, '#f7f8f8') * 0.8 ? '#17191a' : '#f7f8f8',
            fg: color => (low ? ink : color),
            hh,
            H: p.h24 ? two(hh) : String(hh),
            M: two(n.m),
            S: two(n.s),
            ampm: p.h24 ? '' : n.h < 12 ? 'AM' : 'PM',
            hf: ((n.h % 12) + n.m / 60) / 12,
            mf: (n.m + n.s / 60) / 60,
            sf: s / 60,
            ha: (n.h % 12) * 30 + n.m / 2,
            ma: n.m * 6 + n.s / 10,
            say: this._say,
            words: words(n, this._say, p.east),
            showDate: p.date,
            dateText: p.date ? this._dateText(n, day) : '',
        };
        const art = {W: 200, H: 200, ...(ANALOG[id] || DIGITAL[id])(x)};
        if (SILVERED.includes(id)) art.back.push(L(dot(100, 100, 96.4), SILVER, 1.2, {o: 0.45 * op}));
        art.inset = INSET[id] ?? (isAnalog(id) ? 3 : 0);
        return {id, x, art};
    }
}

export {F, T, FONTED};
