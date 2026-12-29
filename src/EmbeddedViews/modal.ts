import { AbstractInputSuggest, TFile, prepareFuzzySearch, Component, Modal, Notice, setIcon, moment } from 'obsidian';
import type WordflowTrackerPlugin from '../main';
import { WordflowDataSource } from './data';
import { getViewTitle, WordflowEmbeddedViewRenderer } from './renderer';
import { STANDARD_PERIODS, WordflowViewQuery, WordflowViewType, resolveDateRange, wordflowBlock } from './query';

const views: WordflowViewType[] = ['SUMMARY', 'NOTE TREND', 'FISHBONE', 'WEEKDAY PROFILE', 'LEADERBOARD', 'CFD', 'NOTE TREE'];

class NoteSuggest extends AbstractInputSuggest<TFile> {
    protected getSuggestions(input: string): TFile[] {
        const search = prepareFuzzySearch(input);
        return this.app.vault.getMarkdownFiles()
            .map(file => ({ file, match: search(file.path) }))
            .filter(item => !input || item.match)
            .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
            .slice(0, 50).map(item => item.file);
    }

    renderSuggestion(file: TFile, el: HTMLElement) { el.setText(file.path); }
}

export class WordflowModal extends Modal {
    private workspaceScope?: Component;
    private suggest?: NoteSuggest;
    private refresh?: () => void;
    private galleryScope?: Component;
    private source: WordflowDataSource;
    private renderer: WordflowEmbeddedViewRenderer;
    private query: WordflowViewQuery = { view: 'SUMMARY', mode: 'note', periodText: 'Past 7 days', limit: 8 };
    private filter = '';

    constructor(private plugin: WordflowTrackerPlugin) {
        super(plugin.app);
    }

    private t(en: string): string {
        return this.plugin.i18n.t('views.' + en.replace(/\./g, ''));
    }

    private get pins() { return this.plugin.settings.pinnedWordflowViews; }

    onOpen() {
        this.modalEl.addClass('wordflow-dashboard');
        this.setTitle('Wordflow View');
        this.watchWorkspace();
        this.source = this.plugin.viewSource;
        this.renderer = new WordflowEmbeddedViewRenderer(this.plugin);
        this.page(!this.pins.length);
    }

    private watchWorkspace() {
        const workspace = this.plugin.app.workspace;
        const win = this.modalEl.ownerDocument.defaultView!;
        const scope = this.workspaceScope = new Component();
        scope.load();
        const sides = [workspace.leftSplit, workspace.rightSplit];
        const elements = sides.map((side, i) =>
            (side as typeof side & { containerEl?: HTMLElement }).containerEl ??
            workspace.containerEl.querySelector<HTMLElement>(i ? '.mod-right-split' : '.mod-left-split'));
        const resize = () => {
            const [left, right] = sides.map((side, i) =>
                side.collapsed ? 0 : elements[i]?.getBoundingClientRect().width ?? 0);
            this.modalEl.style.width = Math.max(0, win.innerWidth - left - right) + 'px';
            this.modalEl.style.left = (left - right) / 2 + 'px';
        };
        const observer = new ResizeObserver(resize);
        elements.forEach(el => { if (el) observer.observe(el); });
        scope.register(() => observer.disconnect());
        scope.registerDomEvent(win, 'resize', resize);
        scope.registerEvent(this.plugin.viewEvents.on('refresh', () => this.refresh?.()));
        scope.registerEvent(workspace.on('layout-change', resize));
        resize();
    }

    onClose() {
        this.workspaceScope?.unload();
        this.workspaceScope = undefined;
        this.clearPage();
    }

    private clearPage() {
        this.suggest?.close();
        this.suggest = undefined;
        this.refresh = undefined;
        this.galleryScope?.unload();
        this.galleryScope = undefined;
        this.contentEl.empty();
    }

