import {DESIGNS} from '../clockfaces.js';
import {Painter} from '../clockpainter.js';

const base = {size: 200, opacity: 100, font: '', accent: '', shadow: true, sweep: false, still: true, dark: false,
    date: false, dateFormat: 'long', weekday: true, week: false, zone: '', east: false};

for (const design of DESIGNS) {
    for (const seconds of [true, false]) {
        for (const h24 of [true, false]) {
            for (const panel of [true, false]) {
                for (const language of ['de', 'en']) {
                    const fixed = {h: 22, m: 27, s: 44, ms: 0, y: 2026, mo: 12, d: 30};
                    const [w, h] = new Painter({...base, design, seconds, h24, panel, language, fixed}).update();
                    if (Math.abs(Math.max(w, h) - 200) > 1)
                        throw new Error(`${design} is ${w}x${h} instead of 200 (${JSON.stringify({seconds, h24, panel, language})})`);
                }
            }
        }
    }
}

print('clock ok');
