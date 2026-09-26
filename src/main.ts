import { WordflowDataSource } from './EmbeddedViews/data';
import { WordflowModal } from './EmbeddedViews/modal';
import { DocTracker } from './DocTracker';
import { DataRecorder } from './Recorder/DataRecorder';
import { RecorderManager } from './Recorder/RecorderManager';
import { StatusBarManager, updateStatusBarStyle, removeStatusBarStyle } from './StatusBarManager';
import { DEFAULT_SETTINGS, GeneralTab, RecordersTab, TimersTab, StatusBarTab, WordflowRecorderConfigs, WordflowSettings, WordflowSubSettingsTab, WidgetTab, ReferenceTab, AITab } from './settings';
import { WordflowWidgetView, VIEW_TYPE_WORDFLOW_WIDGET } from './Widget/Widget';
import { currentPluginVersion, changelog } from './changeLog';
import { initI18n, I18nManager } from './i18n';
import { executeOnceWithKey } from './Utils/executeOnce';
import { throttleLeadingEdge } from './Utils/throttle';
import { SnapshotManager } from './AI/SnapshotManager';
import { AIDiffManager } from './AI/AIDiffManager';
import { getDateValidationErrorResult } from './Utils/dateFormatValidator';
import { registerWordflowEmbeddedViews } from './EmbeddedViews';
import { App, Events, debounce, Component, getAllTags, MarkdownView, MarkdownRenderer, Modal, Notice, Plugin, PluginSettingTab, TFile } from 'obsidian';

declare const activeDocument: Document;

// Remember to rename these classes and interfaces!
const DEBUG = false;

export default class WordflowTrackerPlugin extends Plugin {
    viewSource: WordflowDataSource;
    syncViewRibbon: () => void;
    private viewModal?: WordflowModal;

    private openWordflowView = () => {
        this.viewModal ??= new WordflowModal(this);
        this.viewModal.open();
    };

    readonly viewEvents = new Events();

