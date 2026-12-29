import type { DailyBucket } from './data';


function clean(value?: string) {
    return (value || '').replace(/\u200B/g, '').replace(/<br\s*\/?>/gi, '\n').trim();
}

export function treeEvents(days: DailyBucket[]) {
    const seen = new Set<string>();
    return days.flatMap(day => (day.history ?? []).flatMap(item => {
        const key = JSON.stringify([item.record, item.filePath]);
        if (seen.has(key)) return [];
        seen.add(key);
        const diff = clean(item.diff);
        const comment = clean(item.comment) || clean(item.note);
        return diff || comment ? [{ diff, comment, day, item }] : [];
    }));
}

export function renderTree(container: HTMLElement, days: DailyBucket[], label: (day: DailyBucket) => string) {
    const body = container.createDiv('wf-tree').createDiv('wf-tree-body');
    const events = treeEvents(days).reverse();
    const files = [...new Set(events.map(e => e.item.filePath))];
    const spacing = Math.min(18, 108 / Math.max(1, files.length));
    body.style.setProperty('--tracks', Math.ceil(files.length * spacing + 20) + 'px');
    const positions = new Map(files.map((path, i) => [path, 8 + i * spacing + 'px']));
    const tracks = new Map<string, { start: number; end: number; color: string }>();
    let last = '';
    for (const { day, diff, comment, item } of events) {
        const row = body.createDiv('wf-tree-row');
        const period = label(day);
        row.style.setProperty('--lane', item.color);
        row.style.setProperty('--track', positions.get(item.filePath)!);
        const index = body.childElementCount;
        const track = tracks.get(item.filePath);
        if (track) track.end = index;
        else tracks.set(item.filePath, { start: index, end: index, color: item.color });
        row.style.gridRow = String(index);
        const date = row.createEl('time', { text: last === period ? '' : period });
        date.setAttribute('aria-label', day.dateKey);
        last = period;
        row.createDiv('wf-tree-branch').createSpan();
        const pill = row.createDiv('wf-tree-pill');
        pill.createEl('b', { text: item.fileName });
        pill.setAttribute('aria-label', item.filePath);
        const bodyText = pill.createDiv('wf-tree-text');
        if (diff) bodyText.createDiv({ text: diff });
        if (comment) bodyText.createDiv({ cls: 'wf-tree-comment', text: comment });
    }
    for (const [path, track] of tracks) {
        const rail = body.createDiv('wf-tree-rail');
        rail.style.gridRow = track.start + ' / ' + (track.end + 1);
        rail.style.marginLeft = positions.get(path)!;
        rail.style.backgroundColor = track.color;
        rail.style.width = Math.max(2, Math.min(9, spacing * 0.65)) + 'px';
    }
}
