// gjs -m test/version-test.js
import {newer, plainNotes, settled} from '../version.js';

const check = (ok, msg) => {
    if (!ok)
        throw new Error(msg);
};

for (const [a, b] of [['1.9', '1.8.1'], ['1.10', '1.9'], ['2.0', '1.99.9'], ['1.8.1', '1.8']])
    check(newer(a, b) && !newer(b, a), `${a} not newer than ${b}`);
check(!newer('1.8', '1.8.0') && !newer('1.8.0', '1.8'), '1.8 and 1.8.0 not the same');
check(!newer('2.0-beta', '1.8') && !newer(undefined, '1.8'), 'odd tag taken as an update');
check(plainNotes('## New\r\n\r\n- **Bold** [link](https://x.y)\n* `code`\n\n\n\nEnd') === 'New\n\n• Bold link\n• code\n\nEnd',
    'notes not cleaned');
const now = Date.parse('2026-01-10T00:00:00Z');
check(settled(['2026-01-07T00:00:00Z', '2026-01-02T00:00:00Z'], now, 3), 'three days old not settled');
check(!settled(['2026-01-02T00:00:00Z', '2026-01-08T00:00:00Z'], now, 3), 'ZIP replaced later taken as settled');
check(!settled([undefined], now, 3), 'missing date taken as settled');
print('version ok');