	public settings: WordflowSettings;
	public i18n: I18nManager;
	public trackerMap: Map<string, DocTracker> = new Map<string, DocTracker>(); // give up nested map
	public statusBarManager: StatusBarManager;
	public recorderManager: RecorderManager;
	public get Widget(): WordflowWidgetView | null {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET)) {
			// A leaf of this type may hold a placeholder view when the widget is not instantiated yet
			// (e.g. after a plugin reload). Such a view lacks every widget method, so returning it would
			// make the Widget calls throw in the middle of the tracking setup and break word counting.
			if (leaf.view instanceof WordflowWidgetView) return leaf.view;
			this.warnStaleWidgetView(leaf.view);
		}
		return null;
	}

	private warnedStaleWidgetView = false;
	private warnStaleWidgetView(view: unknown): void {
		if (this.warnedStaleWidgetView) return;
		this.warnedStaleWidgetView = true;
		const viewName = (view as { constructor?: { name?: string } } | null)?.constructor?.name ?? 'null';
		console.warn(`Wordflow Tracker: the "${VIEW_TYPE_WORDFLOW_WIDGET}" leaf holds an unloaded view (${viewName}). Reopen the Wordflow widget to restore it.`);
	}

	/** Detach widget leaves whose view could not be loaded, so that the widget can be created again. */
	private detachStaleWidgetViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET)) {
			if (!(leaf.view instanceof WordflowWidgetView)) leaf.detach();
		}
	}

	public executeOnce = executeOnceWithKey();
	public snapshotManager: SnapshotManager;
	public aiDiffManager: AIDiffManager;

	private isModeSwitch = false;
	private lastActiveFile: { path: string; mode: 'source' | 'preview' } = { path: '', mode: 'preview' };

	async onload() {
		await this.loadSettings();

		// Initialize AI Diff managers
		this.snapshotManager = new SnapshotManager(this);
		await this.snapshotManager.load();
		this.aiDiffManager = new AIDiffManager(this);

		if (this.settings.currentVersion !== currentPluginVersion) {
			const currentLocale = this.settings.locale || 'en';
			const localizedChangelog = changelog[currentLocale as keyof typeof changelog] || changelog['en'];
			new ChangelogModal(this.app, this, currentPluginVersion, localizedChangelog).open();
			this.settings.currentVersion = currentPluginVersion;
			await this.saveSettings();
		}

		this.registerView(
			VIEW_TYPE_WORDFLOW_WIDGET,
			(leaf) => {
				return new WordflowWidgetView(leaf, this);
			}
		);


		this.recorderManager = new RecorderManager(this);
		const defaultRecorder = new DataRecorder(this, this.trackerMap);
		this.recorderManager.addRecorder(defaultRecorder);
		for (const recorderConfig of this.settings.Recorders) {
			const recorder = new DataRecorder(this, this.trackerMap, recorderConfig);
			this.recorderManager.addRecorder(recorder);
		}

		this.viewSource = new WordflowDataSource(this);
		registerWordflowEmbeddedViews(this);
		this.register(() => this.viewModal?.close());
		const refreshViews = debounce(() => this.viewEvents.trigger('refresh'), 250, true);
		this.register(() => refreshViews.cancel());
		this.registerEvent(this.app.vault.on('modify', file => {
			if (file instanceof TFile && file.extension === 'md') refreshViews();
		}));
		this.registerEvent(this.app.vault.on('create', refreshViews));
		this.registerEvent(this.app.vault.on('delete', refreshViews));
		this.registerEvent(this.app.vault.on('rename', refreshViews));

		const debouncedHandler = throttleLeadingEdge(this.activeDocHandler.bind(this), 50);
		// Warning: don't change the delay, we need 50ms delay to trigger activeDocHandler twice when opening new files. 
		//if (DEBUG) console.log("Following files were opened:", this.potentialEditors.map(f => f)); 

		// This creates an icon in the left ribbon.
		if (this.settings.showRecordRibbonIcon) {
			this.addRibbonIcon('file-clock', 'Record wordflows from edited notes', async (_evt: MouseEvent) => {
				// Called when the user clicks the icon.
				new Notice(this.i18n.t('notices.recordSuccess'), 3000);

				await this.recorderManager.record();
			});
		}

		if (this.settings.showWidgetRibbonIcon) {
			this.addRibbonIcon('chart-bar-decreasing', 'Reveal and refresh wordflow tracker widget', (_evt: MouseEvent) => {
				void this.activateView();
			});
		}
		let viewRibbon: HTMLElement | undefined;
		this.syncViewRibbon = () => {
			viewRibbon?.remove();
			if (this.settings.showViewRibbonIcon) {
				viewRibbon = this.addRibbonIcon('layout-dashboard', this.i18n.t('views.Open Wordflow View'), this.openWordflowView);
			}
		};
		this.syncViewRibbon();
		// Perform additional things with the ribbon
		//ribbonIconEl.addClass('my-plugin-ribbon-class');
		this.app.workspace.onLayoutReady(async () => {
			if (this.settings.enableWidgetOnLoad) {
				await sleep(500); // add delay to allow view to check if there's existing view, when plugin is updated through Obsidian community.
				void this.createWidgetView(); // Use createWidgetView instead of activateView
			}
			void this.aiDiffManager.cleanupStaleMarkers();
		});

		// This adds a status bar item to the bottom of the app. Does not work on mobile apps.
		this.statusBarManager = new StatusBarManager(this);

		// This adds a simple command that can be triggered anywhere
		this.addCommand({
			id: 'record-wordflows-from-edited-notes-to-periodic-note',
			name: this.i18n.t('commands.recordWordflows.name'),
			callback: async () => {
				await this.recorderManager.record();
				new Notice(this.i18n.t('notices.recordSuccess'), 3000);
			}
		});

		this.addCommand({
			id: 'reveal-and-refresh-wordflow-tracker-widget',
			name: this.i18n.t('commands.revealWidget.name'),
			callback: () => {
				void this.activateView();
			}
		});

		this.addCommand({
			id: 'refresh-widget-with-random-colors',
			name: this.i18n.t('commands.refreshWidget.name'),
			callback: () => {
				void this.Widget?.updateTaggedColorMap();
				void this.Widget?.updateUnconfiguredColorMap();
				void this.activateView();
			}
		});
		this.addCommand({
			id: 'open-wordflow-view',
			name: this.i18n.t('views.Open Wordflow View'),
			callback: this.openWordflowView,
		});
		/*
		// This adds an editor command that can perform some operation on the current editor instance
		this.addCommand({
			id: 'sample-editor-command',
			name: 'Sample editor command',
			editorCallback: (editor: Editor, view: MarkdownView) => {
				console.log(editor.getSelection());
				editor.replaceSelection('Sample Editor Command');
			}
		});
		// This adds a complex command that can check whether the current state of the app allows execution of the command
		this.addCommand({
			id: 'open-sample-modal-complex',
			name: 'Open sample modal (complex)',
			checkCallback: (checking: boolean) => {
				// Conditions to check
				const markdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (markdownView) {
					// If checking is true, we're simply "checking" if the command can be run.
					// If checking is false, then we want to actually perform the operation.
					if (!checking) {
						new SampleModal(this.app).open();
					}

					// This command will only show up in Command Palette when the check function returns true
					return true;
				}
			}
		});
		*/

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new WordflowSettingTab(this.app, this));

		/* Registered Events */
		// Update tracking files after rename events
		this.registerEvent(this.app.vault.on('rename', async (file, oldPath) => {
			if (file instanceof TFile) {
				// Update trackerMap - move tracker from old path to new path
				const tracker = this.trackerMap.get(oldPath);
				if (tracker) {
					tracker.filePath = file.path;
					tracker.fileName = file.basename; // Update fileName as well
					this.trackerMap.set(file.path, tracker);
					this.trackerMap.delete(oldPath);
				}
				// Update snapshot key for AI Diff
				this.snapshotManager.handleRename(oldPath, file.path);

				// Fix broken wiki-links in record notes after rename:
			// Obsidian strips \[[path\\|alias]] → [[path|alias]], breaking markdown tables.
			// Deferred with setTimeout to avoid racing with Obsidian's internal link updater.
			await sleep(100);
			void this.repairRecordNoteTableLinksAfterRename(oldPath, file.path);

			await this.Widget?.updateData();
			}
		}));

		this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
			void debouncedHandler();
		}));

		this.registerEvent(this.app.workspace.on('layout-change', () => {
			if (this.lastActiveFile.path == this.app.workspace.getActiveViewOfType(MarkdownView)?.file?.path &&
				this.lastActiveFile.mode !== this.app.workspace.getActiveViewOfType(MarkdownView)?.getMode()) {
				this.isModeSwitch = true;
				void debouncedHandler();
			} else {
				void debouncedHandler();
			}
			//console.log('last active: ', this.lastActiveFile);
			//console.log('isModeSwitch: ', this.isModeSwitch)
		}));

		if (this.app.workspace.getActiveViewOfType(MarkdownView)?.getMode()) {
			this.lastActiveFile = {
				path: this.app.workspace.getActiveViewOfType(MarkdownView)?.file?.path ?? this.lastActiveFile.path,
				mode: this.app.workspace.getActiveViewOfType(MarkdownView)?.getMode() ?? this.lastActiveFile.mode
			};
			void debouncedHandler();
		}


		// If the plugin hooks up any global DOM events (on parts of the app that doesn't belong to this plugin)
		// Using this function will automatically remove the event listener when this plugin is disabled.

		this.registerDomEvent(activeDocument, 'click', (_evt: MouseEvent) => {
			//test to switch between editor
			if (this.app.workspace.activeEditor?.file) {
				//console.log(this.app.workspace.activeEditor.file?.path)
				const docTracker = this.trackerMap.get(this.app.workspace.activeEditor.file?.path)
				if (docTracker && docTracker.isActive) // to-do: change later
					if (docTracker.prevViewMode == 'source' && docTracker.editTimer?.debouncedStarter) docTracker.editTimer?.debouncedStarter();
					else if (docTracker.prevViewMode == 'preview' && docTracker.readTimer?.debouncedStarter) docTracker.readTimer?.debouncedStarter();
			}
		});


		// When registering intervals, this function will automatically clear the interval when the plugin is disabled.
		if (this.settings.autoRecordInterval && Number(this.settings.autoRecordInterval) != 0) {
			this.registerInterval(window.setInterval(() => {
				void (async () => {
					await this.recorderManager.record();
					new Notice(this.i18n.t('notices.recordAutoSuccess'), 3000);
				})();
			}, Number(this.settings.autoRecordInterval) * 1000));
		}

		// Update widget colors when file metadata (tags) changes
		// Cache the last-seen tags per file so we only re-render when tags actually change.
		const lastTagsCache = new Map<string, string>();
		this.registerEvent(this.app.metadataCache.on('changed', async (file, _data, cache) => {
			if (file instanceof TFile && this.Widget) {
				const newTags = (getAllTags(cache) ?? []).slice().sort().join(',');
				const oldTags = lastTagsCache.get(file.path) ?? null;
				lastTagsCache.set(file.path, newTags);
				if (newTags === oldTags) return; // tags unchanged — skip re-render
				// waiting noteName to be updated by the rename events
				await sleep(200);
				// Update only tagged colors since metadata changed
				void this.Widget.updateTaggedColorMap();
				void this.Widget.updateData();
			}
		}));
	}


	// add private functions since here
	private async activeDocHandler() {
		await sleep(
			(this.app.workspace.getActiveViewOfType(MarkdownView)) ? 0 : 200 // set delay for newly opened file to fetch the actual view, while maintaining the ability to fast switch files			
		)

		//		console.log("trackerMap",this.trackerMap);
		//console.log("editor:", this.app.workspace.getActiveViewOfType(MarkdownView)); // bug & warning: get null when open new files, get old files if no delay
		if (this.app.workspace.getActiveViewOfType(MarkdownView)?.getMode() == "source" || this.Widget?.onFocusMode) {
			//if (DEBUG) new Notice(`Now Edit Mode!`); // should call content in if (activeEditor)
			// done | need to improve when plugin starts, the cursor must at active document
			const activeEditor = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (DEBUG) console.log("Editing file:", this.app.workspace.activeEditor?.file?.basename) // debug

			void this.activateTracker(activeEditor); // activate without delay

			await sleep(100); // set delay for getting the correct opened files for deactivating and deleting Map
			this.lastActiveFile.path = activeEditor?.file?.path ?? this.lastActiveFile.path;
			this.lastActiveFile.mode = activeEditor?.getMode() ?? this.lastActiveFile.mode;
			const potentialEditors = await this.getAllOpenedFilesWithMode();
			//console.log(potentialEditors) // debug
			this.trackerMap.forEach((tracker, filePath) => {
				void (async () => {
					if (!potentialEditors.has(filePath)) {
						tracker.deactivate();
						await this.recordTracker(tracker);
						tracker.destroyTimers();
						this.trackerMap.delete(filePath);
						//console.log("Closed file:", filePath, " is recorded.")
					}
					else {
						if (filePath !== this.lastActiveFile.path) tracker.deactivate(); // 1.5.0: no longer deactivate tracker when clicked elsewhere
					}
				})();
			});
			this.isModeSwitch = false;
		}
		else {
			// after leaf-change or mode-switch, current active leaf is not in 'source' mode
			await sleep(100); // set delay for getting the correct opened files for deactivating and deleting Map
			this.lastActiveFile.path = this.app.workspace.getActiveViewOfType(MarkdownView)?.file?.path ?? this.lastActiveFile.path;
			this.lastActiveFile.mode = this.app.workspace.getActiveViewOfType(MarkdownView)?.getMode() ?? this.lastActiveFile.mode;
			const potentialEditors = await this.getAllOpenedFilesWithMode();
			//console.log(potentialEditors) // debug
			this.trackerMap.forEach((tracker, filePath) => {
				void (async () => {
					tracker.deactivate();
					if (!potentialEditors.has(filePath)) {
						await this.recordTracker(tracker);
						tracker.destroyTimers();
						this.trackerMap.delete(filePath);
						//console.log("Closed file:", filePath, " is recorded.")
					}
					//else if (this.isModeSwitch && potentialEditors.get(filePath) == 'preview'){// now preview mode}
					else if (this.isModeSwitch && filePath == this.lastActiveFile.path) {
						//console.log ('Try recording', filePath, ' current mode: ', potentialEditors.get(filePath));
						await this.recordTracker(tracker);
					}
					else if (this.isModeSwitch && this.settings.noteToRecord == 'all' && potentialEditors.get(filePath) == 'source') {
						//console.log ('This note is under edit mode after switching mode: ', filePath);	
						await this.recordTracker(tracker);
					}
					// else console.log('Layout changed but no mode switched');*/
				})();
			});
			this.isModeSwitch = false;
			this.statusBarManager.clear(); // clear status bar
			//if (DEBUG) console.log(`activeDocHandler: status bar cleared`);
		}
	}
	public async updatePluginToNewDay(): Promise<void> {
		await this.Widget?.updateAll();
	}

	private async recordTracker(tracker: DocTracker): Promise<void> {
		if (tracker.meetThreshold()) {
			await this.recorderManager.record(tracker);
			//if (DEBUG) console.log (`Edits from ${tracker.filePath} are recorded.`);	
		}
	}


	// create or activate DocTracker
	private async activateTracker(activeEditor: MarkdownView | null) {
		if (!activeEditor?.file?.path) return;
		const activeFilePath = activeEditor?.file?.path;

		//		console.log("Calling:", activeFilePath, " activeState:", this.trackerMap.get(activeFilePath)?.isActive) // debug
		// normal process

		if (!this.trackerMap.has(activeFilePath)) {
			// track active File
			//if (DEBUG) console.log("Main.activateTracker: trackerMap",this.trackerMap);
			//if (DEBUG) console.log('Main.activateTracker: file not found in trackerMap');
			if (this.isIgnoredFile(activeEditor.file)) {
				this.statusBarManager.clear();
				this.Widget?.updateCurrentData();
				return;
			} // restrict tracker creation, not affecting existing created trackers in case of frequently adjustments on the plugin settings. 
			const newTracker = new DocTracker(activeFilePath, activeEditor, this);
			this.trackerMap.set(activeFilePath, newTracker);
		}
		else {
			const activeFileViewMode = activeEditor?.getMode();
			void this.trackerMap.get(activeFilePath)?.activate(activeFileViewMode);
		}
		//await sleep(50); // for the process completion
	}

	async activateView() {
		this.detachStaleWidgetViews();
		const existingLeafView = this.app.workspace.getLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET);
		if (existingLeafView.length == 0) {
			await this.app.workspace.getRightLeaf(false)?.setViewState({
				type: VIEW_TYPE_WORDFLOW_WIDGET,
				active: true,
			});
		}

		const widgetLeaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET)[0];
		if (widgetLeaf) void this.app.workspace.revealLeaf(widgetLeaf);
		void this.Widget?.updateAll();
	}

	async createWidgetView() {
		this.detachStaleWidgetViews();
		const existingLeafView = this.app.workspace.getLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET);
		if (existingLeafView.length == 0) {
			await this.app.workspace.getRightLeaf(false)?.setViewState({
				type: VIEW_TYPE_WORDFLOW_WIDGET,
				active: false, // Don't make it active automatically
			});
		}
		void this.Widget?.updateAll();
	}
	/*
			if(DEBUG){	
				const trackerEntries:any = [];
				this.trackerMap.forEach((tracker, fileName) => {
					trackerEntries.push({
						fileName: fileName,
						trackerActiveState: tracker.isActive,
						lastDone: tracker.lastDone
					});
				});
				console.log("Current trackerMap:", trackerEntries);
				const potentialEditors2 = this.getAllOpenedFiles();
				console.log("Following files were opened:", potentialEditors2.map(f => f)); 
			}
	*/


	private isIgnoredFile(file: TFile): boolean {
		// --- Folder Check ---
		const isIgnoredFolder = this.settings.ignoredFolders.some(folder =>
			file.path.startsWith(folder + '/')
		);

		if (isIgnoredFolder) return true;

		// --- Tag Check ---
		const cache = this.app.metadataCache.getFileCache(file);

		if (cache) {
			const fileTags = getAllTags(cache);

			if (fileTags) {
				const hasIgnoredTag = this.settings.ignoredFileTags.some(ignoredTag =>
					fileTags.includes(ignoredTag)
				);
				if (hasIgnoredTag) return true;
			}
		}
		//console.log(file.path, " is not ignored.")
		return false;
	}

	/**
	 * Repair wiki-links in record note tables after a file rename.
	 * Restores the backslash ([[path|alias]] → [[path\|alias]]) and
	 * updates the alias to the new basename.
	 */
	private async repairRecordNoteTableLinksAfterRename(oldPath: string, newFilePath: string): Promise<void> {
		const renamedFile = this.app.vault.getFileByPath(newFilePath);
		if (!renamedFile) return;

		const newBasename = renamedFile.basename;
		const oldBasename = oldPath.replace(/\.md$/i, '').split('/').pop() || '';

		const recordNotePaths = new Set<string>();
		for (const recorder of this.recorderManager.getPeriodicRecorders()) {
			const note = recorder.getRecordNote();
			if (note) recordNotePaths.add(note.path);
		}

		const resolvedLinks = this.app.metadataCache.resolvedLinks;
		for (const [sourcePath, destinations] of Object.entries(resolvedLinks)) {
			if (!(newFilePath in destinations) && !(oldPath in destinations)) continue;
			if (!recordNotePaths.has(sourcePath)) continue;

			const noteFile = this.app.vault.getFileByPath(sourcePath);
			if (!noteFile) continue;

			await this.app.vault.process(noteFile, (data) => {
				const lines = data.split('\n');
				let repaired = false;

				const fixedLines = lines.map(line => {
					if (!line.trim().startsWith('|')) return line;

					return line.replace(
						/\[\[([^\]|\\]+?)(\\?)\|([^\]]+?)\]\]/g,
						(fullMatch, linkPath, _backslash, _alias) => {
							const resolved = this.app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
							if (resolved) {
								if (resolved.path === newFilePath || resolved.path === oldPath) {
									repaired = true;
									return `[[${linkPath}\\|${newBasename}]]`;
								}
							} else {
								// Text fallback for when old path no longer resolves
								const linkPathNorm = linkPath.toLowerCase();
								const oldBaseNorm = oldBasename.toLowerCase();
								const textMatch =
									linkPathNorm === oldBaseNorm ||
									linkPathNorm === oldBaseNorm + '.md' ||
									linkPathNorm.endsWith('/' + oldBaseNorm) ||
									linkPathNorm.endsWith('/' + oldBaseNorm + '.md');
								if (textMatch) {
									repaired = true;
									return `[[${newBasename}\\|${newBasename}]]`;
								}
							}
							return fullMatch;
						}
					);
				});

				if (repaired) {
					new Notice(
						this.i18n.t('notices.brokenLinkFixed', { noteInfo: noteFile.basename }),
						4000
					);
				}

				return fixedLines.join('\n');
			});
		}
	}

	// get markdown files (with path) that are in edit mode from all leaves
	private async getAllOpenedFilesWithMode(): Promise<Map<string, string>> {
		const fileMap = new Map<string, string>();

		const addFileWithMode = (filePath: string, mode: string) => {
			//if (fileMap.get(filePath) == 'source') return; // does not allow source overwrite preview mode, because item.state.state.mode may only return source and never return preview
			fileMap.set(filePath, mode);
			//console.log(filePath, ' changed to ', mode);
		};

		type HistoryItem = { state?: { state?: { file: string; mode: string } } };
		type LeafHistory = { backHistory?: HistoryItem[]; forwardHistory?: HistoryItem[] };

		const processLeafHistory = (historyItems?: HistoryItem[]) => {
			if (!historyItems?.length) return;

			for (const item of historyItems) {
				try {
					if (!item?.state?.state?.mode) continue;
					if (item.state.state.mode !== 'source' && item.state.state.mode !== 'preview') continue;

					addFileWithMode(
						item.state.state.file,
						item.state.state.mode
					);
				} catch (e) {
					console.warn("Error processing history item", e);
				}
			}
		};

		try {
			//if (DEBUG) console.log("MD Leaves:", MDLeaves);
			const MDLeaves = this.app.workspace.getLeavesOfType('markdown');
			if (MDLeaves.length === 0) return fileMap;

			for (const leaf of MDLeaves) {
				//console.log(leaf);
				//if (leaf.view?.getMode() == 'source'){ // Warning: file must have been opened to have function 'getMode()', this influences only start up loading files in saved workspace 
				// Use getState() instead of getMode() and getFile()
				const leafState = leaf.view?.getState();
				if (typeof leafState?.mode === 'string' && typeof leafState.file === 'string') {
					addFileWithMode(
						leafState.file,
						leafState.mode
					); // get file path of TFile, or get file path directly, and then add to array | which to get depends on if the files have been opened or not.
				}

				// 处理历史记录（避免滥用 @ts-expect-error）
				if ('history' in leaf) {
					const history = (leaf as typeof leaf & { history?: LeafHistory }).history;
					processLeafHistory(history?.backHistory);
					processLeafHistory(history?.forwardHistory);
				}
			}

			// override the mode with the current active leaf, when multiple leaves of the same file exist
			const currentActiveLeaf = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (currentActiveLeaf) {
				const activeState = currentActiveLeaf.getState();
				if (typeof activeState.file !== 'string' || typeof activeState.mode !== 'string') return fileMap;
				addFileWithMode(
					activeState.file,
					activeState.mode
				);
			}
		} catch (_e) {
			console.error("Error in getAllOpenedFilesWithMode", _e);
		}

		return fileMap;
	}

	//private debouncedDeactivator = debounce()



	onunload() {
		// should not detach leaves as per Obsidian regulation since June 2026
		// this.app.workspace.detachLeavesOfType(VIEW_TYPE_WORDFLOW_WIDGET);

		// Clean up AI Diff managers
		this.aiDiffManager.destroy();
		void this.snapshotManager.save();

		removeStatusBarStyle();
		this.trackerMap.forEach((tracker, _filePath) => {
			void this.recordTracker(tracker);
			tracker.deactivate();
			tracker.destroyTimers();
		})
		this.trackerMap.clear();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());

		// Migrate old hue-based tag colors to new color-based format
		// Can be deleted in future versions
		if (this.settings.tagColors?.some((config) => 'hue' in config)) {
			await this.migrateTagColorsFromHueToColor();
		}

		// Initialize i18n with the loaded locale setting
		this.i18n = initI18n(this.settings.locale);
		updateStatusBarStyle(this.settings);
		
		// Validate date formats after i18n is initialized
		await this.validateDateFormats();
	}
	
	/**
	 * Validate date formats for all recorders and show errors if any
	 */
	private async validateDateFormats(): Promise<void> {
		const errors: string[] = [];
		
		// Check default recorder
		const defaultRecorderName = this.settings.name;
		this.checkRecorderDateFormats(defaultRecorderName, this.settings, errors);
		
		// Check additional recorders
		if (this.settings.Recorders && Array.isArray(this.settings.Recorders)) {
			for (const recorder of this.settings.Recorders) {
				this.checkRecorderDateFormats(recorder.name, recorder, errors);
			}
		}
		
		// If validation passed, remove 'validateDateFormats' from MsgNeverShowAgain if it exists
		if (errors.length === 0) {
			const index = this.settings.MsgNeverShowAgain.indexOf('validateDateFormats');
			if (index > -1) {
				this.settings.MsgNeverShowAgain.splice(index, 1);
				await this.saveSettings();
			}
			return;
		} else if (this.settings.MsgNeverShowAgain.includes('validateDateFormats')) {
			// If validation failed, check if user chose to never show this warning again
			return;
		}
		
		// Show confirmation modal with "never show again" checkbox
		const { ConfirmationModal } = await import('./settings');
		const title = this.i18n.t('settings.momentValidation.title');
		const instruction = this.i18n.t('settings.momentValidation.instruction');
		const message = `> [!warning] ${title}\n> ${instruction}\n\n${errors.join('\n')}`;
		
		new ConfirmationModal(
			this.app,
			message,
			async () => {}, // onConfirm - just close
			true, // showNeverShowAgainCheckbox
			(checked: boolean) => {
				void (async () => {
					// onNeverShowAgainChange callback
					if (checked) {
						this.settings.MsgNeverShowAgain.push('validateDateFormats');
						await this.saveSettings();
					}
				})();
			}
		).open();
	}
	
	/**
	 * Check date formats for a single recorder
	 */
	private checkRecorderDateFormats(recorderName: string, config: WordflowRecorderConfigs, errors: string[]): void {
		const fieldsToCheck: { key: 'periodicNoteFormat' | 'timeFormat' | 'templateDateFormat' | 'templateTimeFormat'; i18nKey: string }[] = [
			{ key: 'periodicNoteFormat', i18nKey: 'settings.recorders.periodicNote.format.name' },
			{ key: 'timeFormat', i18nKey: 'settings.recorders.recordingContents.timeFormat.name' },
			{ key: 'templateDateFormat', i18nKey: 'settings.recorders.templatePlugin.dateFormat.name' },
			{ key: 'templateTimeFormat', i18nKey: 'settings.recorders.templatePlugin.timeFormat.name' }
		];
		
		const issuedRecorderLabel = this.i18n.t('settings.momentValidation.issuedRecorder');
		const issuedSettingLabel = this.i18n.t('settings.momentValidation.issuedSetting');
		const errorDescriptionLabel = this.i18n.t('settings.momentValidation.errorDescription');
		
		for (const field of fieldsToCheck) {
			const value = config[field.key];
			if (value) {
				const error = getDateValidationErrorResult(value, this.i18n);
				if (error) {
					const settingName = this.i18n.t(field.i18nKey);
					errors.push(`- ${issuedRecorderLabel}: **${recorderName}**\n  - ${issuedSettingLabel}: ${settingName}\n  - ${errorDescriptionLabel}: ${error}`);
				}
			}
		}
	}

	/**
	 * Migrate old hue-based tag colors to new color-based format
	 * Can be deleted in future versions
	 */
	private async migrateTagColorsFromHueToColor(): Promise<void> {
		if (!this.settings.tagColors || !Array.isArray(this.settings.tagColors)) {
			return;
		}

		let needsSave = false;

		this.settings.tagColors.forEach((config: typeof this.settings.tagColors[number] & { hue?: number }) => {
			// Check if config has old hue field but no color field
			if (config.hue !== undefined &&
				typeof config.hue === 'number' &&
				!isNaN(config.hue) &&
				(!config.color || typeof config.color !== 'string')) {

				// Convert hue to hex color using standard S=70, L=50
				const hsl = { h: config.hue, s: 70, l: 50 };
				config.color = this.hslToHex(hsl);

				// Remove old hue field
				delete config.hue;

				needsSave = true;
			}
		});

		// Save migrated settings if any changes were made
		if (needsSave) {
			await this.saveSettings();
		}
	}

	/**
	 * Convert HSL to hex color (helper for migration)
	 * Can be deleted in future versions
	 */
	private hslToHex(hsl: { h: number; s: number; l: number }): string {
		const h = hsl.h / 360;
		const s = hsl.s / 100;
		const l = hsl.l / 100;

		const hue2rgb = (p: number, q: number, t: number): number => {
			if (t < 0) t += 1;
			if (t > 1) t -= 1;
			if (t < 1 / 6) return p + (q - p) * 6 * t;
			if (t < 1 / 2) return q;
			if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
			return p;
		};

		let r: number, g: number, b: number;

		if (s === 0) {
			r = g = b = l; // achromatic
		} else {
			const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
			const p = 2 * l - q;
			r = hue2rgb(p, q, h + 1 / 3);
			g = hue2rgb(p, q, h);
			b = hue2rgb(p, q, h - 1 / 3);
		}

		const toHex = (c: number): string => {
			const hex = Math.round(c * 255).toString(16);
			return hex.length === 1 ? '0' + hex : hex;
		};

		return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}


