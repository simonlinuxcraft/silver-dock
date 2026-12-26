export function newer(version, than) {
    const [a, b] = [version, than].map(v => (/^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null));
    if (!a || !b)
        return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] ?? 0) !== (b[i] ?? 0))
            return (a[i] ?? 0) > (b[i] ?? 0);
    }
    return false;
}

export function settled(dates, now, days) {
    return dates.every(date => now - Date.parse(date) >= days * 24 * 60 * 60 * 1000);
}

export function plainNotes(markdown) {
    return markdown.replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^#+\s*/gm, '').replace(/^(\s*)[-*+]\s+/gm, '$1• ')
        .replace(/\*\*|__|`/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}