    private page(config: boolean) {
        this.clearPage();
        const tabs = this.contentEl.createDiv('wordflow-dashboard-tabs');
        const tab = (text: string, active: boolean) => {
            const button = tabs.createEl('button', { text });
            button.toggleClass('mod-cta', active);
            button.setAttribute('aria-pressed', String(active));
            button.onclick = () => this.page(active ? config : !config);
        };
        tab(this.t('Pinned'), !config);
        tab(this.t('Overview / Configuration'), config);
        const controls = this.contentEl.createDiv('wordflow-dashboard-controls');
        const grid = this.contentEl.createDiv('wordflow-dashboard-grid');
        if (!config) {
            grid.addClass('is-pinned');
            if (!this.pins.length) grid.createEl('p', { text: this.t('Pin a view from Overview.') });
            this.refresh = () => this.gallery(grid, this.pins, false);
            this.refresh();
            return;
        }

        const q = this.query;
        const names = this.source.resolveRecorder(q).availableRecorderNames;
        if (!names.length) {
            controls.setText(this.t('Set up a periodic table or list recorder first.'));
            return;
        }
        if (!names.includes(q.recorderName || '')) q.recorderName = names[0];
        const fields = this.source.getFieldOptions(this.source.getRecorder(q)!);
        if (!fields.includes(q.field || '')) q.field = fields.includes('readEditTime') ? 'readEditTime' : fields[0];

        const update = () => {
            const selected = views.filter(view => !this.filter || this.filter === view);
            this.gallery(grid, selected.map(view => view === 'NOTE TREE'
                ? { view, recorderName: q.recorderName, periodText: q.periodText, file: q.file }
                : { ...q, view }), true);
        };
        const label = (name: string) => {
            const el = controls.createEl('label');
            el.createSpan({ text: name });
            return el;
        };
        const viewOptions = ['', ...views];
        const modes = ['note', 'tag'];
        const select = (name: string, options: readonly string[], value: string, change: (v: string) => void) => {
            const el = label(name).createEl('select');
            for (const option of options) {
                let text = option;
                if (options === STANDARD_PERIODS || options === modes) text = this.t(option);
                if (options === viewOptions) text = option ? this.t(getViewTitle({ view: option as WordflowViewType })) : this.t('All views');
                el.createEl('option', { value: option, text });
            }
            el.value = value;
            el.onchange = () => change(el.value);
        };
        select(this.t('Recorder'), names, q.recorderName!, v => { q.recorderName = v; this.page(true); });
        select(this.t('Value'), fields, q.field!, v => { q.field = v; update(); });
        select(this.t('View'), viewOptions, this.filter, v => { this.filter = v; update(); });
        select(this.t('Group by'), modes, q.mode!, v => { q.mode = v === 'note' ? 'note' : 'tag'; update(); });
        const custom = !STANDARD_PERIODS.some(p => p === q.periodText);
        select(this.t('Period'), STANDARD_PERIODS, custom ? 'Custom range' : q.periodText!, v => {
            q.periodText = v === 'Custom range'
                ? moment().subtract(6, 'days').format('YYYY-MM-DD') + ' to ' + moment().format('YYYY-MM-DD') : v;
            this.page(true);
        });
        if (custom) {
            const [from, to] = q.periodText!.split(' to ');
            const start = label(this.t('From')).createEl('input', { type: 'date', value: from });
            const end = label(this.t('To')).createEl('input', { type: 'date', value: to });
            start.onchange = end.onchange = () => {
                if (!start.value || !end.value || start.value > end.value) {
                    new Notice(this.t('Check the date range.'));
                    start.value = from;
                    end.value = to;
                    return;
                }
                q.periodText = start.value + ' to ' + end.value;
                this.page(true);
            };
        }
        const limit = label(this.t('Limit')).createEl('input', { type: 'number', value: String(q.limit) });
        limit.min = '1';
        limit.onchange = () => {
            if (Number.isSafeInteger(limit.valueAsNumber) && limit.valueAsNumber > 0) q.limit = limit.valueAsNumber;
            limit.value = String(q.limit);
            update();
        };
        const file = label(this.t('Note (optional)')).createEl('input', { type: 'text', value: q.file || '', placeholder: 'Folder/Note.md' });
        const choose = (value: string) => {
            const path = value.trim();
            const note = path && this.plugin.app.vault.getFileByPath(path);
            if (path && (!note || note.extension !== 'md')) {
                grid.empty();
                this.galleryScope?.unload();
                file.setCustomValidity(this.t('Markdown note not found'));
                file.reportValidity();
                grid.createDiv({ cls: 'wordflow-view-empty', text: this.t('Markdown note not found') });
                this.refresh = undefined;
                return;
            }
            file.setCustomValidity('');
            this.refresh = update;
            q.file = path || undefined;
            update();
        };
        this.suggest = new NoteSuggest(this.plugin.app, file);
        this.suggest.onSelect(note => {
            file.value = note.path;
            this.suggest?.close();
            choose(note.path);
        });
        file.oninput = () => file.setCustomValidity('');
        file.onchange = () => choose(file.value);
        this.refresh = update;
        update();
    }