export class WordflowSettingTab extends PluginSettingTab {
	private tabs: Record<string, WordflowSubSettingsTab> = {};
	private tabElements: Record<string, HTMLElement> = {};
	private contentContainer: HTMLElement;

	constructor(app: App, private plugin: WordflowTrackerPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass('wordflow-setting-tab');

		const tabContainer = containerEl.createDiv('wordflow-tab-bar tab-labels-container');
		this.contentContainer = containerEl.createDiv('wordflow-tab-content');

		// Get i18n instance for tab labels
		const i18n = this.plugin.i18n;

		// intialization setting tabs
		this.tabs = {
			[i18n.t('settings.tabs.general')]: new GeneralTab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.recorders')]: new RecordersTab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.timers')]: new TimersTab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.widget')]: new WidgetTab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.statusBar')]: new StatusBarTab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.ai')]: new AITab(this.app, this.plugin, this.contentContainer),
			[i18n.t('settings.tabs.reference')]: new ReferenceTab(this.app, this.plugin, this.contentContainer)
		};

		// tab buttons
		const tabNames = Object.keys(this.tabs);
		tabNames.forEach((tabName, index) => {
			const tab = tabContainer.createDiv('tab-label wordflow-tab');
			tab.textContent = tabName;
			tab.dataset.tab = tabName;
			this.tabElements[tabName] = tab;

			// add separation between tabs
			if (index < tabNames.length - 1) {
				const separator = tabContainer.createDiv('wordflow-setting-tab-separator');
				separator.textContent = '|';
			}

			tab.addEventListener('click', (_evt: MouseEvent) => {
				this.switchTab(tabName);
			});
		});

		this.switchTab(tabNames[0]);
	}

	private switchTab(tabName: string) {
		// deactivate all
		Object.values(this.tabElements).forEach(t => t.removeClass('active'));

		this.tabElements[tabName].addClass('active');

		this.contentContainer.empty();
		this.tabs[tabName].display();
	}
}

class ChangelogModal extends Modal {
	private renderComponent: Component;
	private i18n: I18nManager;
	constructor(app: App, plugin: WordflowTrackerPlugin, private version: string, private content: string) {
		super(app);
		this.renderComponent = new Component();
		this.i18n = plugin.i18n;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl('h2', { text: this.i18n.t('changelog.title', { version: this.version }) });
		const displayContent = this.i18n.t('changelog.reference') + '\n' + this.content;

		const container = contentEl.createDiv('wordflow-changelog-container');

		// render markdown contents
		void MarkdownRenderer.render(
			this.app,
			displayContent,
			container,
			'',
			this.renderComponent
		);
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}
