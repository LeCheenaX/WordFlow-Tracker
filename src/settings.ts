import WordflowTrackerPlugin from './main';
import { AbstractInputSuggest, App, ButtonComponent, Modal, Notice, Setting, TextComponent, TextAreaComponent, DropdownComponent, ToggleComponent, MarkdownRenderer, Component, setIcon, TFile, TFolder, requestUrl } from 'obsidian';

declare const activeDocument: Document;
import { DataRecorder, ExistingData, MergedData } from './Recorder/DataRecorder';
import { moment, normalizePath } from 'obsidian';
import { I18nManager, getI18n } from './i18n';
import { updateStatusBarStyle } from './StatusBarManager';
import { TagColorConfig } from './Utils/TagColorManager';
import { getDateValidationErrorResult } from './Utils/dateFormatValidator';
import { getAllRecorderFieldOptions } from './Utils/fieldOptions';
import { isPeriodicRecorderTarget, RECORDER_TARGET_TYPES } from './Recorder/RecorderTarget';

type DestructiveButtonComponent = ButtonComponent & {
    setDestructive?: () => ButtonComponent;
};

function markButtonDestructive(button: ButtonComponent): ButtonComponent {
    const destructiveButton = button as DestructiveButtonComponent;
    if (destructiveButton.setDestructive) {
        return destructiveButton.setDestructive();
    }
    button.buttonEl.addClass('mod-warning');
    return button;
}

// Obsidian supports only string and boolean for settings. numbers are not supported. 
export interface WordflowRecorderConfigs {
    name: string;
    enabled: boolean;
    enableDynamicFolder: boolean;
    modifiedNoteScopeFolder: string;
    periodicNoteFolder: string;
    periodicNoteFormat: string;
    periodicNoteType: string;
    templatePlugin: string;
    templateFilePath: string;
    templateDateFormat: string;
    templateTimeFormat: string;
    recordType: string;
    tableSyntax: string;
    bulletListSyntax: string;
    metadataSyntax: string;
    modifiedNoteMetadataSyntax: string;
    timeFormat: string;
    timeFormatInNote: string;
    sortBy: string;
    isDescend: boolean;
    insertPlace: string;
    insertPlaceStart: string;
    insertPlaceEnd: string;
}

export interface WordflowSettings extends WordflowRecorderConfigs{
    // General settings tab
    locale: string; // 'en' | 'zh-CN'
    showViewRibbonIcon: boolean;
    pinnedWordflowViews: import('./EmbeddedViews/query').WordflowViewQuery[];
    showRecordRibbonIcon: boolean;
    ignoredFolders: string[];
    ignoredFileTags: string[];
    keepDeletedFileRecords: boolean; // whether to keep records of deleted files
    noteThreshold: string;
    noteToRecord: string;
    autoRecordInterval: string;
    currentVersion: string; // used to determine whether show change logs or not
    MsgNeverShowAgain: string[]; // messages that user chose to never show again

    // Recorders tab for multiple recorders
    Recorders: RecorderConfig[];

    // Timers setting tab
    idleInterval: string;
    autoResumeFocusMode: boolean; // auto resume focus mode after idle pause when user activity detected
    // could not add another interval for focus mode directly, nor could we use reading interval as the interval will be different in reading/editing mode. 
    useSecondInWidget: boolean; // required to restart plugin, currently support widget only, others are technically supported but not recommended

    // Widget setting tab
    enableWidgetOnLoad: boolean;
    showWidgetRibbonIcon: boolean;
    defaultViewOnOpen: string;
    switchToFieldOnFocus: string;
    fieldAlias: { key: string, value: string }[];
    colorGroupLightness: string; // required to restart widget or plugin
    colorGroupSaturation: number[]; // required to restart widget or plugin
    tagColors: TagColorConfig[]; // tag-based color configurations
    tagColorHueRange: number; // configured-tag hue expansion radius
    heatmapBaseColor: string; // base color for heatmap (hex format)
    heatmapGradientLevels: number; // number of gradient levels (4-10)
    heatmapWeeksToShow: number; // number of weeks to show in heatmap (5-13)
    heatmapStartOfWeek: number; // 0 = Sunday, 1 = Monday

    // Status bar setting tab
    enableMobileStatusBar: boolean;
    customStatusBarReadingMode: string;
    customStatusBarEditMode: string;

    // AI Diff setting tab
    enableAIDiff: boolean;
    aiProvider: string;
    aiBaseURL: string;
    aiApiKey: string;
    aiModel: string;
    aiApiKeys: Record<string, string>; // Store API keys per provider
    // Context Management
    aiGenerateSummary: boolean; // whether to generate document summary
    aiIncludeHeadingTree: boolean; // Whether to include heading tree in context
    aiContextMode: string; // 'none' | 'sentence' | 'block' | 'heading'
    aiContextSentenceRange: number; // Number of sentences before/after for sentence mode
    aiContextBlockRange: number; // Number of blocks before/after for block mode
    aiHeadingLevel: number; // 1-6, for heading context mode
    aiMaxDiffLength: string; // Maximum length of context to send to AI

    // Advanced
    aiPrompt: string; // Custom system prompt for AI
}

export interface RecorderConfig extends WordflowRecorderConfigs {
    id: string;
    name: string;
}

export const DEFAULT_SETTINGS: WordflowSettings = {
	// General settings tab
    locale: 'en',
    showViewRibbonIcon: true,
    pinnedWordflowViews: [],
    showRecordRibbonIcon: true,
    ignoredFolders: [],
    ignoredFileTags: [],
    keepDeletedFileRecords: true, // keep records of deleted files by default
	noteThreshold: 'eot', // requrie edits or time
    noteToRecord: 'all', // requrie edits only
	autoRecordInterval: '0', // disable
    currentVersion: '1.4.2',
    MsgNeverShowAgain: [], // initialize as empty array

	// Recorders tab for multiple recorders
	Recorders: [],
	name: 'Default Recorder',
    enabled: true,
	enableDynamicFolder: false,
    modifiedNoteScopeFolder: '',
	periodicNoteFolder: '',
	periodicNoteFormat: 'YYYY-MM-DD',
	periodicNoteType: 'daily note',
    templatePlugin:  'none',
    templateFilePath: '',
    templateDateFormat: 'YYYY-MM-DD',
    templateTimeFormat: 'HH:mm',
	recordType: 'table',
	insertPlace: 'bottom',
	tableSyntax: `| Note                                              | Edited Words    | Percentage | Focused             | Last Modified Time   |\n| ------------------------------------ | ----------------- | ------------- | ----------------- | ---------------------- |\n| [[\${modifiedNote}\\|\${noteTitle}]] | \${editedWords} | \${statBar}    | \${readEditTime} | \${lastModifiedTime} |`,
	bulletListSyntax: `- [[\${modifiedNote}|\${noteTitle}]]\n    - Edits: \${editedTimes}\n    - Edited Words: \${editedWords}\n    - Focused Time: \${readEditTime}`,
    metadataSyntax: `total edits: \${totalEdits}\ntotal words: \${totalWords}\ntotal time: \${totalTime}`,
    modifiedNoteMetadataSyntax: `history edits: \${editedTimes}\nhistory focused: \${readEditTime}\nwords: \${docWords}\nmodified: \${lastModifiedTime}`,
	timeFormat: 'HH:mm',
    timeFormatInNote: 'YYYY-MM-DDTHH:mm:ss',
	sortBy: 'lastModifiedTime',
	isDescend: true,
	insertPlaceStart: '',
	insertPlaceEnd: '',

    // Timers setting tab
    idleInterval: '5',
    autoResumeFocusMode: false, 
    useSecondInWidget: true, 

    // Widget setting tab
    enableWidgetOnLoad: true,
    showWidgetRibbonIcon: true,
    defaultViewOnOpen: 'file-list',
    switchToFieldOnFocus: 'readEditTime',
    fieldAlias: [
        {
        "key": "words",
        "value": "editedWords"
        },
        {
        "key": "focused",
        "value": "readEditTime"
        }
    ],
    colorGroupLightness: '66',
    colorGroupSaturation: [60, 85],
    tagColors: [], // 修改为支持完整颜色的数组结构
    tagColorHueRange: 30,
    heatmapBaseColor: '#33C15E',
    heatmapGradientLevels: 5,
    heatmapWeeksToShow: 12, // default 12 weeks
    heatmapStartOfWeek: 0, // default Sunday (0 = Sunday, 1 = Monday)


    // Status bar setting tab
    enableMobileStatusBar: false,
    customStatusBarReadingMode: '📖 ${readTime}',
    customStatusBarEditMode: '⌨️ ${editTime} · ${editedTimes} edits · ${editedWords} words',

    // AI Diff setting tab
    enableAIDiff: false,
    aiProvider: 'openai',
    aiBaseURL: 'https://api.openai.com/v1',
    aiApiKey: '',
    aiModel: 'gpt-4o-mini',
    aiApiKeys: {}, // Store API keys per provider
    // Context Management
    aiGenerateSummary: false,
    aiIncludeHeadingTree: false, // Whether to include heading tree in context
    aiContextMode: 'none',
    aiHeadingLevel: 3,
    aiContextSentenceRange: 0, // Number of sentences before/after
    aiContextBlockRange: 0, // Number of blocks before/after
    aiMaxDiffLength: '128', // Maximum length of context to send to AI

    // Advanced
    aiPrompt: '', // Custom system prompt for AI
}


// 抽象基类用于所有设置标签页
export abstract class WordflowSubSettingsTab {
    protected i18n: I18nManager;
    
    constructor(protected app: App, protected plugin: WordflowTrackerPlugin, protected container: HTMLElement) {
        this.i18n = plugin.i18n;
    }
    abstract display(): void;

    /**
     * Create a multi-line description using i18n
     */
    protected createMultiLineDesc(key: string, params?: Record<string, string | number | boolean>): DocumentFragment {
        return this.i18n.buildFragment(key, params);
    }
}

class FolderSuggest extends AbstractInputSuggest<TFolder> {
    constructor(app: App, inputEl: HTMLInputElement, private onChoose: (folderPath: string) => void | Promise<void>) {
        super(app, inputEl);
    }

    protected getSuggestions(query: string): TFolder[] {
        const normalizedQuery = query.toLowerCase();
        return this.app.vault
            .getAllFolders()
            .filter(folder => folder.path !== '' && folder.path !== '/')
            .filter(folder => folder.path.toLowerCase().includes(normalizedQuery))
            .slice(0, 50);
    }

    renderSuggestion(folder: TFolder, el: HTMLElement): void {
        el.setText(folder.path);
    }

    selectSuggestion(folder: TFolder): void {
        const folderPath = folder.path;
        this.setValue(folderPath);
        void this.onChoose(folderPath);
        this.close();
    }
}