    private gallery(grid: HTMLElement, queries: WordflowViewQuery[], config: boolean) {
        this.galleryScope?.unload();
        const scope = this.galleryScope = new Component();
        scope.load();
        grid.empty();
        const first = queries[0];
        const shared = config && first ? this.source.collect(first, resolveDateRange(first.periodText!)) : undefined;
        // Each card spans its measured height plus a gutter, independent of its neighbors.
        const layout = new ResizeObserver(entries => {
            for (const entry of entries) {
                const card = entry.target as HTMLElement;
                const rows = Math.ceil(entry.contentRect.height / 4) + 5;
                card.style.gridRowEnd = 'span ' + rows;
            }
        });
        scope.register(() => layout.disconnect());
        for (const query of queries) {
            const card = grid.createDiv('wordflow-dashboard-card');
            const chart = card.createDiv();
            layout.observe(card);
            const block = wordflowBlock(query);
            let current = block;
            scope.register(this.renderer.render(chart, query, shared, state => {
                current = wordflowBlock(state);
            }));
            const actions = card.createDiv('wordflow-dashboard-actions');
            const action = (icon: string, name: string) => {
                const button = actions.createEl('button', { cls: 'clickable-icon' });
                button.type = 'button';
                button.setAttribute('aria-label', name);
                setIcon(button, icon);
                return button;
            };
            const shell = chart.querySelector<HTMLElement>('.wordflow-view-shell');
            const png = action('image-down', this.t('Copy PNG'));
            png.disabled = !shell;
            if (shell) png.onclick = () => this.renderer.copyViewAsPng(shell);
            const copy = action('code-xml', this.t('Copy code'));
            copy.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(current);
                    new Notice(this.t('Code copied'));
                } catch { new Notice(this.t('Copy failed')); }
            };
            const index = () => this.pins.findIndex(pin => wordflowBlock(pin) === block);
            const pin = action('pin', '');
            const sync = () => {
                const pinned = index() >= 0;
                const name = pinned ? this.t('Unpin') : this.t('Pin');
                pin.setAttribute('aria-label', name);
                pin.setAttribute('aria-pressed', String(pinned));
                setIcon(pin, pinned ? 'pin-off' : 'pin');
            };
            sync();
            pin.onclick = async () => {
                const previous = this.pins;
                const i = index();
                this.plugin.settings.pinnedWordflowViews = i < 0 ? [...previous, { ...query }] : previous.filter((_, j) => i !== j);
                sync();
                try { await this.plugin.saveSettings(); }
                catch {
                    this.plugin.settings.pinnedWordflowViews = previous;
                    sync();
                    new Notice(this.t('Could not save pins'));
                }
                if (!config && this.galleryScope === scope) this.page(false);
            };
        }
    }
}