// ========================================
// 通用设置标签页
// ========================================
export class GeneralTab extends WordflowSubSettingsTab {
    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.language.name'))
            .setDesc(this.i18n.t('settings.general.language.desc'))
            .addDropdown(d => {
                const locales = this.i18n.getAvailableLocales();
                locales.forEach(locale => {
                    d.addOption(locale, this.i18n.getLocaleName(locale));
                });
                d.setValue(this.plugin.settings.locale)
                .onChange(async (value) => {
                    this.plugin.settings.locale = value;
                    this.i18n.setLocale(value);
                    await this.plugin.saveSettings();
                    new Notice(this.i18n.t('notices.languageChanged'), 5000);
                    // Refresh the UI to show the new language
                    this.display();
                });
            });

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.showRecordRibbonIcon.name'))
            .setDesc(this.i18n.t('settings.general.showRecordRibbonIcon.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.showRecordRibbonIcon)
                .onChange(async (value) => {
                    this.plugin.settings.showRecordRibbonIcon = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.showViewRibbonIcon.name'))
            .setDesc(this.i18n.t('settings.general.showViewRibbonIcon.desc'))
            .addToggle(toggle => toggle.setValue(this.plugin.settings.showViewRibbonIcon)
                .onChange(async value => {
                    this.plugin.settings.showViewRibbonIcon = value;
                    this.plugin.syncViewRibbon();
                    await this.plugin.saveSettings();
                }));

        let ignoredFoldersPreviewText: HTMLSpanElement;
        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.ignoredFolders.name'))
            .setDesc(createFragment(f => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.general.ignoredFolders.desc');
                f.appendChild(fragment);
                ignoredFoldersPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText'
                })
                let invalidInputFolder = '';
                this.plugin.settings.ignoredFolders.forEach(ignoredFolder => {
                    if (!this.app.vault.getAbstractFileByPath(ignoredFolder)) invalidInputFolder = ignoredFolder
                })
                ignoredFoldersPreviewText.setText(
                    (invalidInputFolder === '')? this.i18n.t('settings.general.ignoredFolders.validation.valid') : this.i18n.t('settings.general.ignoredFolders.validation.invalid', { folder: invalidInputFolder })
                );
            }))
            .addTextArea(text => text
                .setPlaceholder(this.i18n.t('settings.general.ignoredFolders.placeholder'))
                .setValue(this.plugin.settings.ignoredFolders?.join('\n') || '')
                .onChange(async (value) => {
                    const folders = value.split(/[\n,]/)
                        .map(p => p.trim())
                        .map(p => normalizePath(p))
                        .filter(p => p.length > 0);

                    this.plugin.settings.ignoredFolders = folders;

                    // validation check
                    let invalidInputFolder = '';
                    folders.forEach(ignoredFolder => {
                        if (!this.app.vault.getAbstractFileByPath(ignoredFolder)) invalidInputFolder = ignoredFolder
                    })
                    ignoredFoldersPreviewText.setText(
                        (invalidInputFolder === '')? this.i18n.t('settings.general.ignoredFolders.validation.valid') : this.i18n.t('settings.general.ignoredFolders.validation.invalid', { folder: invalidInputFolder })
                    );
                    await this.plugin.saveSettings();
                })
            );

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.ignoredTags.name'))
            .setDesc(this.createMultiLineDesc('settings.general.ignoredTags.desc'))
            .addTextArea(text => text
                .setPlaceholder(this.i18n.t('settings.general.ignoredTags.placeholder'))
                .setValue(this.plugin.settings.ignoredFileTags?.join('\n') || '')
                .onChange(async (value) => {
                    const tags = value.split(/[\n,]/)
                        .map(t => t.trim())
                        .filter(t => t.length > 0)
                        .map(t => t.startsWith('#') ? t : '#' + t);

                    this.plugin.settings.ignoredFileTags = tags;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.keepDeletedFileRecords.name'))
            .setDesc(this.createMultiLineDesc('settings.general.keepDeletedFileRecords.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.keepDeletedFileRecords)
                .onChange(async (value) => {
                    this.plugin.settings.keepDeletedFileRecords = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.noteThreshold.name'))
            .setDesc(this.createMultiLineDesc('settings.general.noteThreshold.desc'))
            .addDropdown(d => d
                .addOption('e', this.i18n.t('settings.general.noteThreshold.options.e'))
                .addOption('t', this.i18n.t('settings.general.noteThreshold.options.t'))
                .addOption('ent', this.i18n.t('settings.general.noteThreshold.options.ent'))
                .addOption('eot', this.i18n.t('settings.general.noteThreshold.options.eot'))
                .addOption('n', this.i18n.t('settings.general.noteThreshold.options.n'))
                .setValue(this.plugin.settings.noteThreshold)
                .onChange(async (value) => {
                    this.plugin.settings.noteThreshold = value;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.noteToRecord.name'))
            .setDesc(this.createMultiLineDesc('settings.general.noteToRecord.desc'))
            .addDropdown(d => d
                .addOption('all', this.i18n.t('settings.general.noteToRecord.options.all'))
                .addOption('crt', this.i18n.t('settings.general.noteToRecord.options.crt'))
                .setValue(this.plugin.settings.noteToRecord)
                .onChange(async (value) => {
                    this.plugin.settings.noteToRecord = value;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(tabContent)
            .setName(this.i18n.t('settings.general.autoRecordInterval.name'))
            .setDesc(this.createMultiLineDesc('settings.general.autoRecordInterval.desc'))
            .addText(text => text
                .setPlaceholder(this.i18n.t('settings.general.autoRecordInterval.placeholder'))
                .setValue(this.plugin.settings.autoRecordInterval)
                .onChange(async (value) => {
                    this.plugin.settings.autoRecordInterval = value;
                    await this.plugin.saveSettings();
                })
            );

        new Setting(tabContent)
        .setName(this.i18n.t('settings.general.resetSettings.name'))
        .setDesc(this.i18n.t('settings.general.resetSettings.desc'))
        .addButton(btn => btn
                .setButtonText(this.i18n.t('settings.general.resetSettings.button'))
                .then(markButtonDestructive)
                //.setIcon('alert-triangle')
                .onClick(() => this.confirmReset())
            );
    }

    private confirmReset(){
        new ConfirmationModal(
              this.app,
              "Are you sure to reset all settings of wordflow tracker?",
              () => this.resetSettings()
            ).open();
    }
    
    private async resetSettings() {
        try {
            this.plugin.settings = Object.assign({}, DEFAULT_SETTINGS)
            await this.plugin.saveSettings();
            new Notice(this.i18n.t('notices.settingsReset'), 3000);
            await sleep(100);
            this.display();
        } catch (error) {
            console.error("Could not reset settings:", error);
            new Notice(this.i18n.t('notices.settingsResetFailed'), 0);
        }
    }
}

// ========================================
// 记录器管理标签页
// ========================================
export class RecordersTab extends WordflowSubSettingsTab {
    public activeRecorderIndex = -1;
    private settingsContainer: HTMLElement;
    private PeriodicFolderComponent?: TextComponent;
	private SyntaxComponent?: TextAreaComponent;
    private InsertPlaceComponent?: DropdownComponent;
    private recordTypeOptions: Array<'table' | 'bulletList' | 'metadata'> = ['table', 'bulletList', 'metadata'];
    private rawSyntaxEditorIndexes: Set<number> = new Set();
    private metadataTotalVariables = ['totalEdits', 'totalWords', 'totalEditTime', 'totalReadTime', 'totalTime'];
    private metadataModifiedNoteVariables = ['editedWords', 'editedTimes', 'addedWords', 'deletedWords', 'changedWords', 'docWords', 'readEditTime', 'readTime', 'editTime', 'lastModifiedTime'];
    private noteRecordVariables = ['noteLink', 'modifiedNote', 'noteTitle', 'editedWords', 'editedTimes', 'addedWords', 'deletedWords', 'changedWords', 'docWords', 'readEditTime', 'readTime', 'editTime', 'editedPercentage', 'statBar', 'lastModifiedTime', 'comment', 'note', 'diff'];
    private notePathSyntaxOptions = ['${modifiedNote}', '[[${modifiedNote}]]', '[[${modifiedNote}|${noteTitle}]]'];
    private tableNotePathSyntaxOptions = ['${modifiedNote}', '[[${modifiedNote}]]', '[[${modifiedNote}\\|${noteTitle}]]'];

    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');
        const listContainer = tabContent.createDiv('wordflow-recorder-list');
        this.renderRecorderHeader(listContainer);

        for (let index = 0; index < this.getRecorderCount(); index++) {
            this.renderRecorderRow(listContainer, index);
        }

        const addRecorderContainer = tabContent.createDiv('wordflow-recorder-add-container');
        new ButtonComponent(addRecorderContainer)
            .setButtonText(this.i18n.t('settings.recorders.actions.add'))
            .setIcon('plus')
            .setTooltip(this.i18n.t('settings.recorders.actions.add'))
            .onClick(() => {
                void this.createNewRecorder();
            });
        return;

        this.container.empty();
        // Create recorder selection
        const recorderSelectionContainer = this.container.createDiv('recorder-selection-container');
        // Show currently active recorder
        let activeRecorderName = this.plugin.settings.name;
        if (this.activeRecorderIndex > 0) {
            activeRecorderName = this.plugin.settings.Recorders[this.activeRecorderIndex - 1].name;
        }

        const recorderActions = new Setting(recorderSelectionContainer)
            .setName(this.i18n.t('settings.recorders.currentRecorder.name'))
            .setDesc(this.createMultiLineDesc('settings.recorders.currentRecorder.desc'));
            // Only show rename/delete for additional recorders
        if (this.activeRecorderIndex > 0) {
            recorderActions
                .addButton(btn => btn
                    .setButtonText(this.i18n.t('settings.recorders.actions.delete'))
                    .setTooltip(this.i18n.t('settings.recorders.actions.delete'))
                    .setIcon('trash')
                    .then(markButtonDestructive)
                    .onClick(() => {
                        void this.removeRecorder(this.activeRecorderIndex - 1);
                    })
                );
        }

        recorderActions
            .addDropdown(dropdown => {
                // Add default recorder
                dropdown.addOption("0", this.plugin.settings.name);
                
                // Add additional recorders
                this.plugin.settings.Recorders.forEach((recorder, index) => {
                    dropdown.addOption((index + 1).toString(), recorder.name);
                });
                
                // Set current selection
                dropdown.setValue(this.activeRecorderIndex.toString());
                
                // Handle selection change
                dropdown.onChange(value => {
                    this.setActiveRecorder(parseInt(value));
                });
            })
            .addButton(btn => btn
                .setButtonText(this.i18n.t('settings.recorders.actions.rename'))
                .setIcon('pencil')
                .setTooltip(this.i18n.t('settings.recorders.actions.rename'))
                .onClick(() => {
                    void this.renameRecorder(this.activeRecorderIndex -1);
                })
            )
            .addButton(btn => btn
                .setButtonText(this.i18n.t('settings.recorders.actions.add'))
                .setIcon('plus')
                .setTooltip(this.i18n.t('settings.recorders.actions.add'))
                //.setCta()
                .onClick( () => {
                    new ConfirmationModal(
                        this.app,
                        this.i18n.t('settings.recorders.confirmations.addRecorder'),
                        async () => { void this.createNewRecorder(); }
                    ).open()
                })
            );
            
        
        // Create title for settings section
        /*
        containerEl.createEl('h3', { 
            text: `⏺️${activeRecorderName} settings`,
            cls: 'recorder-settings-heading'
        });
        */
        // Another container that contains the specific settings per recorder 
        new Setting(this.container)
            .setName(`⚙️${activeRecorderName}`+ this.i18n.t('settings.recorders.recoderName'))
            .setHeading()
            .setClass('recorder-settings-heading')
        
        this.settingsContainer = this.container.createDiv('recorder-settings-container');
        this.displayRecorderSettings(this.activeRecorderIndex);
    }

    private setActiveRecorder(index: number) {
        this.activeRecorderIndex = index;
        this.display();
    }

    private getRecorderCount(): number {
        return this.plugin.settings.Recorders.length + 1;
    }

    private getRecorderSettings(index: number): WordflowRecorderConfigs {
        return index === 0 ? this.plugin.settings : this.plugin.settings.Recorders[index - 1];
    }

    private getRecorderInstance(index: number): DataRecorder {
        return this.plugin.recorderManager.getRecorders()[index];
    }

    private renderRecorderHeader(container: HTMLElement): void {
        const headerRow = container.createDiv('wordflow-recorder-summary-header');
        headerRow.createDiv('wordflow-recorder-summary-header-spacer');
        headerRow.createDiv({
            cls: 'wordflow-recorder-summary-heading',
            text: this.i18n.t('settings.recorders.summary.nameTooltip')
        });
        headerRow.createDiv({
            cls: 'wordflow-recorder-summary-heading',
            text: this.i18n.t('settings.recorders.periodicNote.type.name')
        }).setAttr('title', this.i18n.t('settings.recorders.summary.targetTooltip'));
        headerRow.createDiv({
            cls: 'wordflow-recorder-summary-heading',
            text: this.i18n.t('settings.recorders.recordingContents.recordType.name')
        }).setAttr('title', this.i18n.t('settings.recorders.summary.recordTypeTooltip'));
        headerRow.createDiv('wordflow-recorder-summary-header-spacer');
        headerRow.createDiv('wordflow-recorder-summary-header-spacer');
    }

    private stopRecorderSummaryToggle(container: HTMLElement): void {
        ['click', 'mousedown', 'touchstart'].forEach((eventName) => {
            container.addEventListener(eventName, (evt) => evt.stopPropagation());
        });
    }

    private renderRecorderRow(container: HTMLElement, index: number): void {
        const settings = this.getRecorderSettings(index);
        const recorderInstance = this.getRecorderInstance(index);
        const rowContainer = container.createDiv('wordflow-recorder-item');
        const summaryRow = rowContainer.createDiv('wordflow-recorder-summary-row');
        const isExpanded = this.activeRecorderIndex === index;

        summaryRow.addEventListener('click', (evt: MouseEvent) => {
            const target = evt.target as HTMLElement;
            if (target.closest('input, select, button, textarea, .checkbox-container, .clickable-icon')) return;
            this.activeRecorderIndex = this.activeRecorderIndex === index ? -1 : index;
            this.display();
        });

        const expandContainer = summaryRow.createDiv('wordflow-recorder-summary-expand');
        expandContainer.setAttribute('aria-label', isExpanded ? this.i18n.t('settings.recorders.summary.collapse') : this.i18n.t('settings.recorders.summary.expand'));
        setIcon(expandContainer, isExpanded ? 'chevron-down' : 'chevron-right');

        const nameContainer = summaryRow.createDiv('wordflow-recorder-summary-name');
        nameContainer.setAttr('data-label', this.i18n.t('settings.recorders.summary.nameTooltip'));
        nameContainer.setAttr('title', this.i18n.t('settings.recorders.summary.nameTooltip'));
        this.stopRecorderSummaryToggle(nameContainer);
        const nameInput = new TextComponent(nameContainer)
            .setValue(settings.name);
        nameInput.inputEl.setAttr('title', this.i18n.t('settings.recorders.summary.nameTooltip'));
        nameInput.onChange(async (value) => {
                settings.name = value.trim() || this.getFallbackRecorderName(index);
                await this.plugin.saveSettings();
                recorderInstance.loadSettings();
                await this.plugin.Widget?.updateUIandData();
            });

        const targetContainer = summaryRow.createDiv('wordflow-recorder-summary-target');
        targetContainer.setAttr('data-label', this.i18n.t('settings.recorders.periodicNote.type.name'));
        targetContainer.setAttr('title', this.i18n.t('settings.recorders.summary.targetTooltip'));
        this.stopRecorderSummaryToggle(targetContainer);
        const targetDropdown = new DropdownComponent(targetContainer);
        this.populateTargetDropdown(targetDropdown, settings.periodicNoteType);
        targetDropdown.selectEl.setAttr('title', this.i18n.t('settings.recorders.summary.targetTooltip'));
        targetDropdown.onChange(async (value) => {
            settings.periodicNoteType = value;
            if (!isPeriodicRecorderTarget(value)) {
                settings.recordType = 'metadata';
                settings.insertPlace = 'yaml';
            } else if (!this.canUseRecordType(settings, index, settings.recordType)) {
                const available = this.getAvailableRecordTypes(settings, index);
                if (available.length > 0) settings.recordType = available[0];
            }
            await this.plugin.saveSettings();
            recorderInstance.loadSettings();
            this.display();
        });

        const recordTypeContainer = summaryRow.createDiv('wordflow-recorder-summary-format');
        recordTypeContainer.setAttr('data-label', this.i18n.t('settings.recorders.recordingContents.recordType.name'));
        recordTypeContainer.setAttr('title', this.i18n.t('settings.recorders.summary.recordTypeTooltip'));
        this.stopRecorderSummaryToggle(recordTypeContainer);
        const recordTypeDropdown = new DropdownComponent(recordTypeContainer);
        this.populateRecordTypeDropdown(recordTypeDropdown, settings, index);
        recordTypeDropdown.selectEl.disabled = !isPeriodicRecorderTarget(settings.periodicNoteType);
        recordTypeDropdown.selectEl.setAttr('title', this.i18n.t('settings.recorders.summary.recordTypeTooltip'));
        recordTypeDropdown.onChange(async (value) => {
            const recordType = value;
            if (!this.canUseRecordType(settings, index, recordType)) {
                recordTypeDropdown.setValue(settings.recordType);
                return;
            }
            settings.recordType = recordType;
            await this.plugin.saveSettings();
            await this.updateSyntax(settings);
            await this.updateInsertPlace(settings);
            recorderInstance.loadSettings();
            this.display();
        });

        const enabledContainer = summaryRow.createDiv('wordflow-recorder-summary-enabled');
        enabledContainer.setAttr('data-label', this.i18n.t('settings.recorders.summary.enabledTooltip'));
        enabledContainer.setAttr('title', this.i18n.t('settings.recorders.summary.enabledTooltip'));
        this.stopRecorderSummaryToggle(enabledContainer);
        const enabledToggle = new ToggleComponent(enabledContainer)
            .setValue(settings.enabled ?? true);
        enabledToggle.toggleEl.setAttr('title', this.i18n.t('settings.recorders.summary.enabledTooltip'));
        enabledToggle.onChange(async (value) => {
                settings.enabled = value;
                await this.plugin.saveSettings();
                recorderInstance.loadSettings();
                await this.plugin.Widget?.updateAll();
            });

        if (index > 0) {
            const deleteContainer = summaryRow.createDiv('wordflow-recorder-summary-delete');
            deleteContainer.setAttr('data-label', this.i18n.t('settings.recorders.actions.delete'));
            this.stopRecorderSummaryToggle(deleteContainer);
            new ButtonComponent(deleteContainer)
                .setIcon('trash')
                .setTooltip(this.i18n.t('settings.recorders.actions.delete'))
                .then(markButtonDestructive)
                .onClick(() => {
                    void this.removeRecorder(index - 1);
                });
        } else {
            const deleteContainer = summaryRow.createDiv('wordflow-recorder-summary-delete');
            deleteContainer.setAttr('data-label', this.i18n.t('settings.recorders.actions.delete'));
        }

        const currentConflictOwner = this.getRecordTypeConflictOwner(
            settings,
            index,
            settings.recordType
        );
        if (currentConflictOwner && isPeriodicRecorderTarget(settings.periodicNoteType)) {
            rowContainer.createDiv({
                cls: 'wordflow-recorder-conflict-hint',
                text: this.i18n.t('settings.recorders.summary.conflict', {
                    recordType: this.getRecordTypeLabel(settings.recordType),
                    recorder: currentConflictOwner
                })
            });
        }

        if (isExpanded) {
            this.settingsContainer = rowContainer.createDiv('recorder-settings-container');
            if (isPeriodicRecorderTarget(settings.periodicNoteType)) {
                this.createRecorderSettingsUI(settings, recorderInstance, index);
            } else {
                this.renderModifiedNoteSettings(this.settingsContainer, settings, recorderInstance, index);
            }
        }
    }

    private getFallbackRecorderName(index: number): string {
        return index === 0 ? DEFAULT_SETTINGS.name : `Recorder ${index}`;
    }

    private populateTargetDropdown(dropdown: DropdownComponent, currentValue: string): void {
        for (const type of RECORDER_TARGET_TYPES) {
            dropdown.addOption(type, this.getTargetLabel(type));
        }
        dropdown.setValue(currentValue || DEFAULT_SETTINGS.periodicNoteType);
    }

    private populateRecordTypeDropdown(dropdown: DropdownComponent, settings: WordflowRecorderConfigs, index: number): void {
        for (const recordType of this.recordTypeOptions) {
            const ownerName = this.getRecordTypeConflictOwner(settings, index, recordType);
            const label = this.getRecordTypeLabel(recordType);
            dropdown.addOption(recordType, ownerName ? this.i18n.t('settings.recorders.summary.recordTypeUsedBy', { recordType: label, recorder: ownerName }) : label);
            const option = dropdown.selectEl.querySelector(`option[value="${recordType}"]`);
            if (option instanceof HTMLOptionElement && ownerName) option.disabled = true;
        }
        dropdown.setValue(settings.recordType);
    }

    private getTargetLabel(type: string): string {
        switch (type) {
            case 'daily note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.daily');
            case 'weekly note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.weekly');
            case 'monthly note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.monthly');
            case 'quarterly note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.quarterly');
            case 'semesterly note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.semesterly');
            case 'yearly note':
                return this.i18n.t('settings.recorders.periodicNote.type.options.yearly');
            case 'modified note':
                return this.i18n.t('settings.recorders.target.options.modifiedNote');
            default:
                return type;
        }
    }

    private getRecordTypeLabel(recordType: string): string {
        switch (recordType) {
            case 'table':
                return this.i18n.t('settings.recorders.recordingContents.recordType.options.table');
            case 'bulletList':
                return this.i18n.t('settings.recorders.recordingContents.recordType.options.bulletList');
            case 'metadata':
                return this.i18n.t('settings.recorders.recordingContents.recordType.options.metadata');
            default:
                return recordType;
        }
    }

    private getRecordNoteKey(settings: WordflowRecorderConfigs): string {
        if (!isPeriodicRecorderTarget(settings.periodicNoteType)) return `target:${settings.periodicNoteType}`;
        const folderMode = settings.enableDynamicFolder ? 'dynamic' : 'static';
        const folder = settings.periodicNoteFolder || '';
        const format = settings.periodicNoteFormat || DEFAULT_SETTINGS.periodicNoteFormat;
        return `${folderMode}|${folder}|${format}`;
    }

    private getRecordTypeConflictOwner(settings: WordflowRecorderConfigs, index: number, recordType: string): string | null {
        if (!isPeriodicRecorderTarget(settings.periodicNoteType)) return recordType === 'metadata' ? null : settings.name;
        const targetKey = this.getRecordNoteKey(settings);
        for (let otherIndex = 0; otherIndex < this.getRecorderCount(); otherIndex++) {
            if (otherIndex === index) continue;
            const otherSettings = this.getRecorderSettings(otherIndex);
            if (!isPeriodicRecorderTarget(otherSettings.periodicNoteType)) continue;
            if (this.getRecordNoteKey(otherSettings) !== targetKey) continue;
            if (otherSettings.recordType === recordType) {
                return otherSettings.name;
            }
        }
        return null;
    }

    private canUseRecordType(settings: WordflowRecorderConfigs, index: number, recordType: string): boolean {
        return this.getRecordTypeConflictOwner(settings, index, recordType) === null;
    }

    private getAvailableRecordTypes(settings: WordflowRecorderConfigs, index: number): Array<'table' | 'bulletList' | 'metadata'> {
        if (!isPeriodicRecorderTarget(settings.periodicNoteType)) return ['metadata'];
        return this.recordTypeOptions.filter(recordType => this.canUseRecordType(settings, index, recordType));
    }

    private getUnavailableRecordTypeLabels(settings: WordflowRecorderConfigs, index: number): string[] {
        return this.recordTypeOptions
            .filter(recordType => !this.canUseRecordType(settings, index, recordType))
            .map(recordType => `${this.getRecordTypeLabel(recordType)} (${this.getRecordTypeConflictOwner(settings, index, recordType)})`);
    }

    private renderModifiedNotePlaceholder(container: HTMLElement): void {
        this.createRecorderSectionHeading(container, this.i18n.t('settings.recorders.modifiedNote.name'));
    }

    private renderModifiedNoteScopeSetting(container: HTMLElement, settings: WordflowRecorderConfigs, recorderInstance: DataRecorder): void {
        let scopePreviewText: HTMLSpanElement;
        new Setting(container)
            .setName(this.i18n.t('settings.recorders.modifiedNote.scope.name'))
            .setDesc(createFragment(f => {
                const fragment = this.createMultiLineDesc('settings.recorders.modifiedNote.scope.desc');
                f.appendChild(fragment);
                f.createEl('br');
                scopePreviewText = f.createSpan({ cls: 'wordflow-setting-previewText' });
                scopePreviewText.setText(this.getModifiedNoteScopeValidationText(settings.modifiedNoteScopeFolder));
            }))
            .addText(text => {
                text
                    .setPlaceholder(this.i18n.t('settings.recorders.modifiedNote.scope.placeholder'))
                    .setValue(settings.modifiedNoteScopeFolder || '')
                    .onChange(async (value) => {
                        settings.modifiedNoteScopeFolder = value.trim() ? normalizePath(value.trim()) : '';
                        scopePreviewText.setText(this.getModifiedNoteScopeValidationText(settings.modifiedNoteScopeFolder));
                        await this.plugin.saveSettings();
                        recorderInstance.loadSettings();
                    });
                new FolderSuggest(this.app, text.inputEl, async (folderPath) => {
                    settings.modifiedNoteScopeFolder = normalizePath(folderPath);
                    text.setValue(settings.modifiedNoteScopeFolder);
                    scopePreviewText.setText(this.getModifiedNoteScopeValidationText(settings.modifiedNoteScopeFolder));
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                });
            });
    }

    private renderTimeFormatInNoteSetting(container: HTMLElement, settings: WordflowRecorderConfigs, recorderInstance: DataRecorder): void {
        let timeFormatPreviewText: HTMLSpanElement;
        new Setting(container)
            .setName(this.i18n.t('settings.recorders.modifiedNote.timeFormatInNote.name'))
            .setDesc(createFragment(f => {
                f.appendText(this.i18n.t('settings.recorders.modifiedNote.timeFormatInNote.desc'));
                f.createEl('br');
                f.appendText(this.i18n.t('settings.recorders.modifiedNote.timeFormatInNote.preview'));

                timeFormatPreviewText = f.createSpan({ cls: 'wordflow-setting-previewText' });
                const format = settings.timeFormatInNote ?? DEFAULT_SETTINGS.timeFormatInNote;
                const validationError = getDateValidationErrorResult(format, this.plugin.i18n);
                timeFormatPreviewText.setText(validationError || moment().format(format));
            }))
            .addText(text => text
                .setPlaceholder(DEFAULT_SETTINGS.timeFormatInNote)
                .setValue(settings.timeFormatInNote ?? DEFAULT_SETTINGS.timeFormatInNote)
                .onChange(async (value) => {
                    settings.timeFormatInNote = value !== '' ? value : DEFAULT_SETTINGS.timeFormatInNote;
                    const validationError = getDateValidationErrorResult(settings.timeFormatInNote, this.plugin.i18n);
                    timeFormatPreviewText.setText(validationError || moment().format(settings.timeFormatInNote));
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                }));
    }

    private getModifiedNoteScopeValidationText(scopeFolder: string): string {
        if (!scopeFolder) return this.i18n.t('settings.recorders.modifiedNote.scope.validation.allVault');
        return this.app.vault.getFolderByPath(scopeFolder)
            ? this.i18n.t('settings.recorders.modifiedNote.scope.validation.valid', { folder: scopeFolder })
            : this.i18n.t('settings.recorders.modifiedNote.scope.validation.invalid', { folder: scopeFolder });
    }

    private renderModifiedNoteSettings(container: HTMLElement, settings: WordflowRecorderConfigs, recorderInstance: DataRecorder, index: number): void {
        this.renderModifiedNotePlaceholder(container);
        this.renderModifiedNoteScopeSetting(container, settings, recorderInstance);
        this.createRecorderSectionHeading(container, this.i18n.t('settings.recorders.recordingContents.heading'));

        const previewContainer = container.createDiv('wordflow-syntax-preview-container');
        previewContainer.createDiv({
            text: this.i18n.t('settings.recorders.recordingContents.syntax.preview'),
            cls: 'wordflow-syntax-preview-label'
        });
        previewContainer.createDiv('wordflow-syntax-preview-content');

        if (this.isRawSyntaxEditor(index)) {
            const syntaxSetting = new Setting(container)
                .setClass('wordflow-raw-syntax-setting')
                .setName(this.i18n.t('settings.recorders.recordingContents.syntax.name'))
                .setDesc(this.createMultiLineDesc('settings.recorders.recordingContents.syntax.desc'))
                .addButton(btn => {
                    btn.setIcon('pencil')
                    .setTooltip(this.i18n.t('settings.recorders.structured.usePropertyEditor'))
                    .onClick(() => {
                        this.rawSyntaxEditorIndexes.delete(index);
                        this.display();
                    });
                    btn.buttonEl.addClass('wordflow-syntax-mode-toggle');
                })
                .addTextArea(text => {
                    text.setValue(this.getMetadataSyntax(settings));
                    text.onChange((value) => {
                        this.setMetadataSyntax(settings, value);
                        void this.plugin.saveSettings();
                        recorderInstance.loadSettings();
                        void this.updateSyntaxPreview(settings, previewContainer, value);
                    });
                });
            makeMultilineTextSetting(syntaxSetting);
            container.insertBefore(syntaxSetting.settingEl, previewContainer);
            void this.updateSyntaxPreview(settings, previewContainer);
            return;
        }

        const editorEl = this.renderStructuredSyntaxEditor(container, settings, recorderInstance, index, previewContainer);
        container.insertBefore(editorEl, previewContainer);
        void this.updateSyntaxPreview(settings, previewContainer);
        
        this.renderTimeFormatInNoteSetting(container, settings, recorderInstance);
    }

    private createRecorderSectionHeading(container: HTMLElement, text: string): HTMLElement {
        return container.createDiv({
            cls: 'wordflow-recorder-section-heading',
            text
        });
    }

    private isRawSyntaxEditor(index: number): boolean {
        return this.rawSyntaxEditorIndexes.has(index);
    }

    private getMetadataVariables(settings: WordflowRecorderConfigs): string[] {
        return isPeriodicRecorderTarget(settings.periodicNoteType)
            ? this.metadataTotalVariables
            : this.metadataModifiedNoteVariables;
    }

    private getMetadataSyntax(settings: WordflowRecorderConfigs): string {
        return isPeriodicRecorderTarget(settings.periodicNoteType)
            ? settings.metadataSyntax
            : (settings.modifiedNoteMetadataSyntax ?? DEFAULT_SETTINGS.modifiedNoteMetadataSyntax);
    }

    private setMetadataSyntax(settings: WordflowRecorderConfigs, syntax: string): void {
        if (isPeriodicRecorderTarget(settings.periodicNoteType)) {
            settings.metadataSyntax = syntax;
            return;
        }
        settings.modifiedNoteMetadataSyntax = syntax;
    }

    private getDefaultMetadataPairs(settings: WordflowRecorderConfigs): Array<{ key: string; variable: string }> {
        const defaultSyntax = isPeriodicRecorderTarget(settings.periodicNoteType)
            ? DEFAULT_SETTINGS.metadataSyntax
            : DEFAULT_SETTINGS.modifiedNoteMetadataSyntax;
        return this.parseMetadataPairsFromSyntax(defaultSyntax, this.getMetadataVariables(settings));
    }

    private parseMetadataSyntax(settings: WordflowRecorderConfigs): Array<{ key: string; variable: string }> {
        const pairs = this.parseMetadataPairsFromSyntax(this.getMetadataSyntax(settings), this.getMetadataVariables(settings));

        return pairs.length > 0 ? pairs : this.getDefaultMetadataPairs(settings);
    }

    private parseMetadataPairsFromSyntax(syntax: string, variables: string[]): Array<{ key: string; variable: string }> {
        const availableVariables = new Set(['', ...variables]);
        return syntax
            .split('\n')
            .map(line => line.trim())
            .filter(line => line.length > 0)
            .map(line => {
                const match = line.match(/^([^:]+):\s*(?:\$\{([^}]+)\})?\s*$/);
                if (!match) return null;
                return {
                    key: match[1].trim(),
                    variable: (match[2] ?? '').trim()
                };
            })
            .filter((pair): pair is { key: string; variable: string } => pair !== null)
            .filter(pair => availableVariables.has(pair.variable));
    }

    private hasDuplicateNames(names: string[]): boolean {
        const seenNames = new Set<string>();
        for (const name of names) {
            const normalizedName = name.trim();
            if (!normalizedName) continue;
            if (seenNames.has(normalizedName)) return true;
            seenNames.add(normalizedName);
        }
        return false;
    }

    private createDuplicateNameWarning(container: HTMLElement, names: string[]): HTMLElement {
        const warning = container.createDiv('wordflow-duplicate-property-warning');
        warning.setText(this.i18n.t('settings.recorders.structured.duplicatePropertyName'));
        this.updateDuplicateNameWarning(warning, names);
        return warning;
    }

    private updateDuplicateNameWarning(warning: HTMLElement, names: string[]): void {
        warning.toggleClass('is-hidden', !this.hasDuplicateNames(names));
    }

    private metadataPairsToSyntax(pairs: Array<{ key: string; variable: string }>): string {
        return pairs
            .filter(pair => pair.key.trim())
            .map(pair => pair.variable.trim() ? `${pair.key.trim()}: \${${pair.variable.trim()}}` : `${pair.key.trim()}:`)
            .join('\n');
    }

    private getVariableSyntax(variable: string): string {
        if (variable === '') return '';
        if (variable === 'noteLink') return '[[${modifiedNote}|${noteTitle}]]';
        return `\${${variable}}`;
    }

    private getTableVariableSyntax(variable: string): string {
        if (variable === '') return '';
        if (variable === 'noteLink') return '[[${modifiedNote}\\|${noteTitle}]]';
        return `\${${variable}}`;
    }

    private parseVariableFromSyntax(value: string): string {
        if (value.includes('[[${modifiedNote}\\|${noteTitle}]]') || value.includes('[[${modifiedNote}|${noteTitle}]]')) return 'noteLink';
        const match = value.match(/\$\{([^}]+)\}/);
        return match ? match[1] : value.trim();
    }

    private getVariableLabel(variable: string): string {
        if (variable === '') return '';
        return variable === 'noteLink' ? '[[${modifiedNote}|${noteTitle}]]' : `\${${variable}}`;
    }

    private getRecordVariableOptions(currentVariable?: string): string[] {
        const variables = this.noteRecordVariables.filter(variable => variable !== 'noteLink' && variable !== 'modifiedNote' && variable !== 'noteTitle');
        if (currentVariable === 'noteLink' || currentVariable === 'modifiedNote' || currentVariable === 'noteTitle') return variables;
        return currentVariable && !variables.includes(currentVariable) ? [...variables, currentVariable] : variables;
    }

    private getDefaultTableColumns(): Array<{ label: string; variable: string }> {
        return [
            { label: 'Note', variable: 'noteLink' },
            { label: 'Edited Words', variable: 'editedWords' },
            { label: 'Focused', variable: 'readEditTime' }
        ];
    }

    private splitMarkdownTableRow(row: string): string[] {
        const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
        const cells: string[] = [];
        let currentCell = '';
        for (let index = 0; index < trimmed.length; index++) {
            const char = trimmed[index];
            if (char === '|' && trimmed[index - 1] !== '\\') {
                cells.push(currentCell.trim());
                currentCell = '';
            } else {
                currentCell += char;
            }
        }
        cells.push(currentCell.trim());
        return cells;
    }

    private parseTableSyntax(settings: WordflowRecorderConfigs): Array<{ label: string; variable: string }> {
        const lines = settings.tableSyntax.split('\n').map(line => line.trim()).filter(Boolean);
        if (lines.length < 3) return this.getDefaultTableColumns();
        const headers = this.splitMarkdownTableRow(lines[0]).filter(Boolean);
        const values = this.splitMarkdownTableRow(lines[2]);
        if (!headers.length || headers.length !== values.length) return this.getDefaultTableColumns();
        return headers.map((label, index) => ({
            label,
            variable: this.parseVariableFromSyntax(values[index] ?? '')
        }));
    }

    private normalizeTableColumns(columns: Array<{ label: string; variable: string }>): Array<{ label: string; variable: string }> {
        const normalized = columns.length > 0 ? [...columns] : this.getDefaultTableColumns();
        normalized[0] = {
            label: normalized[0]?.label?.trim() || 'Note',
            variable: this.tableNotePathSyntaxOptions.includes(normalized[0]?.variable) ? normalized[0].variable : this.getTableVariableSyntax(normalized[0]?.variable || 'noteLink')
        };
        return normalized.map((column, index) => index === 0 ? column : {
            label: column.label,
            variable: column.variable === 'noteLink' || column.variable === 'modifiedNote' || column.variable === 'noteTitle'
                ? 'editedWords'
                : column.variable
        });
    }

    private tableColumnsToSyntax(columns: Array<{ label: string; variable: string }>): string {
        const safeColumns = this.normalizeTableColumns(columns).filter(column => column.label.trim());
        const header = `| ${safeColumns.map(column => column.label.trim()).join(' | ')} |`;
        const separator = `| ${safeColumns.map(() => '---').join(' | ')} |`;
        const values = `| ${safeColumns.map((column, index) => index === 0 ? column.variable : this.getVariableSyntax(column.variable)).join(' | ')} |`;
        return [header, separator, values].join('\n');
    }

    private getNextTableColumnName(columns: Array<{ label: string; variable: string }>): string {
        return this.getNextUniqueName(this.i18n.t('settings.recorders.structured.newColumn'), columns.map(column => column.label));
    }

    private getNextUniqueName(baseName: string, existingNames: string[]): string {
        const normalizedNames = new Set(existingNames.map(name => name.trim()).filter(Boolean));
        let suffix = 1;
        while (normalizedNames.has(`${baseName} ${suffix}`)) suffix++;
        return `${baseName} ${suffix}`;
    }

    private getDefaultBulletItems(): Array<{ label: string; variable: string; indent: number }> {
        return [
            { label: 'Edits', variable: 'editedTimes', indent: 1 },
            { label: 'Edited Words', variable: 'editedWords', indent: 1 },
            { label: 'Focused Time', variable: 'readEditTime', indent: 1 }
        ];
    }

    private parseBulletNoteItem(settings: WordflowRecorderConfigs): { label: string; value: string } {
        const firstLine = settings.bulletListSyntax
            .split('\n')
            .find(line => /^-\s+/.test(line));
        const content = firstLine?.replace(/^\s*-\s+/, '').trim() ?? '';
        const directValue = this.notePathSyntaxOptions.find(option => content === option);
        if (directValue) return { label: '', value: directValue };
        const labeledValue = this.notePathSyntaxOptions.find(option => content.endsWith(option));
        if (!labeledValue) return { label: '', value: '[[${modifiedNote}|${noteTitle}]]' };
        const label = content.substring(0, content.length - labeledValue.length).trim().replace(/:$/, '').trim();
        return { label, value: labeledValue };
    }

    private parseBulletSyntax(settings: WordflowRecorderConfigs): Array<{ label: string; variable: string; indent: number }> {
        const items = settings.bulletListSyntax
            .split('\n')
            .map(line => {
                const match = line.match(/^(\s*)-\s+(.+)$/);
                return match ? { rawIndent: Math.floor(match[1].length / 4), indent: Math.max(1, Math.floor(match[1].length / 4)), content: match[2].trim() } : null;
            })
            .filter((line): line is { rawIndent: number; indent: number; content: string } => line !== null && line.rawIndent > 0 && line.content.includes(':'))
            .map(line => {
                const colonIndex = line.content.indexOf(':');
                return {
                    label: line.content.substring(0, colonIndex).trim(),
                    variable: this.parseVariableFromSyntax(line.content.substring(colonIndex + 1).trim()),
                    indent: line.indent
                };
            });
        return items.length > 0 ? items : this.getDefaultBulletItems();
    }

    private bulletItemsToSyntax(noteItem: { label: string; value: string }, items: Array<{ label: string; variable: string; indent: number }>): string {
        const safeItems = items.filter(item => item.label.trim());
        const notePrefix = noteItem.label.trim() ? `${noteItem.label.trim().replace(/:$/, '')}: ` : '';
        const childLines = safeItems.map(item => {
            const valueSyntax = item.variable.trim() ? ` ${this.getVariableSyntax(item.variable)}` : '';
            return `${'    '.repeat(Math.max(1, item.indent))}- ${item.label.trim()}:${valueSyntax}`;
        });
        return [`- ${notePrefix}${noteItem.value}`, ...childLines].join('\n');
    }

    private renderMetadataPropertyEditor(
        container: HTMLElement,
        settings: WordflowRecorderConfigs,
        recorderInstance: DataRecorder,
        index: number,
        previewContainer: HTMLElement
    ): HTMLElement {
        let pairs = this.parseMetadataSyntax(settings);
        const editorContainer = container.createDiv('wordflow-metadata-property-editor');
        const topBar = editorContainer.createDiv('wordflow-structured-syntax-topbar');
        const header = topBar.createDiv('wordflow-metadata-property-header');
        header.createSpan({ text: this.i18n.t('settings.recorders.structured.propertyName') });
        header.createSpan({ text: this.i18n.t('settings.recorders.structured.value') });
        const headerActions = header.createSpan({ cls: 'wordflow-structured-syntax-header-action' });
        const rawButton = new ButtonComponent(headerActions)
            .setButtonText('</>')
            .setTooltip(this.i18n.t('settings.recorders.structured.useRawSyntax'))
            .onClick(() => {
                this.rawSyntaxEditorIndexes.add(index);
                this.display();
            });
        rawButton.buttonEl.addClass('wordflow-syntax-mode-toggle');

        const savePairs = async () => {
            this.setMetadataSyntax(settings, this.metadataPairsToSyntax(pairs));
            await this.plugin.saveSettings();
            recorderInstance.loadSettings();
            void this.updateSyntaxPreview(settings, previewContainer);
        };

        const variables = this.getMetadataVariables(settings);
        pairs.forEach((pair, pairIndex) => {
            const row = editorContainer.createDiv('wordflow-metadata-property-row');
            new TextComponent(row)
                .setValue(pair.key)
                .setPlaceholder(this.i18n.t('settings.recorders.structured.propertyNamePlaceholder'))
                .onChange(async (value) => {
                    pairs[pairIndex].key = value;
                    await savePairs();
                    this.updateDuplicateNameWarning(duplicateWarning, pairs.map(pair => pair.key));
                });

            const variableDropdown = new DropdownComponent(row);
            const variableOptions = ['', ...(variables.includes(pair.variable) || pair.variable === '' ? variables : [...variables, pair.variable])];
            for (const variable of variableOptions) {
                variableDropdown.addOption(variable, variable === '' ? '' : `\${${variable}}`);
            }
            variableDropdown
                .setValue(pair.variable)
                .onChange(async (value) => {
                    pairs[pairIndex].variable = value;
                    await savePairs();
                });

            new ButtonComponent(row)
                .setIcon('trash')
                .setTooltip(this.i18n.t('settings.recorders.actions.delete'))
                .onClick(async () => {
                    pairs = pairs.filter((_, currentIndex) => currentIndex !== pairIndex);
                    if (pairs.length === 0) pairs = this.getDefaultMetadataPairs(settings);
                    await savePairs();
                    this.display();
                });
        });

        const actions = editorContainer.createDiv('wordflow-metadata-property-actions');
        new ButtonComponent(actions)
            .setButtonText(this.i18n.t('settings.recorders.structured.addProperty'))
            .onClick(async () => {
                pairs.push({
                    key: this.getNextUniqueName(this.i18n.t('settings.recorders.structured.newProperty'), pairs.map(pair => pair.key)),
                    variable: ''
                });
                await savePairs();
                this.display();
            });

        const duplicateWarning = this.createDuplicateNameWarning(editorContainer, pairs.map(pair => pair.key));
        return editorContainer;
    }

    private renderBulletListSyntaxEditor(
        container: HTMLElement,
        settings: WordflowRecorderConfigs,
        recorderInstance: DataRecorder,
        index: number,
        previewContainer: HTMLElement
    ): HTMLElement {
        const noteItem = this.parseBulletNoteItem(settings);
        let pairs = this.parseBulletSyntax(settings);
        const editorContainer = container.createDiv('wordflow-structured-syntax-editor');
        const topBar = editorContainer.createDiv('wordflow-structured-syntax-topbar');
        const header = topBar.createDiv('wordflow-structured-syntax-header');
        header.createSpan({ text: this.i18n.t('settings.recorders.structured.itemLabel') });
        header.createSpan({ text: this.i18n.t('settings.recorders.structured.value') });
        const headerActions = header.createSpan({ cls: 'wordflow-structured-syntax-header-action' });
        const rawButton = new ButtonComponent(headerActions)
            .setButtonText('</>')
            .setTooltip(this.i18n.t('settings.recorders.structured.useRawSyntax'))
            .onClick(() => {
                this.rawSyntaxEditorIndexes.add(index);
                this.display();
            });
        rawButton.buttonEl.addClass('wordflow-syntax-mode-toggle');

        const savePairs = async () => {
            settings.bulletListSyntax = this.bulletItemsToSyntax(noteItem, pairs);
            await this.plugin.saveSettings();
            recorderInstance.loadSettings();
            void this.updateSyntaxPreview(settings, previewContainer);
        };

        const noteRow = editorContainer.createDiv('wordflow-structured-syntax-row wordflow-bullet-note-row');
        new TextComponent(noteRow)
            .setValue(noteItem.label)
            .setPlaceholder('')
            .onChange(async (value) => {
                noteItem.label = value;
                await savePairs();
            });
        const notePathDropdown = new DropdownComponent(noteRow);
        for (const option of this.notePathSyntaxOptions) {
            notePathDropdown.addOption(option, option);
        }
        notePathDropdown
            .setValue(noteItem.value)
            .onChange(async (value) => {
                noteItem.value = value;
                await savePairs();
            });
        noteRow.createSpan();

        pairs.forEach((pair, pairIndex) => {
            const row = editorContainer.createDiv('wordflow-structured-syntax-row');
            row.style.paddingLeft = `${Math.max(1, pair.indent) * 18}px`;
            new TextComponent(row)
                .setValue(pair.label)
                .setPlaceholder(this.i18n.t('settings.recorders.structured.itemLabelPlaceholder'))
                .onChange(async (value) => {
                    pairs[pairIndex].label = value;
                    await savePairs();
                    this.updateDuplicateNameWarning(duplicateWarning, pairs.map(pair => pair.label));
                });

            const variableDropdown = new DropdownComponent(row);
            const variableOptions = ['', ...this.getRecordVariableOptions(pair.variable)];
            const selectedVariable = variableOptions.includes(pair.variable) ? pair.variable : variableOptions[0];
            if (pair.variable !== selectedVariable) pair.variable = selectedVariable;
            for (const variable of variableOptions) {
                variableDropdown.addOption(variable, variable === '' ? '' : this.getVariableLabel(variable));
            }
            variableDropdown
                .setValue(selectedVariable)
                .onChange(async (value) => {
                    pairs[pairIndex].variable = value;
                    await savePairs();
                });

            const rowActions = row.createDiv('wordflow-row-icon-actions');
            new ButtonComponent(rowActions)
                .setIcon('indent-decrease')
                .setTooltip(this.i18n.t('settings.recorders.structured.decreaseIndent'))
                .onClick(async () => {
                    pairs[pairIndex].indent = Math.max(1, pairs[pairIndex].indent - 1);
                    await savePairs();
                    this.display();
                });
            new ButtonComponent(rowActions)
                .setIcon('indent-increase')
                .setTooltip(this.i18n.t('settings.recorders.structured.increaseIndent'))
                .onClick(async () => {
                    pairs[pairIndex].indent = pairs[pairIndex].indent + 1;
                    await savePairs();
                    this.display();
                });
            new ButtonComponent(rowActions)
                .setIcon('trash')
                .setTooltip(this.i18n.t('settings.recorders.actions.delete'))
                .onClick(async () => {
                    pairs = pairs.filter((_, currentIndex) => currentIndex !== pairIndex);
                    await savePairs();
                    this.display();
                });
        });

        const actions = editorContainer.createDiv('wordflow-structured-syntax-actions');
        new ButtonComponent(actions)
            .setButtonText(this.i18n.t('settings.recorders.structured.addItem'))
            .onClick(async () => {
                pairs.push({
                    label: this.getNextUniqueName(this.i18n.t('settings.recorders.structured.newItem'), pairs.map(pair => pair.label)),
                    variable: '',
                    indent: 1
                });
                await savePairs();
                this.display();
            });

        const duplicateWarning = this.createDuplicateNameWarning(editorContainer, pairs.map(pair => pair.label));
        return editorContainer;
    }

    private renderTableSyntaxEditor(
        container: HTMLElement,
        settings: WordflowRecorderConfigs,
        recorderInstance: DataRecorder,
        index: number,
        previewContainer: HTMLElement
    ): HTMLElement {
        let columns = this.normalizeTableColumns(this.parseTableSyntax(settings));
        const editorContainer = container.createDiv('wordflow-table-syntax-editor');
        const topBar = editorContainer.createDiv('wordflow-table-syntax-topbar');
        topBar.createDiv({ cls: 'wordflow-table-syntax-title', text: this.i18n.t('settings.recorders.structured.table') });
        const rawButton = new ButtonComponent(topBar)
            .setButtonText('</>')
            .setTooltip(this.i18n.t('settings.recorders.structured.useRawSyntax'))
            .onClick(() => {
                this.rawSyntaxEditorIndexes.add(index);
                this.display();
            });
        rawButton.buttonEl.addClass('wordflow-syntax-mode-toggle');

        const tableWrapper = editorContainer.createDiv('wordflow-table-syntax-wrapper');

        const saveColumns = async () => {
            columns = this.normalizeTableColumns(columns);
            settings.tableSyntax = this.tableColumnsToSyntax(columns);
            await this.plugin.saveSettings();
            recorderInstance.loadSettings();
            void this.updateSyntaxPreview(settings, previewContainer);
        };

        const renderTable = () => {
            tableWrapper.empty();
            const tableLayout = tableWrapper.createDiv('wordflow-table-syntax-layout');
            tableLayout.style.setProperty('--wordflow-table-column-count', String(columns.length));
            const table = tableLayout.createEl('table');
            const thead = table.createEl('thead');
            const headerRow = thead.createEl('tr');
            columns.forEach((column, columnIndex) => {
                const th = headerRow.createEl('th');
                const headerCell = th.createDiv('wordflow-table-syntax-header-cell');
                new TextComponent(headerCell)
                    .setValue(column.label)
                    .setPlaceholder(this.i18n.t('settings.recorders.structured.columnNamePlaceholder'))
                    .onChange(async (value) => {
                        columns[columnIndex].label = value;
                        await saveColumns();
                        this.updateDuplicateNameWarning(duplicateWarning, columns.map(column => column.label));
                    });
            });

            const tbody = table.createEl('tbody');
            const valueRow = tbody.createEl('tr');
            columns.forEach((column, columnIndex) => {
                const td = valueRow.createEl('td');
                const variableDropdown = new DropdownComponent(td);
                const variableOptions = columnIndex === 0
                    ? this.tableNotePathSyntaxOptions
                    : ['', ...this.getRecordVariableOptions(column.variable)];
                const selectedVariable = variableOptions.includes(column.variable) ? column.variable : variableOptions[0];
                if (column.variable !== selectedVariable) column.variable = selectedVariable;
                for (const variable of variableOptions) {
                    variableDropdown.addOption(variable, columnIndex === 0 ? variable : (variable === '' ? '' : this.getVariableLabel(variable)));
                }
                variableDropdown
                    .setValue(selectedVariable)
                    .onChange(async (value) => {
                        columns[columnIndex].variable = value;
                        await saveColumns();
                    });
            });

            const addColumnContainer = tableLayout.createDiv('wordflow-table-add-column-cell');
            new ButtonComponent(addColumnContainer)
                .setIcon('plus')
                .setTooltip(this.i18n.t('settings.recorders.structured.addColumn'))
                .onClick(async () => {
                    columns.push({
                        label: this.getNextTableColumnName(columns),
                        variable: ''
                    });
                    await saveColumns();
                    renderTable();
                    this.updateDuplicateNameWarning(duplicateWarning, columns.map(column => column.label));
                });

            const deleteRow = tableWrapper.createDiv('wordflow-table-delete-row');
            deleteRow.style.setProperty('--wordflow-table-column-count', String(columns.length));
            columns.forEach((_column, columnIndex) => {
                const deleteCell = deleteRow.createDiv('wordflow-table-delete-cell');
                if (columnIndex === 0) return;
                new ButtonComponent(deleteCell)
                    .setIcon('trash')
                    .setTooltip(this.i18n.t('settings.recorders.actions.delete'))
                    .onClick(async () => {
                        columns = columns.filter((_, currentIndex) => currentIndex !== columnIndex);
                        await saveColumns();
                        renderTable();
                        this.updateDuplicateNameWarning(duplicateWarning, columns.map(column => column.label));
                    });
            });
        };

        const duplicateWarning = this.createDuplicateNameWarning(editorContainer, columns.map(column => column.label));
        renderTable();
        return editorContainer;
    }

    private renderStructuredSyntaxEditor(
        container: HTMLElement,
        settings: WordflowRecorderConfigs,
        recorderInstance: DataRecorder,
        index: number,
        previewContainer: HTMLElement
    ): HTMLElement {
        if (settings.recordType === 'metadata') {
            return this.renderMetadataPropertyEditor(container, settings, recorderInstance, index, previewContainer);
        }
        if (settings.recordType === 'table') {
            return this.renderTableSyntaxEditor(container, settings, recorderInstance, index, previewContainer);
        }
        return this.renderBulletListSyntaxEditor(container, settings, recorderInstance, index, previewContainer);
    }

    private async createNewRecorder() {
        // Create new recorder with default settings and unique ID
        const newId = `recorder-${Date.now()}`;
        const newRecorder: RecorderConfig = {
            id: newId,
            name: `Recorder ${this.plugin.settings.Recorders.length + 1}`,
            enabled: true,
            enableDynamicFolder: DEFAULT_SETTINGS.enableDynamicFolder,
            modifiedNoteScopeFolder: DEFAULT_SETTINGS.modifiedNoteScopeFolder,
            periodicNoteFolder: DEFAULT_SETTINGS.periodicNoteFolder,
            periodicNoteFormat: DEFAULT_SETTINGS.periodicNoteFormat,
            periodicNoteType: DEFAULT_SETTINGS.periodicNoteType,
            templatePlugin: DEFAULT_SETTINGS.templatePlugin,
            templateFilePath: DEFAULT_SETTINGS.templateFilePath,
            templateDateFormat: DEFAULT_SETTINGS.templateDateFormat,
            templateTimeFormat: DEFAULT_SETTINGS.templateTimeFormat,
            recordType: DEFAULT_SETTINGS.recordType,
            tableSyntax: DEFAULT_SETTINGS.tableSyntax,
            bulletListSyntax: DEFAULT_SETTINGS.bulletListSyntax,
            metadataSyntax: DEFAULT_SETTINGS.metadataSyntax,
            modifiedNoteMetadataSyntax: DEFAULT_SETTINGS.modifiedNoteMetadataSyntax,
            timeFormat: DEFAULT_SETTINGS.timeFormat,
            timeFormatInNote: DEFAULT_SETTINGS.timeFormatInNote,
            sortBy: DEFAULT_SETTINGS.sortBy,
            isDescend: DEFAULT_SETTINGS.isDescend,
            insertPlace: DEFAULT_SETTINGS.insertPlace,
            insertPlaceStart: DEFAULT_SETTINGS.insertPlaceStart,
            insertPlaceEnd: DEFAULT_SETTINGS.insertPlaceEnd
        };

        const newIndex = this.plugin.settings.Recorders.length + 1;
        const availableRecordTypes = this.getAvailableRecordTypes(newRecorder, newIndex);
        if (availableRecordTypes.length > 0) {
            newRecorder.recordType = availableRecordTypes[0];
            if (newRecorder.recordType === 'metadata') {
                newRecorder.insertPlace = 'yaml';
            }
        }

        this.plugin.settings.Recorders.push(newRecorder);
        await this.plugin.saveSettings();
        
        // Create a new recorder instance
        const recorder = new DataRecorder(this.plugin, this.plugin.trackerMap, newRecorder);
        this.plugin.recorderManager.addRecorder(recorder);
        
        // Update widget dropdown to reflect new recorder
        if (this.plugin.Widget) {
            await this.plugin.Widget.updateAll();
        }
        
        // Expand the new recorder row
        this.activeRecorderIndex = this.plugin.settings.Recorders.length;
        this.display();
    }	

    private async renameRecorder(index: number) {
        if (index == -1) { // for default recorder
            const modal = new RecorderRenameModal(
                this.app, 
                this.plugin.settings.name,
                async (newName) => {
                    this.plugin.settings.name = newName;
                    await this.plugin.saveSettings();
                    
                    // Update widget dropdown to reflect renamed recorder
                    if (this.plugin.Widget) {
                        await this.plugin.Widget.updateUIandData();
                    }
                    
                    this.display();
                });
            modal.open();
        } 
        else {
            const recorder = this.plugin.settings.Recorders[index];
            const modal = new RecorderRenameModal(this.app, recorder.name, async (newName) => {
                this.plugin.settings.Recorders[index].name = newName;
                await this.plugin.saveSettings();
                
                // Update widget dropdown to reflect renamed recorder
                if (this.plugin.Widget) {
                    await this.plugin.Widget.updateUIandData();
                }
                
                this.display();
            });
            modal.open();
        }
    }
    
    private async removeRecorder(index: number) {
        const modal = new ConfirmationModal(
            this.app,
            this.i18n.t('settings.recorders.confirmations.deleteRecorder', { name: this.plugin.settings.Recorders[index].name }),
            async () => {
                // Remove recorder config
                this.plugin.settings.Recorders.splice(index, 1);
                

                // Remove recorder instance
                this.plugin.recorderManager.removeRecorder(index + 1);

                // Reset active tab if needed
                if (this.activeRecorderIndex > this.plugin.settings.Recorders.length) {
                    this.activeRecorderIndex = 0;
                }
                
                // Update widget dropdown to reflect removed recorder
                if (this.plugin.Widget) {
                    await this.plugin.Widget.updateAll();
                }

                await this.plugin.saveSettings();
                this.display();
            }
        );
        modal.open();
    }

    private displayRecorderSettings(index: number) {
        this.settingsContainer.empty();
        
        // Get the correct settings object based on the active index
        let settings: WordflowRecorderConfigs;
        let recorderInstance: DataRecorder;
        const recorders = this.plugin.recorderManager.getRecorders();
        
        if (index === 0) {
            // Default recorder uses main settings
            settings = this.plugin.settings;
            recorderInstance = recorders[0];
        } else {
            // Additional recorders use their own config
            settings = this.plugin.settings.Recorders[index - 1];
            recorderInstance = recorders[index];
        }
        
        // Display all settings using the selected configuration
        this.createRecorderSettingsUI(settings, recorderInstance, index);
    }
    
    private createRecorderSettingsUI(settings: WordflowRecorderConfigs, recorderInstance: DataRecorder, index: number) {
        const container = this.settingsContainer; // do not use containerEl, instead, use container to pass the new container element

        //container.classList.add('wordflow-setting-tab'); // for styles.css

        let periodicFolderPreviewText: HTMLSpanElement;
        this.createRecorderSectionHeading(container, this.i18n.t('settings.recorders.periodicNote.heading'));
        new Setting(container)
            .setName(this.i18n.t('settings.recorders.periodicNote.folder.name'))
            .setDesc(createFragment(f => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.recorders.periodicNote.folder.desc');
                f.appendChild(fragment);
                f.createEl('br');
                f.appendText(settings.enableDynamicFolder ? this.i18n.t('settings.recorders.periodicNote.folder.dynamicEnabled') : this.i18n.t('settings.recorders.periodicNote.folder.dynamicDisabled'));

                periodicFolderPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                })
                periodicFolderPreviewText.setText(
                    (settings.enableDynamicFolder)? moment().format(settings.periodicNoteFolder)
                                                  : settings.periodicNoteFolder)
            }))
            .addToggle(t => {
                const toggle = t;
                toggle
                    .setTooltip('Enable dynamic folder in moment.js format')
                    .setValue(settings.enableDynamicFolder)
                    .onChange(async (value) => {
                        const actualValue = settings.enableDynamicFolder;
                        if (value === actualValue) return;
                        toggle.setValue(actualValue);

                        new ConfirmationModal(
                            this.app,
                            this.i18n.t('settings.recorders.periodicNote.folder.confirmToggle'),
                            async () => {
                                settings.enableDynamicFolder = value;
                                periodicFolderPreviewText.setText(
                                    (settings.enableDynamicFolder)? moment().format(settings.periodicNoteFolder)
                                                                  : settings.periodicNoteFolder)
                                await this.plugin.saveSettings();
                                recorderInstance.loadSettings();
                                const placeholder = (value)? this.i18n.t('settings.recorders.periodicNote.folder.placeholderDynamic'): this.i18n.t('settings.recorders.periodicNote.folder.placeholderStatic');
                                this.PeriodicFolderComponent?.setPlaceholder(placeholder);
                                toggle.setValue(value);
                            }
                        ).open();
                    })
            })
            .addText(text => {
                this.PeriodicFolderComponent = text;
                text
                .setValue(settings.periodicNoteFolder)
                .setPlaceholder(settings.enableDynamicFolder ? this.i18n.t('settings.recorders.periodicNote.folder.placeholderDynamic') : this.i18n.t('settings.recorders.periodicNote.folder.placeholderStatic'))
                .onChange(async (value) => {
                    settings.periodicNoteFolder = (value == '')? value: normalizePath(value);
                    periodicFolderPreviewText.setText(
                        (settings.enableDynamicFolder)? moment().format(settings.periodicNoteFolder)
                                                      : settings.periodicNoteFolder)
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
                new FolderSuggest(this.app, text.inputEl, async (folderPath) => {
                    settings.periodicNoteFolder = normalizePath(folderPath);
                    text.setValue(settings.periodicNoteFolder);
                    periodicFolderPreviewText.setText(settings.periodicNoteFolder);
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                });
            });

        let periodicNoteFormatPreviewText: HTMLSpanElement;
        new Setting(container)
            .setName(this.i18n.t('settings.recorders.periodicNote.format.name'))
            .setDesc(createFragment(f => {
                // Use the new multi-line format with inline links
                const fragment = this.createMultiLineDesc('settings.recorders.periodicNote.format.desc');
                f.appendChild(fragment);
                f.createEl('br');
                f.appendText(this.i18n.t('settings.recorders.periodicNote.format.preview'));

                periodicNoteFormatPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                const validationError = getDateValidationErrorResult(settings.periodicNoteFormat, this.plugin.i18n);
                periodicNoteFormatPreviewText.setText(validationError || moment().format(settings.periodicNoteFormat) + '.md');
            }))
            .addText(text => text
                .setPlaceholder('YYYY-MM-DD')
                .setValue(settings.periodicNoteFormat)
                .onChange(async (value) => {
                    settings.periodicNoteFormat = (value !== '')? value: DEFAULT_SETTINGS.periodicNoteFormat;
                    
                    // Validate format and show error if invalid
                    const validationError = getDateValidationErrorResult(settings.periodicNoteFormat, this.plugin.i18n);
                    periodicNoteFormatPreviewText.setText(validationError || moment().format(settings.periodicNoteFormat) + '.md');
                    
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );

        let templatePluginPreviewText: HTMLSpanElement
        new Setting(container)
            .setName(this.i18n.t('settings.recorders.templatePlugin.name'))
            .setDesc(createFragment(f => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.recorders.templatePlugin.desc');
                f.appendChild(fragment);
                f.createEl('br');

                templatePluginPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                if(settings.templatePlugin == 'none') {
                    let templaterPluginEnabled = false;
                    //@ts-expect-error
                    if (this.app.plugins.getPlugin("templater-obsidian")) {
                        //@ts-expect-error
                        templaterPluginEnabled = this.app.plugins.getPlugin("templater-obsidian")._loaded;
                    }
                    templatePluginPreviewText.setText(
                    this.i18n.t('settings.recorders.templatePlugin.validation.templaterEnabled') + (templaterPluginEnabled ?'✅':'❌'));
                } else {
                    templatePluginPreviewText.setText('');
                }
            }))
            .addDropdown(d => {
                this.InsertPlaceComponent = d;
                d.addOption('none', this.i18n.t('settings.recorders.templatePlugin.options.none'));
                d.addOption('Templates', this.i18n.t('settings.recorders.templatePlugin.options.templates'));
                d.setValue(settings.templatePlugin)
                .onChange(async (value) => {
                    settings.templatePlugin = value;
                    await this.plugin.saveSettings();
                    // change validation check if value changed
                    if(settings.templatePlugin == 'none') {
                        let templaterPluginEnabled = false;
                        //@ts-expect-error
                        if (this.app.plugins.getPlugin("templater-obsidian")) {
                            //@ts-expect-error
                            templaterPluginEnabled = this.app.plugins.getPlugin("templater-obsidian")._loaded;
                        }
                        templatePluginPreviewText.setText(
                        this.i18n.t('settings.recorders.templatePlugin.validation.templaterEnabled') + (templaterPluginEnabled ?'✅':'❌'));
                    } else {
                        templatePluginPreviewText.setText('');
                    }
                    // Show or hide subsettings based on dropdown value
                    this.toggleTemplatePluginSettings(value === 'Templates');
                    recorderInstance.loadSettings();
                })
            });

        const templatePluginSettingsContainer = container.createDiv();
        templatePluginSettingsContainer.id = "wordflow-recorder-templatePlugin-settings";
        // Add custom CSS to remove separation between settings
        templatePluginSettingsContainer.addClass('wordflow-recorder-templatePlugin-container');
        // Initially set visibility based on current value
        this.toggleTemplatePluginSettings(settings.templatePlugin === 'Templates');

        let templateFilePathPreviewText: HTMLSpanElement;
        new Setting(templatePluginSettingsContainer)
            .setName(this.i18n.t('settings.recorders.templatePlugin.filePath.name'))
            .setDesc(createFragment((f) => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.recorders.templatePlugin.filePath.desc');
                f.appendChild(fragment);
                f.createEl('br');
                f.appendText('Input template file founded: ');

                templateFilePathPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                templateFilePathPreviewText.setText(
                    this.app.vault.getAbstractFileByPath(settings.templateFilePath) ? this.i18n.t('settings.recorders.templatePlugin.filePath.validation.found') : this.i18n.t('settings.recorders.templatePlugin.filePath.validation.notFound'));
            }))
            .addText(text => text
                .setPlaceholder(this.i18n.t('settings.recorders.templatePlugin.filePath.placeholder'))
                .setValue(settings.templateFilePath)
                .onChange(async (value) => {
                    settings.templateFilePath = normalizePath(value);
                    templateFilePathPreviewText.setText(
                        this.app.vault.getAbstractFileByPath(settings.templateFilePath) ? this.i18n.t('settings.recorders.templatePlugin.filePath.validation.found') : this.i18n.t('settings.recorders.templatePlugin.filePath.validation.notFound'));
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );

        let templateDateFormatPreviewText: HTMLSpanElement;
        new Setting(templatePluginSettingsContainer)
            .setName(this.i18n.t('settings.recorders.templatePlugin.dateFormat.name'))
            .setDesc(createFragment((f) => {
                f.appendText(this.i18n.t('settings.recorders.templatePlugin.dateFormat.desc'));
                f.createEl('br');
                f.appendText(this.i18n.t('settings.recorders.templatePlugin.dateFormat.preview'));

                templateDateFormatPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                const validationError = getDateValidationErrorResult(settings.templateDateFormat, this.plugin.i18n);
                templateDateFormatPreviewText.setText(validationError || moment().format(settings.templateDateFormat));
            }))
            .addText(text => text
                .setPlaceholder('YYYY-MM-DD')
                .setValue(settings.templateDateFormat)
                .onChange(async (value) => {
                    settings.templateDateFormat = (value != '')? value: DEFAULT_SETTINGS.templateDateFormat;
                    
                    // Validate format and show error if invalid
                    const validationError = getDateValidationErrorResult(settings.templateDateFormat, this.plugin.i18n);
                    templateDateFormatPreviewText.setText(validationError || moment().format(settings.templateDateFormat));
                    
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );
        
        let templateTimeFormatPreviewText: HTMLSpanElement;
        new Setting(templatePluginSettingsContainer)
            .setName(this.i18n.t('settings.recorders.templatePlugin.timeFormat.name'))
            .setDesc(createFragment((f) => {
                f.appendText(this.i18n.t('settings.recorders.templatePlugin.timeFormat.desc'));
                f.createEl('br');
                f.appendText(this.i18n.t('settings.recorders.templatePlugin.timeFormat.preview'));

                templateTimeFormatPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // 添加自定义CSS类
                });
                const validationError = getDateValidationErrorResult(settings.templateTimeFormat, this.plugin.i18n);
                templateTimeFormatPreviewText.setText(validationError || moment().format(settings.templateTimeFormat));
            }))
            .addText(text => text
                .setPlaceholder('HH:mm')
                .setValue(settings.templateTimeFormat)
                .onChange(async (value) => {
                    settings.templateTimeFormat = (value != '')? value: DEFAULT_SETTINGS.templateTimeFormat;
                    
                    // Validate format and show error if invalid
                    const validationError = getDateValidationErrorResult(settings.templateTimeFormat, this.plugin.i18n);
                    templateTimeFormatPreviewText.setText(validationError || moment().format(settings.templateTimeFormat));
                    
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );

        this.createRecorderSectionHeading(container, this.i18n.t('settings.recorders.recordingContents.heading'));
        
        // Store original syntax for comparison
        let originalSyntax = '';
        let currentSyntax = '';  // Track current (unsaved) syntax separately
        switch (settings.recordType) {
            case 'table': 
                originalSyntax = settings.tableSyntax;
                currentSyntax = settings.tableSyntax;
                break;
            case 'bulletList': 
                originalSyntax = settings.bulletListSyntax;
                currentSyntax = settings.bulletListSyntax;
                break;
            case 'metadata': 
                originalSyntax = this.getMetadataSyntax(settings);
                currentSyntax = this.getMetadataSyntax(settings);
                break;
        }
        
        // Create preview container first so it can be referenced in blur handlers
        const previewContainer = container.createDiv('wordflow-syntax-preview-container');
        previewContainer.createDiv({ 
            text: this.i18n.t('settings.recorders.recordingContents.syntax.preview'), 
            cls: 'wordflow-syntax-preview-label' 
        });
        previewContainer.createDiv('wordflow-syntax-preview-content');
        
        if (!this.isRawSyntaxEditor(index)) {
            const editorEl = this.renderStructuredSyntaxEditor(container, settings, recorderInstance, index, previewContainer);
            container.insertBefore(editorEl, previewContainer);
            void this.updateSyntaxPreview(settings, previewContainer);
        } else {
            const syntaxSetting = new Setting(container)
                .setClass('wordflow-raw-syntax-setting')
                .setName(this.i18n.t('settings.recorders.recordingContents.syntax.name'))
                .setDesc(this.createMultiLineDesc('settings.recorders.recordingContents.syntax.desc'))
                .addButton(btn => {
                    btn.setIcon('pencil')
                    .setTooltip(this.i18n.t('settings.recorders.structured.usePropertyEditor'))
                    .onClick(() => {
                        this.rawSyntaxEditorIndexes.delete(index);
                        this.display();
                    });
                    btn.buttonEl.addClass('wordflow-syntax-mode-toggle');
                })
                .addTextArea(text => {
                    this.SyntaxComponent = text;
                    if (settings.recordType == 'table'){
                        text.setValue(settings.tableSyntax);
                        text.onChange(async (value) => {
                            currentSyntax = value;
                            // Update preview with temporary syntax
                            void this.updateSyntaxPreview(settings, previewContainer, currentSyntax);
                        });
                        // Save on blur with confirmation if changed
                        text.inputEl.addEventListener('blur', () => { void (async () => {
                            await this.handleSyntaxBlur(settings, originalSyntax, currentSyntax, 'table', recorderInstance, previewContainer);
                            // Update originalSyntax and currentSyntax based on what was actually saved
                            if (settings.tableSyntax !== originalSyntax) {
                                // User confirmed - update both to new syntax
                                originalSyntax = settings.tableSyntax;
                                currentSyntax = settings.tableSyntax;
                            } else {
                                // User cancelled - reset currentSyntax to original
                                currentSyntax = originalSyntax;
                            }
                        })(); });
                    }
                    if (settings.recordType == 'bulletList'){
                        text.setValue(settings.bulletListSyntax);
                        text.onChange((value) => {
                            currentSyntax = value;
                            // Update preview with temporary syntax
                            void this.updateSyntaxPreview(settings, previewContainer, currentSyntax);
                        });
                        // Save on blur with confirmation if changed
                        text.inputEl.addEventListener('blur', () => { void (async () => {
                            await this.handleSyntaxBlur(settings, originalSyntax, currentSyntax, 'bulletList', recorderInstance, previewContainer);
                            // Update originalSyntax and currentSyntax based on what was actually saved
                            if (settings.bulletListSyntax !== originalSyntax) {
                                // User confirmed - update both to new syntax
                                originalSyntax = settings.bulletListSyntax;
                                currentSyntax = settings.bulletListSyntax;
                            } else {
                                // User cancelled - reset currentSyntax to original
                                currentSyntax = originalSyntax;
                            }
                        })(); });
                    }
                    if (settings.recordType == 'metadata'){
                        text.setValue(this.getMetadataSyntax(settings));
                        text.onChange((value) => {
                            // CRITICAL: Do NOT modify saved metadata syntax here!
                            // Store in temporary variable instead
                            currentSyntax = value;
                            // Update preview with temporary syntax (don't await for real-time updates)
                            void this.updateSyntaxPreview(settings, previewContainer, currentSyntax);
                        });
                        // Save on blur with confirmation if changed
                        text.inputEl.addEventListener('blur', () => { void (async () => {
                            await this.handleSyntaxBlur(settings, originalSyntax, currentSyntax, 'metadata', recorderInstance, previewContainer);
                            // Update originalSyntax and currentSyntax based on what was actually saved
                            const savedSyntax = this.getMetadataSyntax(settings);
                            if (savedSyntax !== originalSyntax) {
                                // User confirmed - update both to new syntax
                                originalSyntax = savedSyntax;
                                currentSyntax = savedSyntax;
                            } else {
                                // User cancelled - reset currentSyntax to original
                                currentSyntax = originalSyntax;
                            }
                        })(); });
                    }		
                });
        
            makeMultilineTextSetting(syntaxSetting);
        
            // Keep the editor above the preview in both raw and structured modes.
            container.insertBefore(syntaxSetting.settingEl, previewContainer);
        
            // Initial preview render
            void this.updateSyntaxPreview(settings, previewContainer);
        }

        new Setting(container)
            .setName(this.i18n.t('settings.recorders.recordingContents.insertPlace.name'))
            .setDesc(this.createMultiLineDesc('settings.recorders.recordingContents.insertPlace.desc'))
            .addDropdown(d => {
                this.InsertPlaceComponent = d;
                if (settings.recordType === 'metadata') {
                    d.addOption('yaml', this.i18n.t('settings.recorders.recordingContents.insertPlace.options.yaml'));
                } else {
                    d.addOption('bottom', this.i18n.t('settings.recorders.recordingContents.insertPlace.options.bottom'));
                    d.addOption('custom', this.i18n.t('settings.recorders.recordingContents.insertPlace.options.custom'));
                }
                d.setValue(settings.insertPlace)
                .onChange(async (value) => {
                    settings.insertPlace = value;
                    await this.plugin.saveSettings();
                    // Show or hide subsettings based on dropdown value
                    this.toggleCustomPositionSettings(value === 'custom');
                    recorderInstance.loadSettings();
                })
            });

        const customSettingsContainer = container.createDiv();
        customSettingsContainer.id = "wordflow-recorder-custom-position-settings";
        // Add custom CSS to remove separation between settings
        customSettingsContainer.addClass('wordflow-recorder-custom-position-container');
        // Initially set visibility based on current value
        this.toggleCustomPositionSettings(settings.insertPlace === 'custom');

        const insertPlaceStart = new Setting(customSettingsContainer)
            .setName(this.i18n.t('settings.recorders.recordingContents.insertPlace.startPosition.name'))
            .setDesc(this.i18n.t('settings.recorders.recordingContents.insertPlace.startPosition.desc'))
            .addTextArea(text => text
                .setValue(settings.insertPlaceStart || '')
                .setPlaceholder('Replace with your periodic note content that exist in the periodic note template.\nFor example: ## Modified Note')
                .onChange(async (value) => {
                    settings.insertPlaceStart = value;
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                }));
        const insertPlaceEnd = new Setting(customSettingsContainer)
            .setName(this.i18n.t('settings.recorders.recordingContents.insertPlace.endPosition.name'))
            .setDesc(this.i18n.t('settings.recorders.recordingContents.insertPlace.endPosition.desc'))
            .addTextArea(text => text
                .setValue(settings.insertPlaceEnd || '')
                .setPlaceholder('Replace with your periodic note content that exist in the periodic note template.\nFor example: ## The next title after \'## Modified Note\'. ')
                .onChange(async (value) => {
                    settings.insertPlaceEnd = value;
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                }));

        makeMultilineTextSetting(insertPlaceStart);
        makeMultilineTextSetting(insertPlaceEnd);

        const sortBySettingsContainer = container.createDiv();
        sortBySettingsContainer.id = "wordflow-recorder-sortby-settings";
        // Add custom CSS to remove separation between settings
        sortBySettingsContainer.addClass('wordflow-recorder-sortby-container');
        // Initially set visibility based on current value
        this.toggleSortByVisibility(settings.recordType !== 'metadata');

        new Setting(sortBySettingsContainer)
            .setName(this.i18n.t('settings.recorders.recordingContents.sortBy.name'))
            .setDesc(this.i18n.t('settings.recorders.recordingContents.sortBy.desc'))
            .addDropdown(d => d
                .addOption('lastModifiedTime', this.i18n.t('settings.recorders.recordingContents.sortBy.options.lastModifiedTime'))
                .addOption('editedWords', this.i18n.t('settings.recorders.recordingContents.sortBy.options.editedWords'))
                .addOption('editedTimes', this.i18n.t('settings.recorders.recordingContents.sortBy.options.editedTimes'))
                .addOption('editedPercentage', this.i18n.t('settings.recorders.recordingContents.sortBy.options.editedPercentage'))
                .addOption('modifiedNote', this.i18n.t('settings.recorders.recordingContents.sortBy.options.modifiedNote'))
                .addOption('editTime', this.i18n.t('settings.recorders.recordingContents.sortBy.options.editTime'))
                .setValue(settings.sortBy)
                .onChange(async (value) => {
                    settings.sortBy = value;
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            )
            .addDropdown(d => d
                .addOption('true', this.i18n.t('settings.recorders.recordingContents.sortBy.order.descend'))
                .addOption('false', this.i18n.t('settings.recorders.recordingContents.sortBy.order.ascend'))
                .setValue((settings.isDescend).toString())
                .onChange(async (value) => {
                    settings.isDescend = (value === 'true')?true:false;
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );

        const mTimeFormatSettingsContainer = container.createDiv();
        mTimeFormatSettingsContainer.id = "wordflow-recorder-mtime-format-settings";
        // Add custom CSS to remove separation between settings
        mTimeFormatSettingsContainer.addClass('wordflow-recorder-mtime-format-container');
        // Initially set visibility based on current value
        this.toggleMTimeVisibility(settings.recordType !== 'metadata');

        let mTimeFormatPreviewText: HTMLSpanElement;
        new Setting(mTimeFormatSettingsContainer)
            .setName(this.i18n.t('settings.recorders.recordingContents.timeFormat.name'))
            .setDesc(createFragment((f) => {
                f.appendText(this.i18n.t('settings.recorders.recordingContents.timeFormat.desc'));
                f.createEl('br');
                f.appendText(this.i18n.t('settings.recorders.recordingContents.timeFormat.preview'));

                mTimeFormatPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                const validationError = getDateValidationErrorResult(settings.timeFormat, this.plugin.i18n);
                mTimeFormatPreviewText.setText(validationError || moment().format(settings.timeFormat));
            }))
            .addText(text => text
                .setPlaceholder('YYYY-MM-DD | hh:mm')
                .setValue(settings.timeFormat)
                .onChange(async (value) => {
                    settings.timeFormat = (value != '')? value: DEFAULT_SETTINGS.timeFormat;
                    
                    // Validate format and show error if invalid
                    const validationError = getDateValidationErrorResult(settings.timeFormat, this.plugin.i18n);
                    mTimeFormatPreviewText.setText(validationError || moment().format(settings.timeFormat));
                    
                    await this.plugin.saveSettings();
                    recorderInstance.loadSettings();
                })
            );
    }

	private async handleSyntaxBlur(settings: WordflowRecorderConfigs, originalSyntax: string, currentSyntax: string, syntaxType: string, recorderInstance: DataRecorder, previewContainer: HTMLElement): Promise<void> {
		// Check if syntax actually changed
		if (originalSyntax === currentSyntax) {
			return; // No change, nothing to do
		}
		
		// Show confirmation modal with before/after comparison
		const modal = new SyntaxChangeConfirmationModal(
			this.app,
			this.plugin,
			settings,
			recorderInstance,
			originalSyntax,
			currentSyntax,
			syntaxType,
			async (confirmed: boolean) => {
				if (confirmed) {
					// User confirmed, save the changes to settings object
					switch (syntaxType) {
						case 'table':
							settings.tableSyntax = currentSyntax;
							break;
						case 'bulletList':
							settings.bulletListSyntax = currentSyntax;
							break;
						case 'metadata':
							this.setMetadataSyntax(settings, currentSyntax);
							break;
					}
					
					await this.plugin.saveSettings();
					recorderInstance.loadSettings();
					new Notice(this.i18n.t('notices.syntaxSaved'));
					// Refresh widget field dropdown so property.xxx fields re-evaluate
					if (this.plugin.Widget) {
						await this.plugin.Widget.updateUIandData();
					}
				} else {
					// User cancelled, revert textarea to original syntax
					if (this.SyntaxComponent) {
						this.SyntaxComponent.setValue(originalSyntax);
					}
				}
				
				// Update preview to show current state
				await this.updateSyntaxPreview(settings, previewContainer);
			}
		);
		
		modal.open();
	}

	private async updateSyntax(settings: WordflowRecorderConfigs) {
		if (!this.SyntaxComponent) return;
		switch (settings.recordType){
			case 'table': this.SyntaxComponent.setValue(settings.tableSyntax); break;
			case 'bulletList': this.SyntaxComponent.setValue(settings.bulletListSyntax); break;
			case 'metadata': this.SyntaxComponent.setValue(this.getMetadataSyntax(settings)); break;
		}
	}

	private async updateSyntaxPreview(settings: WordflowRecorderConfigs, previewContainer: HTMLElement, temporarySyntax?: string) {
		// Clear existing preview content
		const previewContent = previewContainer.querySelector('.wordflow-syntax-preview-content') as HTMLElement;
		if (!previewContent) return;
		
		previewContent.empty();
		
		// Get current syntax based on record type
		// Use temporary syntax if provided (during onChange), otherwise use saved syntax
		let syntax = '';
		if (temporarySyntax) {
			syntax = temporarySyntax;
		} else {
			switch (settings.recordType) {
				case 'table': syntax = settings.tableSyntax; break;
				case 'bulletList': syntax = settings.bulletListSyntax; break;
				case 'metadata': syntax = this.getMetadataSyntax(settings); break;
			}
		}
		
		// During syntax changes, only show sample data preview
		const previewText = this.generateSamplePreview(settings, syntax);
		this.renderPreview(settings, previewText, previewContent);
	}

	private generateSamplePreview(settings: WordflowRecorderConfigs, syntax: string): string {
		const sampleData = this.createSampleData(settings);
		
		// Replace placeholders with sample data
		let previewText = syntax;
		Object.entries(sampleData).forEach(([key, value]) => {
			const regex = new RegExp(`\\$\\{${key}\\}`, 'g');
			previewText = previewText.replace(regex, value);
		});

		// Replace ${property.xxx} with a sample value for preview
		previewText = previewText.replace(/\$\{property\.([\w.-]+)\}/g, (_, propKey: string) => {
			if (propKey === 'tags') return '🏷️example-tag';
			return `[${propKey}]`;
		});
		
		return previewText;
	}

	private createSampleData(settings: WordflowRecorderConfigs): Record<string, string> {
		return {
			modifiedNote: 'Folder/Example Note.md',
			noteTitle: 'Example Note',
			editedTimes: '50',
			editedWords: '1200',
            changedWords: '800',
            deletedWords: '200',
            addedWords: '1000',
			docWords: '2026',
			readEditTime: '25 min',
			readTime: '15 min',
			editTime: '10 min',
			editedPercentage: '59%',
            statBar: '<span class="stat-bar-container" data-origin-words="1926" data-deleted-words="20" data-added-words="100"><span class="stat-bar origin" style="width: 60%"></span><span class="stat-bar deleted" style="width: 11%"></span><span class="stat-bar added" style="width: 49%"></span></span>',
			lastModifiedTime: isPeriodicRecorderTarget(settings.periodicNoteType)? moment().format(settings.timeFormat): moment().format(settings.timeFormatInNote),
			comment: 'user comment that won\'t auto update',
			diff: this.plugin.settings.enableAIDiff ? 'AI summary of changes' : 'AI not enabled',
			totalEdits: '5',
			totalWords: '150',
			totalEditTime: '15 min',
			totalReadTime: '10 min',
			totalTime: '25 min'
		};
	}

	private renderPreview(settings: WordflowRecorderConfigs, previewText: string, previewContent: HTMLElement): void {
		// For metadata type, render as Obsidian-style properties panel
		if (settings.recordType === 'metadata') {
			const propertiesContainer = previewContent.createDiv({ cls: 'metadata-properties-container' });
			
			// Add "Properties" header
			const header = propertiesContainer.createDiv({ cls: 'metadata-properties-heading' });
			header.createEl('h4', { text: 'Properties' });
			
			// Parse and display properties
			const lines = previewText.split('\n').filter(line => line.trim());
			
			lines.forEach(line => {
				const colonIndex = line.indexOf(':');
				if (colonIndex > 0) {
					const propertyRow = propertiesContainer.createDiv({ cls: 'metadata-property' });
					const key = line.substring(0, colonIndex).trim();
					const value = line.substring(colonIndex + 1).trim();
					
					// Create property icon with proper alignment
					const iconContainer = propertyRow.createSpan({ cls: 'metadata-property-icon' });
					
					// Determine icon based on property type
					let iconName = 'binary'; // default for numbers
					if (value.includes('min') || value.includes('time')) {
						iconName = 'text';
					} else if (moment(value, settings.timeFormatInNote, true).isValid()){
                        iconName = 'clock';
                    }
					setIcon(iconContainer, iconName);
					
					// Property key
					propertyRow.createSpan({ text: key, cls: 'metadata-property-key' });
					
					// Property value
					propertyRow.createSpan({ text: value, cls: 'metadata-property-value' });
				}
			});
		} else {
			// For table and bulletList, use MarkdownRenderer
			// Use renderMarkdown (async) instead of render to properly render tables
			const renderComponent = new Component();
			void MarkdownRenderer.render(
				this.plugin.app,
				previewText,
				previewContent,
				'',
				renderComponent
			);
		}
	}

	
	private async updateInsertPlace(settings: WordflowRecorderConfigs): Promise<void>{
		if (!this.InsertPlaceComponent) return;
		this.InsertPlaceComponent.selectEl.textContent = '';
		if (settings.recordType == 'metadata'){
			this.InsertPlaceComponent.addOption('yaml', 'yaml/frontmatter');
			this.InsertPlaceComponent.setValue('yaml');
			settings.insertPlace = 'yaml';
		} else {
			this.InsertPlaceComponent.addOption('bottom', 'bottom');
			this.InsertPlaceComponent.addOption('custom', 'custom position');
			this.InsertPlaceComponent.setValue('bottom');
			settings.insertPlace = 'bottom';
		}
		this.toggleCustomPositionSettings(false);
		await this.plugin.saveSettings();
	}

    private toggleTemplatePluginSettings(show: boolean) {
        const templatePluginSettingsContainer = activeDocument.getElementById("wordflow-recorder-templatePlugin-settings");
        if (templatePluginSettingsContainer)
            templatePluginSettingsContainer.style.display = show ? "block" : "none";
    }

	private toggleCustomPositionSettings(show: boolean) {
        const customSettingsContainer = activeDocument.getElementById("wordflow-recorder-custom-position-settings");
        if (customSettingsContainer) {
            customSettingsContainer.style.display = show ? "block" : "none";
        }
    }

	private toggleSortByVisibility(show: boolean) {
        const sortBySettingsContainer = activeDocument.getElementById("wordflow-recorder-sortby-settings");
        if (sortBySettingsContainer) {
            sortBySettingsContainer.style.display = show ? "block" : "none";
        }
    }

	private toggleMTimeVisibility(show: boolean) {
        const mTimeFormatSettingsContainer = activeDocument.getElementById("wordflow-recorder-mtime-format-settings");
        if (mTimeFormatSettingsContainer) {
            mTimeFormatSettingsContainer.style.display = show ? "block" : "none";
        }
    }
}

// ========================================
// 计时器设置标签页
// ========================================
export class TimersTab extends WordflowSubSettingsTab {
    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');
/*
        new Setting(tabContent)
            .setName('Editing session threshold')
            .setDesc('Minimal editing time (in seconds) to count as a valid editing session')
            .addText(text => text
                .setPlaceholder('300')
                .setValue('300')
                .onChange(async (value) => {
                    // 这里可以添加具体的实现逻辑
                }));
*/
        new Setting(tabContent)
            .setName(this.i18n.t('settings.timers.idleInterval.name'))
            .setDesc(this.createMultiLineDesc('settings.timers.idleInterval.desc'))
            .addText(text => text
                .setPlaceholder(this.i18n.t('settings.timers.idleInterval.placeholder'))
                .setValue(this.plugin.settings.idleInterval)
                .onChange(async (value) => {
                    this.plugin.settings.idleInterval = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.timers.autoResumeFocusMode.name'))
            .setDesc(this.createMultiLineDesc('settings.timers.autoResumeFocusMode.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.autoResumeFocusMode)
                .onChange(async (value) => {
                    this.plugin.settings.autoResumeFocusMode = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.timers.useSecondInWidget.name'))
            .setDesc(this.createMultiLineDesc('settings.timers.useSecondInWidget.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.useSecondInWidget)
                .onChange(async (value) => {
                    this.plugin.settings.useSecondInWidget = value;
                    await this.plugin.saveSettings();
                    this.plugin.Widget?.updateCurrentData();
        }));
    }
}

// ========================================
// 侧边组件设置标签页
// ========================================
export class WidgetTab extends WordflowSubSettingsTab {
    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.enableOnLoad.name'))
            .setDesc(this.i18n.t('settings.widget.enableOnLoad.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.enableWidgetOnLoad)
                .onChange(async (value) => {
                    this.plugin.settings.enableWidgetOnLoad = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.showRibbonIcon.name'))
            .setDesc(this.i18n.t('settings.widget.showRibbonIcon.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.showWidgetRibbonIcon)
                .onChange(async (value) => {
                    this.plugin.settings.showWidgetRibbonIcon = value;
                    await this.plugin.saveSettings();
                }));
        
        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.defaultViewOnOpen.name'))
            .setDesc(this.createMultiLineDesc('settings.widget.defaultViewOnOpen.desc'))
            .addDropdown(d => d
                .addOption('file-list', this.i18n.t('widget.viewSwitcher.fileListView'))
                .addOption('tag-list', this.i18n.t('widget.viewSwitcher.tagListView'))
                .addOption('heatmap', this.i18n.t('widget.viewSwitcher.heatmapView'))
                .setValue(this.plugin.settings.defaultViewOnOpen)
                .onChange( async (value) => {
                    this.plugin.settings.defaultViewOnOpen = value;
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateData();
            }));

        let switchToFieldOnFocusPreviewText: HTMLSpanElement
        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.switchToFieldOnFocus.name'))
            .setDesc(createFragment(f => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.widget.switchToFieldOnFocus.desc');
                f.appendChild(fragment);
                f.createEl('br');

                switchToFieldOnFocusPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });

                const hasTimeField = this.plugin.Widget?.getFieldOptions().indexOf(this.plugin.settings.switchToFieldOnFocus);
                    if(this.plugin.settings.switchToFieldOnFocus !== 'disabled') {
                        switchToFieldOnFocusPreviewText.setText(
                        this.i18n.t('settings.widget.switchToFieldOnFocus.validation.hasField', { field: this.plugin.settings.switchToFieldOnFocus }) + ((hasTimeField && hasTimeField !== -1) ?': ✅':': ❌'));
                    } else switchToFieldOnFocusPreviewText.empty();
            }))
            .addDropdown(d => {
                d.addOption('disabled', this.i18n.t('settings.widget.switchToFieldOnFocus.options.disabled'));
                d.addOption('readTime', this.i18n.t('settings.widget.switchToFieldOnFocus.options.readTime'));
                d.addOption('readEditTime', this.i18n.t('settings.widget.switchToFieldOnFocus.options.readEditTime'));
                d.setValue(this.plugin.settings.switchToFieldOnFocus)
                .onChange(async (value) => {
                    this.plugin.settings.switchToFieldOnFocus = value;
                    await this.plugin.saveSettings();

                    const hasTimeField = this.plugin.Widget?.getFieldOptions().indexOf(this.plugin.settings.switchToFieldOnFocus);
                    if(value !== 'disabled') {
                        switchToFieldOnFocusPreviewText.setText(
                        this.i18n.t('settings.widget.switchToFieldOnFocus.validation.hasField', { field: this.plugin.settings.switchToFieldOnFocus }) + ((hasTimeField && hasTimeField !== -1) ?'✅':'❌'));
                    } else switchToFieldOnFocusPreviewText.empty();
                })
            });

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.fieldAlias.name'))
            .setDesc(this.i18n.t('settings.widget.fieldAlias.desc'))

        this.renderValueMappingSetting(tabContent, this.plugin.settings.fieldAlias, getAllRecorderFieldOptions(this.plugin));
        
        new Setting(tabContent).setName(this.i18n.t('settings.widget.randomColorGeneration')).setHeading();

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.colorGroupLightness.name'))
            .setDesc(this.i18n.t('settings.widget.colorGroupLightness.desc'))
            .addText(text => text
                .setPlaceholder(this.i18n.t('settings.widget.colorGroupLightness.placeholder'))
                .setValue(this.plugin.settings.colorGroupLightness)
                .onChange(async (value) => {
                    this.plugin.settings.colorGroupLightness = value;
                    await this.plugin.saveSettings();
                }));

        let colorGroupSaturationPreviewText: HTMLSpanElement
        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.colorGroupSaturation.name'))
            .setDesc(createFragment(f => {
                // Use multi-line content for the main description
                const fragment = this.createMultiLineDesc('settings.widget.colorGroupSaturation.desc');
                f.appendChild(fragment);
                f.createEl('br');

                colorGroupSaturationPreviewText = f.createSpan({
                    cls: 'wordflow-setting-previewText' // add custom CSS class
                });
                colorGroupSaturationPreviewText.setText(this.i18n.t('settings.widget.colorGroupSaturation.preview') + this.numArrayToString(this.plugin.settings.colorGroupSaturation));
            }))
            .addText(text => text
                .setPlaceholder('65 80')
                .setValue(this.numArrayToString(this.plugin.settings.colorGroupSaturation))
                .onChange(async (value) => {
                    this.plugin.settings.colorGroupSaturation = this.stringToNumArray(value);
                    await this.plugin.saveSettings();
                    colorGroupSaturationPreviewText.setText(this.i18n.t('settings.widget.colorGroupSaturation.preview') + this.numArrayToString(this.plugin.settings.colorGroupSaturation))
                }));
        
        new Setting(tabContent).setName(this.i18n.t('settings.widget.tagListView')).setHeading();

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.tagColors.name'))
            .setDesc(this.createMultiLineDesc('settings.widget.tagColors.desc'));

        this.renderTagColorSetting(tabContent, this.plugin.settings.tagColors);

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.tagColorHueRange.name'))
            .setDesc(this.i18n.t('settings.widget.tagColorHueRange.desc'))
            .addSlider(slider => slider
                .setLimits(10, 60, 10)
                .setValue(Math.max(10, Math.min(60, this.plugin.settings.tagColorHueRange)))
                .onChange(async (value) => {
                    this.plugin.settings.tagColorHueRange = value;
                    await this.plugin.saveSettings();
                    await this.plugin.Widget?.updateTagColorVariationSettings();
                }));

        new Setting(tabContent).setName(this.i18n.t('settings.widget.heatmapView')).setHeading();

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.heatmapBaseColor.name'))
            .setDesc(this.i18n.t('settings.widget.heatmapBaseColor.desc'))
            .addColorPicker(colorPicker => {
                colorPicker.setValue(this.plugin.settings.heatmapBaseColor || '#3366cc');
                colorPicker.onChange(async (value) => {
                    this.plugin.settings.heatmapBaseColor = value;
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateData();
                });
            });

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.heatmapGradientLevels.name'))
            .setDesc(this.i18n.t('settings.widget.heatmapGradientLevels.desc'))
            .addSlider(slider => {
                slider.setLimits(4, 10, 1);
                slider.setValue(this.plugin.settings.heatmapGradientLevels || 6);
                slider.onChange(async (value) => {
                    this.plugin.settings.heatmapGradientLevels = value;
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateData();
                });
            });

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.heatmapWeeksToShow.name'))
            .setDesc(this.i18n.t('settings.widget.heatmapWeeksToShow.desc'))
            .addSlider(slider => {
                slider.setLimits(5, 13, 1);
                slider.setValue(this.plugin.settings.heatmapWeeksToShow || 12);
                slider.onChange(async (value) => {
                    this.plugin.settings.heatmapWeeksToShow = value;
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateData();
                });
            });

        new Setting(tabContent)
            .setName(this.i18n.t('settings.widget.heatmapStartOfWeek.name'))
            .setDesc(this.i18n.t('settings.widget.heatmapStartOfWeek.desc'))
            .addDropdown(dropdown => {
                dropdown.addOption('0', this.i18n.t('settings.widget.heatmapStartOfWeek.sunday'));
                dropdown.addOption('1', this.i18n.t('settings.widget.heatmapStartOfWeek.monday'));
                dropdown.setValue(this.plugin.settings.heatmapStartOfWeek.toString());
                dropdown.onChange(async (value) => {
                    this.plugin.settings.heatmapStartOfWeek = parseInt(value);
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateData();
                });
            });
    }

    private renderValueMappingSetting(containerEl: HTMLElement, mappings: { key: string, value: string }[], availableOptions: string[]): void {
        const mappingsContainer = containerEl.createDiv('wordflow-widget-mappings-container');

        mappings.forEach((mapping, index) => {
            new Setting(mappingsContainer)
                .addDropdown(dropdown => {
                    if (availableOptions.length === 0) {
                        dropdown.addOption('', this.i18n.t('settings.widget.fieldAlias.noOptions'));
                        dropdown.setDisabled(true);
                    } else {
                        availableOptions.forEach(option => {
                            dropdown.addOption(option, option);
                        });
                    }
                    dropdown.setValue(mapping.value);
                    dropdown.onChange(async (value) => {
                        mappings[index].value = value;
                        await this.plugin.saveSettings();
                    });
                })
                .addText(text => {
                    text.setPlaceholder(this.i18n.t('settings.widget.fieldAlias.placeholder'));
                    text.setValue(mapping.key);
                    text.onChange(async (value) => {
                        mappings[index].key = value;
                        await this.plugin.saveSettings();
                        void this.plugin.Widget?.updateUIandData();
                    });
                })
                .addButton(button => {
                    button.setButtonText(this.i18n.t('settings.widget.fieldAlias.deleteButton'));
                    button.setIcon('trash');
                    button.onClick(async () => {
                        mappings.splice(index, 1);
                        await this.plugin.saveSettings();
                        // 刷新侧栏组件以更新字段显示名称
                        void this.plugin.Widget?.updateUIandData();
                        this.display(); // Re-render the settings tab to reflect changes
                    });
                });
        });

        new Setting(mappingsContainer)
            .addButton(button => {
                button.setButtonText(this.i18n.t('settings.widget.fieldAlias.addButton'));
                button.setIcon('plus');
                button.setCta();
                button.onClick(async () => {
                    mappings.push({ key: '', value: '' }); // Default new mapping
                    await this.plugin.saveSettings();
                    // 刷新侧栏组件以更新字段显示名称
                    void this.plugin.Widget?.updateUIandData();
                    this.display(); // Re-render the settings tab to reflect changes
                });
            });
    }

    private renderTagColorSetting(containerEl: HTMLElement, tagColors: TagColorConfig[]): void {
        const tagColorsContainer = containerEl.createDiv('wordflow-widget-tag-colors-container');

        tagColors.forEach((tagColor, index) => {
            const setting = new Setting(tagColorsContainer);
            
            // 创建标签输入容器（类似 Obsidian properties 的样式）
            const tagInputContainer = setting.controlEl.createDiv('tag-input-field');
            
            // 创建内联标签和输入框的容器
            const inputWrapper = tagInputContainer.createDiv('tag-input-wrapper');
            
            // 渲染已有标签（内联显示）
            this.renderInlineTags(inputWrapper, tagColor.tags || [], index, tagColors);
            
            // 创建输入框
            const input = inputWrapper.createEl('input', {
                type: 'text',
                placeholder: (tagColor.tags && tagColor.tags.length > 0) ? '' : this.i18n.t('settings.widget.tagColors.tagPlaceholder'),
                cls: 'tag-inline-input'
            });
            
            // 创建建议列表容器
            const suggestionsContainer = tagInputContainer.createDiv('tag-suggestions');
            suggestionsContainer.setCssProps({ display: 'none' });
            
            // 设置输入框事件
            this.setupInlineTagInput(input, suggestionsContainer, tagColor, index, tagColors, inputWrapper);
            
            // add tag group name input
            setting.addText(text => {
                text.setPlaceholder(this.i18n.t('settings.widget.tagColors.groupNamePlaceholder'))
                    .setValue(tagColor.groupName || '')
                    .onChange(async (value) => {
                        tagColors[index].groupName = value.trim() || undefined;
                        await this.plugin.saveSettings();
                        void this.plugin.Widget?.updateTagColors();
                    });
            });
            
            // 添加颜色选择器
            setting.addColorPicker(colorPicker => {
                const displayHex = tagColor.color || '#3366cc';
                colorPicker.setValue(displayHex);
                colorPicker.onChange(async (value) => {
                    // 保存完整的颜色值
                    tagColors[index].color = value;
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateTagColors();
                });
            });
            
            // 添加删除按钮
            setting.addButton(button => {
                button.setButtonText(this.i18n.t('settings.widget.tagColors.deleteButton'));
                button.setIcon('trash');
                button.onClick(async () => {
                    tagColors.splice(index, 1);
                    await this.plugin.saveSettings();
                    void this.plugin.Widget?.updateTagColors();
                    this.display();
                });
            });
        });

        new Setting(tagColorsContainer)
            .addButton(button => {
                button.setButtonText(this.i18n.t('settings.widget.tagColors.addButton'));
                button.setIcon('plus');
                button.setCta();
                
                if (tagColors.length >= 10) {
                    button.setDisabled(true);
                    button.setTooltip(this.i18n.t('settings.widget.tagColors.maxLimit') || 'Maximum 10 tag colors allowed');
                } else {
                    button.onClick(async () => {
                        tagColors.push({ tags: [], color: '#3366cc', groupName: undefined });
                        await this.plugin.saveSettings();
                        void this.plugin.Widget?.updateTagColors();
                        this.display();
                    });
                }
            });
    }

    private renderInlineTags(container: HTMLElement, tags: string[], configIndex: number, tagColors: TagColorConfig[]): void {
        // 清除现有的标签，但保留输入框
        const existingTags = container.querySelectorAll('.inline-tag-item');
        existingTags.forEach(tag => tag.remove());
        
        // 在输入框前插入标签
        const input = container.querySelector('.tag-inline-input');
        
        tags.forEach((tag, tagIndex) => {
            const tagEl = container.createDiv('inline-tag-item');
            if (input) {
                container.insertBefore(tagEl, input);
            } else {
                container.appendChild(tagEl);
            }
            
            tagEl.createSpan('inline-tag-text').textContent = tag;
            
            const removeBtn = tagEl.createEl('button', { cls: 'inline-tag-remove-btn' });
            removeBtn.textContent = '×';
            removeBtn.onclick = async (e) => {
                e.preventDefault();
                e.stopPropagation();
                tagColors[configIndex].tags.splice(tagIndex, 1);
                await this.plugin.saveSettings();
                void this.plugin.Widget?.updateTagColors();
                this.renderInlineTags(container, tagColors[configIndex].tags, configIndex, tagColors);
                // 更新输入框占位符
                const inputEl = container.querySelector('.tag-inline-input') as HTMLInputElement;
                if (inputEl) {
                    inputEl.placeholder = tagColors[configIndex].tags.length === 0 ? 
                        this.i18n.t('settings.widget.tagColors.tagPlaceholder') : '';
                }
            };
        });
    }

    private setupInlineTagInput(
        input: HTMLInputElement, 
        suggestionsContainer: HTMLElement, 
        tagColor: TagColorConfig, 
        configIndex: number, 
        tagColors: TagColorConfig[],
        inputWrapper: HTMLElement
    ): void {
        let currentSuggestions: string[] = [];
        
        // 获取所有可用标签
        const getAllTagsFn = (): string[] => {
            const tagsObj = (this.app.metadataCache as typeof this.app.metadataCache & {
                getTags(): Record<string, number>;
            }).getTags();
            return Object.keys(tagsObj).map(tag => tag.replace('#', ''));
        };
        
        // 获取已使用的标签
        const getUsedTags = (): Set<string> => {
            const usedTags = new Set<string>();
            tagColors.forEach(config => {
                config.tags?.forEach(tag => usedTags.add(tag));
            });
            return usedTags;
        };
        
        // 输入事件处理
        input.addEventListener('input', () => {
            const value = input.value.trim();
            if (value.length === 0) {
                suggestionsContainer.setCssProps({ display: 'none' });
                return;
            }
            
            const allTags = getAllTagsFn();
            const usedTags = getUsedTags();
            const currentTags = new Set(tagColor.tags || []);
            
            currentSuggestions = allTags.filter(tag => 
                tag.toLowerCase().includes(value.toLowerCase()) &&
                !usedTags.has(tag) &&
                !currentTags.has(tag)
            ).slice(0, 10);
            
            this.renderSuggestions(suggestionsContainer, currentSuggestions, input, tagColor, configIndex, tagColors, inputWrapper);
        });
        
        // 键盘事件处理
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                void this.addInlineTag(input.value.trim(), tagColor, configIndex, tagColors, inputWrapper);
                input.value = '';
                suggestionsContainer.setCssProps({ display: 'none' });
            } else if (e.key === 'Escape') {
                suggestionsContainer.setCssProps({ display: 'none' });
            } else if (e.key === 'Backspace' && input.value === '' && tagColor.tags && tagColor.tags.length > 0) {
                // 当输入框为空且按退格键时，删除最后一个标签
                e.preventDefault();
                tagColor.tags.pop();
                void this.plugin.saveSettings();
                void this.plugin.Widget?.updateTagColors();
                this.renderInlineTags(inputWrapper, tagColor.tags, configIndex, tagColors);
                input.placeholder = tagColor.tags.length === 0 ? 
                    this.i18n.t('settings.widget.tagColors.tagPlaceholder') : '';
            }
        });
        
        // 失去焦点时隐藏建议
        input.addEventListener('blur', () => {
            window.setTimeout(() => {
                suggestionsContainer.setCssProps({ display: 'none' });
            }, 200);
        });
        
        // 点击输入框时聚焦
        input.addEventListener('focus', () => {
            if (input.value.trim().length > 0) {
                input.dispatchEvent(new Event('input'));
            }
        });
    }
    
    private renderSuggestions(
        container: HTMLElement, 
        suggestions: string[], 
        input: HTMLInputElement,
        tagColor: TagColorConfig,
        configIndex: number,
        tagColors: TagColorConfig[],
        inputWrapper: HTMLElement
    ): void {
        container.empty();
        
        if (suggestions.length === 0) {
            container.setCssProps({ display: 'none' });
            return;
        }
        
        container.setCssProps({ display: 'block' });
        
        suggestions.forEach(suggestion => {
            const suggestionEl = container.createDiv('tag-suggestion-item');
            suggestionEl.textContent = suggestion;
            suggestionEl.onclick = () => {
                void this.addInlineTag(suggestion, tagColor, configIndex, tagColors, inputWrapper);
                input.value = '';
                container.setCssProps({ display: 'none' });
            };
        });
    }
    
    private async addInlineTag(
        tag: string, 
        tagColor: TagColorConfig, 
        configIndex: number, 
        tagColors: TagColorConfig[],
        inputWrapper: HTMLElement
    ): Promise<void> {
        const cleanTag = tag.replace('#', '').trim();
        if (!cleanTag) return;
        
        if (!tagColor.tags) tagColor.tags = [];
        if (tagColor.tags.includes(cleanTag)) return;
        
        // 检查是否已被其他配置使用
        const isUsed = tagColors.some((config, index) => 
            index !== configIndex && config.tags?.includes(cleanTag)
        );
        if (isUsed) return;
        
        tagColor.tags.push(cleanTag);
        await this.plugin.saveSettings();
        void this.plugin.Widget?.updateTagColors();
        this.renderInlineTags(inputWrapper, tagColor.tags, configIndex, tagColors);
        
        // 更新输入框占位符
        const inputEl = inputWrapper.querySelector('.tag-inline-input') as HTMLInputElement;
        if (inputEl) {
            inputEl.placeholder = '';
        }
    }

    private stringToNumArray(input: string): number[] {
        if (!input) return this.plugin.settings.colorGroupSaturation;
        const numbers = input
            .split(/\s+/) // 使用正则分割空格（包括多个连续空格）
            .map(str => parseInt(str)) // 转换为数字
            .filter(num => !isNaN(num)) // 过滤掉无效数字
            .filter(num => num >= 0 && num <= 100);
        
        return (numbers.length > 0)
                ? numbers
                : this.plugin.settings.colorGroupSaturation;
    }

    private numArrayToString(input: number[]): string {
        let res = '';
        input.forEach((n)=>{
            res += (n.toString()+ ' ')
        });
        return res;
    }
}

// ========================================
// 状态栏设置标签页
// ========================================
export class StatusBarTab extends WordflowSubSettingsTab {
    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');

        /*
        new Setting(tabContent)
            .setName('Display format')
            .setDesc('How to display editing stats in status bar')
            .addText(text => text
                .setPlaceholder('Words: ${words}')
                .setValue('Words: ${words}')
                .onChange(async (value) => {
                    // 这里可以添加具体的实现逻辑
                }));
        */
        new Setting(tabContent)
            .setName(this.i18n.t('settings.statusBar.enableMobile.name'))
            .setDesc(this.createMultiLineDesc('settings.statusBar.enableMobile.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.enableMobileStatusBar)
                .onChange(async (value) => {
                    this.plugin.settings.enableMobileStatusBar = value;
                    await this.plugin.saveSettings();
                    updateStatusBarStyle(this.plugin.settings);
                }));

        new Setting(tabContent)
            .setName(this.i18n.t('settings.statusBar.customContent.name'))
            .setDesc(this.createMultiLineDesc('settings.statusBar.customContent.desc'))
            .setHeading();

        const readingModeSetting = new Setting(tabContent)
            .setName(this.i18n.t('settings.statusBar.customContent.readingMode.name'))
            .setDesc(this.createMultiLineDesc('settings.statusBar.customContent.readingMode.desc'))
            .addTextArea(text => text
                .setPlaceholder('📖 ${readTime}')
                .setValue(this.plugin.settings.customStatusBarReadingMode)
                .onChange(async (value) => {
                    this.plugin.settings.customStatusBarReadingMode = value;
                    await this.plugin.saveSettings();
                    this.plugin.statusBarManager.refresh();
                }));

        makeMultilineTextSetting(readingModeSetting);

        const editModeSetting = new Setting(tabContent)
            .setName(this.i18n.t('settings.statusBar.customContent.editMode.name'))
            .setDesc(this.createMultiLineDesc('settings.statusBar.customContent.editMode.desc'))
            .addTextArea(text => text
                .setPlaceholder('⌨️ ${editTime} · ${editedTimes} edits · ${editedWords} words')
                .setValue(this.plugin.settings.customStatusBarEditMode)
                .onChange(async (value) => {
                    this.plugin.settings.customStatusBarEditMode = value;
                    await this.plugin.saveSettings();
                    this.plugin.statusBarManager.refresh();
                }));

        makeMultilineTextSetting(editModeSetting);
    }
}

// ========================================
// AI Diff 设置标签页
// ========================================
export class AITab extends WordflowSubSettingsTab {
    private aiSettingsContainer: HTMLElement | null = null;

    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');

        new Setting(tabContent)
            .setName(this.i18n.t('settings.ai.enable.name'))
            .setDesc(this.i18n.t('settings.ai.enable.desc'))
            .addToggle(t => t
                .setValue(this.plugin.settings.enableAIDiff)
                .onChange(async (value) => {
                    this.plugin.settings.enableAIDiff = value;
                    await this.plugin.saveSettings();
                    this.toggleAISettings(value);
                }));

        this.aiSettingsContainer = tabContent.createDiv();
        this.aiSettingsContainer.id = 'wordflow-ai-settings';

        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.provider.name'))
            .setDesc(this.i18n.t('settings.ai.provider.desc'))
            .addDropdown(dropdown => {
                dropdown
                    .addOption('openai', 'OpenAI')
                    .addOption('deepseek', 'DeepSeek')
                    .addOption('openrouter', 'OpenRouter')
                    .addOption('anthropic', 'Anthropic')
                    .addOption('custom', 'Custom')
                    .setValue(this.plugin.settings.aiProvider)
                    .onChange(async (value) => {
                        // Save current API key for the current provider
                        if (this.plugin.settings.aiApiKey) {
                            this.plugin.settings.aiApiKeys[this.plugin.settings.aiProvider] = this.plugin.settings.aiApiKey;
                        }
                        
                        // Switch to new provider
                        this.plugin.settings.aiProvider = value;
                        
                        // Auto-fill base URL based on provider
                        switch (value) {
                            case 'openai':
                                this.plugin.settings.aiBaseURL = 'https://api.openai.com/v1';
                                this.plugin.settings.aiModel = 'gpt-4o-mini';
                                break;
                            case 'deepseek':
                                this.plugin.settings.aiBaseURL = 'https://api.deepseek.com/v1';
                                this.plugin.settings.aiModel = 'deepseek-chat';
                                break;
                            case 'openrouter':
                                this.plugin.settings.aiBaseURL = 'https://openrouter.ai/api/v1';
                                this.plugin.settings.aiModel = 'gpt-4o-mini';
                                break;
                            case 'anthropic':
                                this.plugin.settings.aiBaseURL = 'https://api.anthropic.com/v1';
                                this.plugin.settings.aiModel = 'claude-3-5-sonnet-20240620';
                                break;
                            case 'custom':
                                // Keep existing URL
                                break;
                        }
                        
                        // Load API key for the new provider if it exists
                        this.plugin.settings.aiApiKey = this.plugin.settings.aiApiKeys[value] || '';
                        
                        await this.plugin.saveSettings();
                        this.display(); // Refresh to update the UI
                    });
            });

        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.baseURL.name'))
            .setDesc(this.i18n.t('settings.ai.baseURL.desc'))
            .addText(text => text
                .setPlaceholder('https://api.openai.com/v1')
                .setValue(this.plugin.settings.aiBaseURL)
                .onChange(async (value) => {
                    this.plugin.settings.aiBaseURL = value.trim();
                    await this.plugin.saveSettings();
                }));

        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.apiKey.name'))
            .setDesc(this.i18n.t('settings.ai.apiKey.desc'))
            .addText(text => {
                const inputEl = text.inputEl;
                inputEl.type = 'password';
                text.setPlaceholder('sk-...')
                    .setValue(this.plugin.settings.aiApiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.aiApiKey = value.trim();
                        await this.plugin.saveSettings();
                    });
                
                // Create eye icon button
                const button = inputEl.parentElement?.createEl('button', {
                    cls: 'wordflow-eye-button',
                    text: '👁︎',
                    attr: {
                        'aria-label': 'Toggle password visibility'
                    }
                });
                
                button?.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (inputEl.type === 'password') {
                        inputEl.type = 'text';
                        button.textContent = '👁️';
                    } else {
                        inputEl.type = 'password';
                        button.textContent = '👁︎';
                    }
                });
            });

        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.model.name'))
            .setDesc(this.i18n.t('settings.ai.model.desc'))
            .addText(text => text
                .setPlaceholder('gpt-4o-mini')
                .setValue(this.plugin.settings.aiModel)
                .onChange(async (value) => {
                    this.plugin.settings.aiModel = value.trim();
                    await this.plugin.saveSettings();
                }));

        // Test Connection - placed right after Model
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.testConnection'))
            .addButton(button => button
                .setButtonText(this.i18n.t('settings.ai.testConnection'))
                .onClick(async () => {
                    button.setDisabled(true);
                    try {
                        const { aiBaseURL, aiApiKey, aiModel } = this.plugin.settings;
                        
                        const response = await requestUrl({
                            url: `${aiBaseURL.replace(/\/$/, '')}/chat/completions`,
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${aiApiKey}`
                            },
                            body: JSON.stringify({
                                model: aiModel,
                                messages: [{ role: 'user', content: 'Say "OK"' }],
                                max_tokens: 5
                            })
                        });
                        
                        if (response.status === 200) {
                            new Notice(this.i18n.t('settings.ai.testSuccess'), 3000);
                        } else {
                            const errorMessage = response.json?.error?.message || response.json?.message || 'Unknown error';
                            new Notice(this.i18n.t('settings.ai.testFailed', { error: `HTTP ${response.status}: ${errorMessage}` }), 5000);
                        }
                    } catch (e: unknown) {
                        const error = e as {
                            response?: { json?: { error?: { message?: string }; message?: string } };
                            message?: string;
                        };
                        const errorDetails = error.response?.json?.error?.message || error.response?.json?.message || error.message || 'Unknown error';
                        new Notice(this.i18n.t('settings.ai.testFailed', { error: errorDetails }), 5000);
                    } finally {
                        button.setDisabled(false);
                    }
                }));

        // Context Management Section
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.contextManagement.heading'))
            .setHeading();

        // Generate Document Summary - first in Context Management
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.contextManagement.generateSummary.name'))
            .setDesc(this.i18n.t('settings.ai.contextManagement.generateSummary.desc'))
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.aiGenerateSummary)
                .onChange(async (value) => {
                    this.plugin.settings.aiGenerateSummary = value;
                    await this.plugin.saveSettings();
                }));

        // Include Document Heading Tree - second in Context Management
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.contextManagement.includeHeadingTree.name'))
            .setDesc(this.i18n.t('settings.ai.contextManagement.includeHeadingTree.desc'))
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.aiIncludeHeadingTree)
                .onChange(async (value) => {
                    this.plugin.settings.aiIncludeHeadingTree = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.contextManagement.mode.name'))
            .setDesc(this.i18n.t('settings.ai.contextManagement.mode.desc'))
            .addDropdown(dropdown => {
                dropdown
                    .addOption('none', this.i18n.t('settings.ai.contextManagement.mode.options.none'))
                    .addOption('sentence', this.i18n.t('settings.ai.contextManagement.mode.options.sentence'))
                    .addOption('block', this.i18n.t('settings.ai.contextManagement.mode.options.block'))
                    .addOption('heading', this.i18n.t('settings.ai.contextManagement.mode.options.heading'))
                    .setValue(this.plugin.settings.aiContextMode)
                    .onChange(async (value) => {
                        this.plugin.settings.aiContextMode = value;
                        await this.plugin.saveSettings();
                        this.display(); // Refresh to show/hide heading level
                    });
            });

        // Heading level slider (only visible when heading mode is selected)
        if (this.plugin.settings.aiContextMode === 'heading') {
            new Setting(this.aiSettingsContainer)
                .setName(this.i18n.t('settings.ai.contextManagement.headingLevel.name'))
                .setDesc(this.i18n.t('settings.ai.contextManagement.headingLevel.desc'))
                .addSlider(slider => slider
                    .setLimits(1, 6, 1)
                    .setValue(this.plugin.settings.aiHeadingLevel)
                    .onChange(async (value) => {
                        this.plugin.settings.aiHeadingLevel = value;
                        await this.plugin.saveSettings();
                    }));
        }

        // Sentence range (only visible when sentence mode is selected)
        if (this.plugin.settings.aiContextMode === 'sentence') {
            new Setting(this.aiSettingsContainer)
                .setName(this.i18n.t('settings.ai.contextManagement.sentenceRange.name'))
                .setDesc(this.i18n.t('settings.ai.contextManagement.sentenceRange.desc'))
                .addText(text => text
                    .setPlaceholder('0')
                    .setValue(this.plugin.settings.aiContextSentenceRange.toString())
                    .onChange(async (value) => {
                        const num = parseInt(value);
                        if (!isNaN(num) && num >= 0) {
                            this.plugin.settings.aiContextSentenceRange = num;
                            await this.plugin.saveSettings();
                        }
                    }));
        }

        // Block range (only visible when block mode is selected)
        if (this.plugin.settings.aiContextMode === 'block') {
            new Setting(this.aiSettingsContainer)
                .setName(this.i18n.t('settings.ai.contextManagement.blockRange.name'))
                .setDesc(this.i18n.t('settings.ai.contextManagement.blockRange.desc'))
                .addText(text => text
                    .setPlaceholder('0')
                    .setValue(this.plugin.settings.aiContextBlockRange.toString())
                    .onChange(async (value) => {
                        const num = parseInt(value);
                        if (!isNaN(num) && num >= 0) {
                            this.plugin.settings.aiContextBlockRange = num;
                            await this.plugin.saveSettings();
                        }
                    }));
        }

        // Max Context Length - at the bottom of Context Management
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.maxDiffLength.name'))
            .setDesc(this.i18n.t('settings.ai.maxDiffLength.desc'))
            .addText(text => text
                .setPlaceholder('128')
                .setValue(this.plugin.settings.aiMaxDiffLength)
                .onChange(async (value) => {
                    const num = parseInt(value);
                    if (!isNaN(num) && num > 0) {
                        this.plugin.settings.aiMaxDiffLength = value;
                        await this.plugin.saveSettings();
                    }
                }));

        // Advanced Section - after Context Management
        new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.advanced.heading'))
            .setHeading();

        const promptSetting = new Setting(this.aiSettingsContainer)
            .setName(this.i18n.t('settings.ai.prompt.name'))
            .setDesc(this.i18n.t('settings.ai.prompt.desc'))
            .addTextArea(text => text
                .setPlaceholder(this.i18n.t('settings.ai.prompt.defaultPrompt'))
                .setValue(this.plugin.settings.aiPrompt)
                .onChange(async (value) => {
                    this.plugin.settings.aiPrompt = value;
                    await this.plugin.saveSettings();
                }));
        makeMultilineTextSetting(promptSetting);

        // Initially set visibility
        this.toggleAISettings(this.plugin.settings.enableAIDiff);
    }

    private toggleAISettings(show: boolean) {
        if (this.aiSettingsContainer) {
            this.aiSettingsContainer.style.display = show ? '' : 'none';
        }
    }
}

// ========================================
// Reference 参考文档标签页
// ========================================
export class ReferenceTab extends WordflowSubSettingsTab {
    private renderComponent: Component;

    constructor(app: App, plugin: WordflowTrackerPlugin, container: HTMLElement) {
        super(app, plugin, container);
        this.renderComponent = new Component();
    }

    display() {
        this.container.empty();
        const tabContent = this.container.createDiv('wordflow-tab-content-scroll');
        
        // Get the markdown content from i18n (simple string)
        const content = this.i18n.t('settings.reference.content');
        
        // Create a markdown renderer container
        const markdownContainer = tabContent.createDiv('wordflow-reference-container');
        
        // Use Obsidian's markdown renderer (same as ChangelogModal)
        void MarkdownRenderer.render(
            this.app,
            content,
            markdownContainer,
            '',
            this.renderComponent
        );
    }
}

// ========================================
// 主设置标签页（管理所有子标签页）
// ========================================


// 保留原有的辅助类
// modified from https://github.com/obsidian-tasks-group/obsidian-tasks/blob/main/src/Config/SettingsTab.ts#L842
function makeMultilineTextSetting(setting: Setting) {
    const { settingEl, infoEl, controlEl } = setting;
    const textEl: HTMLElement | null = controlEl.querySelector('textarea');

    // Not a setting with a text field
    if (textEl === null) {
        return;
    }
    // for styles.css
    settingEl.classList.add('wordflow-multiline-setting');
    infoEl.classList.add('wordflow-info');
    textEl.classList.add('wordflow-textarea');
}

export class ConfirmationModal extends Modal {
    private checkboxState = false;
    
    constructor(
		app: App,
		private message: string,
		private onConfirm: () => Promise<void>,
		private showNeverShowAgainCheckbox: boolean = false,
		private onNeverShowAgainChange?: (checked: boolean) => void
	) {
		super(app);
	}

	onOpen() {
		const i18n = getI18n();
		const { contentEl } = this;
		this.containerEl.addClass("wordflow-confirm-modal");

		contentEl.createEl("h3", {
			text: i18n.t('modals.confirmation.title'),
			cls: "confirm-title"
		});

		const messagePara = contentEl.createDiv("confirm-message");

		const renderComponent = new Component();
		void MarkdownRenderer.render(this.app, this.message, messagePara, '', renderComponent);

		// Add "never show again" checkbox if enabled
		if (this.showNeverShowAgainCheckbox) {
			const checkboxContainer = contentEl.createDiv("confirm-checkbox-container");
			const checkboxText = i18n.t('modals.confirmation.neverShowAgain');
			const checkboxMarkdown = `- [ ] ${checkboxText}`;
			
			const checkboxComponent = new Component();
			void MarkdownRenderer.render(this.app, checkboxMarkdown, checkboxContainer, '', checkboxComponent);
			
			// Make the checkbox interactive
			const checkbox = checkboxContainer.querySelector('input[type="checkbox"]') as HTMLInputElement;
			if (checkbox) {
				checkbox.addEventListener('change', () => {
					this.checkboxState = checkbox.checked;
				});
			}
		}

		const buttonContainer = contentEl.createDiv("confirm-cancel-buttons");

		new ButtonComponent(buttonContainer)
			.setButtonText(i18n.t('modals.confirmation.confirm'))
			.setClass("mod-warning")
			.onClick(async () => {
			if (this.showNeverShowAgainCheckbox && this.onNeverShowAgainChange) {
				this.onNeverShowAgainChange(this.checkboxState);
			}
			await this.onConfirm();
			this.close();
			});

		new ButtonComponent(buttonContainer)
			.setButtonText(i18n.t('modals.confirmation.cancel'))
			.setClass("mod-neutral")
			.onClick(() => this.close());
	}

	onClose() {
		const {contentEl} = this;
		contentEl.empty();
	}
}

class RecorderRenameModal extends Modal { // this should be updated to text input model in future versions | said on 1.4.0
    private currentName: string;
    private onSubmit: (newName: string) => Promise<void>;

    constructor(app: App, currentName: string, onSubmit: (newName: string) => Promise<void>) {
        super(app);
        this.currentName = currentName;
        this.onSubmit = onSubmit;
    }

    onOpen() {
        const i18n = getI18n();
        const { contentEl } = this;

		new Setting(contentEl)
			.setName(i18n.t('modals.renameRecorder.title'))

        // create new input container
        const inputContainer = contentEl.createDiv('wordflow-text-input-container');
        const nameInput = inputContainer.createEl("input", {
            type: "text",
            value: this.currentName
        });
        nameInput.focus();

        // create new button container
        const buttonContainer = contentEl.createDiv('wordflow-text-input-button-container');

        new ButtonComponent(buttonContainer)
            .setButtonText(i18n.t('modals.renameRecorder.save'))
            .setCta()
            .onClick(async () => {
                const newName = nameInput.value.trim();
                if (newName) {
                    await this.onSubmit(newName);
                    this.close();
                }
            });

        new ButtonComponent(buttonContainer)
            .setButtonText(i18n.t('modals.renameRecorder.cancel'))
            .onClick(() => this.close());
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}


class SyntaxChangeConfirmationModal extends Modal {
	private oldContent = '';
	private newContent = '';
	private hasExistingData = false;
	private previewComponents: Component[] = [];

	constructor(
		app: App,
		private plugin: WordflowTrackerPlugin,
		private settings: WordflowRecorderConfigs,
		private recorder: DataRecorder,
		private oldSyntax: string,
		private newSyntax: string,
		private syntaxType: string,
		private onComplete: (confirmed: boolean) => Promise<void>
	) {
		super(app);
	}

	async onOpen() {
		const i18n = getI18n();
		const { contentEl } = this;
		this.containerEl.addClass("wordflow-syntax-change-modal");

		contentEl.createEl("h3", {
			text: i18n.t('modals.syntaxChange.title')
		});

		contentEl.createEl("p", {
			text: i18n.t('modals.syntaxChange.message')
		});

		// Try to fetch existing data and generate before/after preview
		await this.generatePreviews();

		if (this.hasExistingData) {
			// Show before section
            contentEl.createEl("p", { text: i18n.t('modals.syntaxChange.confirmMerge') });
			contentEl.createEl("p", { text: i18n.t('modals.syntaxChange.before') });
			const beforeContainer = contentEl.createDiv('wordflow-syntax-preview-content');
			const beforeComponent = new Component();
			this.previewComponents.push(beforeComponent);
			await MarkdownRenderer.render(this.app, this.oldContent, beforeContainer, '', beforeComponent);

			// Show after section
			contentEl.createEl("p", { text: i18n.t('modals.syntaxChange.after') });
			const afterContainer = contentEl.createDiv('wordflow-syntax-preview-content');
			const afterComponent = new Component();
			this.previewComponents.push(afterComponent);
			await MarkdownRenderer.render(this.app, this.newContent, afterContainer, '', afterComponent);
		}

		const buttonContainer = contentEl.createDiv("syntax-change-buttons");

		new ButtonComponent(buttonContainer)
			.setButtonText(i18n.t('modals.syntaxChange.cancel'))
			.setClass("mod-neutral")
			.onClick(async () => {
				await this.onComplete(false);
				this.close();
			});

		new ButtonComponent(buttonContainer)
			.setButtonText(i18n.t('modals.syntaxChange.confirm'))
			.setClass("mod-warning")
			.onClick(async () => {
				if (this.hasExistingData) {
					await this.updatePeriodicNote();
				}
				await this.onComplete(true);
				this.close();
			});
	}

	private async getAllRecordNotes(): Promise<TFile[]> {
		const format = this.recorder.periodicNoteFormat;
		const candidates: Array<{file: TFile, date: moment.Moment}> = [];

		if (this.recorder.enableDynamicFolder) {
			const folderPattern = this.recorder.periodicNoteFolder;
			const allFolders = this.plugin.app.vault.getAllFolders();

			for (const folder of allFolders) {
				const parsedDate = moment(folder.name, folderPattern, true);
				if (!parsedDate.isValid()) continue;

				const files = folder.children.filter(f => f instanceof TFile && f.extension === 'md') as TFile[];
				for (const file of files) {
					const fileDate = moment(file.basename, format, true);
					if (fileDate.isValid()) {
						candidates.push({file, date: fileDate});
					}
				}
			}
		} else {
			const folderPath = this.recorder.parseRecordNoteFolderPath();
			const folder = folderPath === ''
				? this.plugin.app.vault.getRoot()
				: this.plugin.app.vault.getFolderByPath(folderPath);

			if (folder) {
				const files = folder.children.filter(f => f instanceof TFile && f.extension === 'md') as TFile[];
				for (const file of files) {
					const fileDate = moment(file.basename, format, true);
					if (fileDate.isValid()) {
						candidates.push({file, date: fileDate});
					}
				}
			}
		}

		candidates.sort((a, b) => b.date.valueOf() - a.date.valueOf());

		const notesWithData: TFile[] = [];
		for (const {file} of candidates) {
			try {
				const existingDataMap = await this.recorder.getParser().extractData(file);
				if (existingDataMap.size > 0) {
					notesWithData.push(file);
				}
			} catch (error) {
				console.error(`Failed to extract data from ${file.path}:`, error);
			}
		}

		return notesWithData;
	}

	private async generatePreviews(): Promise<void> {
		try {
			const notesWithData = await this.getAllRecordNotes();

			if (notesWithData.length === 0) {
				this.hasExistingData = false;
				return;
			}

			this.hasExistingData = true;
			const recordNote = notesWithData[0];
			const existingDataMap = await this.recorder.getParser().extractData(recordNote);

			// Generate old content (with old syntax)
			const oldMergedData: MergedData[] = [];
			existingDataMap.forEach((existingData: ExistingData) => {
				oldMergedData.push(new MergedData(undefined, existingData));
			});
			this.oldContent = this.recorder.getParser().generateContent(oldMergedData);

			// Generate new content (with new syntax)
			this.recorder.getParser().updateSyntax(this.newSyntax);
			const newMergedData: MergedData[] = [];
			existingDataMap.forEach((existingData: ExistingData) => {
				newMergedData.push(new MergedData(undefined, existingData));
			});
			this.newContent = this.recorder.getParser().generateContent(newMergedData);

			// Restore old syntax
			this.recorder.getParser().updateSyntax(this.oldSyntax);
		} catch (error) {
			console.error('Failed to generate previews:', error);
			this.hasExistingData = false;
		}
	}

	private async updatePeriodicNote(): Promise<void> {
		const notesWithData = await this.getAllRecordNotes();

		if (notesWithData.length === 0) return;

		const i18n = getI18n();
		new Notice(i18n.t('notices.syntaxUpdateFound', { count: notesWithData.length }));

		let updatedCount = 0;
		const failedPaths: string[] = [];

		for (const recordNote of notesWithData) {
			try {
				const existingDataMap = await this.recorder.getParser().extractData(recordNote);

				const oldMergedData: MergedData[] = [];
				existingDataMap.forEach((existingData: ExistingData) => {
					oldMergedData.push(new MergedData(undefined, existingData));
				});
				const noteOldContent = this.recorder.getParser().generateContent(oldMergedData);

				this.recorder.getParser().updateSyntax(this.newSyntax);
				const newMergedData: MergedData[] = [];
				existingDataMap.forEach((existingData: ExistingData) => {
					newMergedData.push(new MergedData(undefined, existingData));
				});
				const noteNewContent = this.recorder.getParser().generateContent(newMergedData);

				this.recorder.getParser().updateSyntax(this.oldSyntax);

				switch (this.recorder.insertPlace) {
					case 'custom':
						await this.recorder.updateNoteToCustom(recordNote, noteNewContent);
						break;
					case 'yaml': {
						const parser = this.recorder.getParser();
						if ('replaceYAMLProperties' in parser) {
							await parser.replaceYAMLProperties(recordNote, noteOldContent, noteNewContent);
						}
						break;
					}
					default:
						await this.recorder.updateNoteToBottom(recordNote, noteNewContent);
						break;
				}

				updatedCount++;
			} catch (error) {
				failedPaths.push(recordNote.path);
				console.error(`Failed to update ${recordNote.path}:`, error);
			}
		}

		if (failedPaths.length === 0) {
			new Notice(i18n.t('notices.syntaxUpdateSuccess', { updated: updatedCount, total: notesWithData.length }));
		} else {
			new Notice(i18n.t('notices.syntaxUpdatePartial', { updated: updatedCount, total: notesWithData.length }), 0);
			for (const path of failedPaths) {
				console.error(`Failed to update: ${path}`);
				new Notice(i18n.t('notices.syntaxUpdateFailedPath', { path }), 0);
			}
		}
	}

	onClose() {
		this.previewComponents.forEach((component) => component.unload());
		this.previewComponents = [];
		const { contentEl } = this;
		contentEl.empty();
	}
}
