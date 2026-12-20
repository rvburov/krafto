import { ApplicationShell, BaseWidget, StorageService, ViewContainer } from '@theia/core/lib/browser';
import { MessageService } from '@theia/core/lib/common';
import { BoxLayout, SplitPanel, type Widget } from '@theia/core/shared/@lumino/widgets';
import { inject, injectable } from '@theia/core/shared/inversify';
import { EditorWidget } from '@theia/editor/lib/browser/editor-widget';
import { FileNavigatorContribution } from '@theia/navigator/lib/browser/navigator-contribution';
import { EXPLORER_VIEW_CONTAINER_ID, EXPLORER_VIEW_CONTAINER_TITLE_OPTIONS } from '@theia/navigator/lib/browser/navigator-widget-factory';
import { TerminalService } from '@theia/terminal/lib/browser/base/terminal-service';
import { TerminalWidget } from '@theia/terminal/lib/browser/base/terminal-widget';

const layoutKey = 'krafto.workspace.panel-layout-v2';
const gap = 12;

const layoutChoices = [
    ['chat-left', 'Чат слева от редактора'],
    ['chat-right', 'Чат справа от редактора'],
    ['files-left', 'Файлы слева'],
    ['files-right', 'Файлы справа'],
    ['terminal-bottom', 'Терминал снизу'],
    ['terminal-right', 'Терминал справа']
] as const;

const brandMark = '<span class="krafto-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24">'
    + '<path d="M12 12c-2-2.7-3.3-4-5.5-4a4 4 0 0 0 0 8c2.2 0 3.5-1.3 5.5-4s3.3-4 5.5-4a4 4 0 0 1 0 8c-2.2 0-3.5-1.3-5.5-4z"'
    + ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    + '</svg></span>';

export function findTerminal(shell: ApplicationShell): TerminalWidget | undefined {
    if (shell.currentWidget instanceof TerminalWidget) {
        return shell.currentWidget;
    }
    const terminals = shell.widgets.filter(widget => widget instanceof TerminalWidget);
    return terminals.find(terminal => terminal.isVisible) ?? terminals[0];
}

@injectable()
export class KraftoLayout {
    constructor(
        @inject(ApplicationShell) private readonly shell: ApplicationShell,
        @inject(StorageService) private readonly storage: StorageService,
        @inject(FileNavigatorContribution) private readonly files: FileNavigatorContribution,
        @inject(TerminalService) private readonly terminals: TerminalService,
        @inject(MessageService) private readonly messages: MessageService
    ) { }

    async initialize(chat: Widget): Promise<void> {
        this.shell.addClass('krafto-shell');
        this.addHeader(chat);
        const main = this.shell.mainPanel;
        main.spacing = gap;
        this.shell.bottomPanel.spacing = gap;
        // The shell uses real split layouts. Setting their spacing preserves hit targets and saved sizes.
        if (main.parent instanceof SplitPanel) {
            main.parent.spacing = gap;
            if (main.parent.parent instanceof SplitPanel) {
                main.parent.parent.spacing = gap;
            }
        }

        const existingArea = this.shell.getAreaFor(chat);
        const initialized = await this.storage.getData(layoutKey, false);
        if (!existingArea || (!initialized && existingArea !== 'main')) {
            const editor = this.shell.getWidgets('main').find(widget => widget instanceof EditorWidget);
            await this.shell.addWidget(chat, editor
                ? { area: 'main', ref: editor, mode: 'split-left' }
                : { area: 'main' });
            await this.files.openView({ reveal: true });
            if (!existingArea) this.shell.resize(248, 'left');
        }
        await this.storage.setData(layoutKey, true);

        const files = this.shell.getWidgetById(EXPLORER_VIEW_CONTAINER_ID);
        if (files instanceof ViewContainer) {
            files.setTitleOptions({ ...EXPLORER_VIEW_CONTAINER_TITLE_OPTIONS, label: 'Файлы' });
        }
        if (!initialized || !existingArea) await this.shell.revealWidget(chat.id);
    }

    private addHeader(chat: Widget): void {
        const layout = this.shell.layout;
        if (!(layout instanceof BoxLayout)) return;

        const header = new BaseWidget({ node: document.createElement('header') });
        header.id = 'krafto-frame-header';
        header.addClass('krafto-frame-header');
        const brand = document.createElement('span');
        brand.className = 'krafto-brand';
        brand.innerHTML = brandMark + '<span>Krafto</span>';

        const actions = document.createElement('div');
        actions.className = 'krafto-layout-actions';
        const menu = document.createElement('select');
        menu.className = 'krafto-layout-menu';
        menu.setAttribute('aria-label', 'Расположение панелей');
        menu.title = 'Расположение панелей';
        menu.append(new Option('Расположение', ''));
        for (const [value, label] of layoutChoices) {
            menu.append(new Option(label, value));
        }
        menu.onchange = async () => {
            const choice = layoutChoices.find(([value]) => value === menu.value)?.[0];
            menu.value = '';
            if (!choice) return;
            menu.disabled = true;
            try {
                await this.move(chat, choice);
            } catch (error) {
                console.error('Could not move Krafto panel', error);
                void this.messages.error('Не удалось переместить панель.');
            } finally {
                menu.disabled = false;
                menu.focus();
            }
        };
        actions.append(menu);
        header.node.append(brand, actions);
        layout.insertWidget(0, header);
    }

    private async move(chat: Widget, choice: typeof layoutChoices[number][0]): Promise<void> {
        if (choice === 'chat-left' || choice === 'chat-right') {
            const editor = this.shell.getWidgets('main').find(widget => widget instanceof EditorWidget && widget.isVisible)
                ?? this.shell.getWidgets('main').find(widget => widget instanceof EditorWidget);
            if (!editor) {
                void this.messages.info('Откройте файл, чтобы разместить чат рядом с редактором.');
                return;
            }
            const before = choice === 'chat-left';
            const chatBar = this.shell.getTabBarFor(chat);
            const editorBar = this.shell.getTabBarFor(editor);
            const oldArea = this.shell.getAreaFor(chat);
            const isAlreadyPlaced = oldArea === 'main' && chatBar && editorBar && chatBar !== editorBar
                && (before ? chatBar.node.getBoundingClientRect().left < editorBar.node.getBoundingClientRect().left
                    : chatBar.node.getBoundingClientRect().left > editorBar.node.getBoundingClientRect().left);
            if (!isAlreadyPlaced) {
                await this.shell.addWidget(chat, { ref: editor, mode: before ? 'split-left' : 'split-right' });
                await this.collapseEmpty(oldArea);
            }
            await this.shell.revealWidget(chat.id);
            return;
        }

        if (choice === 'files-left' || choice === 'files-right') {
            const area = choice === 'files-left' ? 'left' : 'right';
            await this.files.openView();
            const files = this.shell.getWidgetById(EXPLORER_VIEW_CONTAINER_ID);
            if (files) await this.moveToArea(files, area);
            return;
        }

        const area = choice === 'terminal-bottom' ? 'bottom' : 'right';
        let terminal = findTerminal(this.shell);
        if (!terminal) {
            terminal = await this.terminals.newTerminal({});
            await terminal.start();
        }
        await this.moveToArea(terminal, area);
    }

    private async moveToArea(widget: Widget, area: 'left' | 'right' | 'bottom'): Promise<void> {
        const oldArea = this.shell.getAreaFor(widget);
        if (oldArea !== area) {
            await this.shell.addWidget(widget, { area });
            await this.collapseEmpty(oldArea);
        }
        await this.shell.revealWidget(widget.id);
    }

    private async collapseEmpty(area: ApplicationShell.Area | undefined): Promise<void> {
        if ((area === 'bottom' || area === 'left' || area === 'right') && !this.shell.getWidgets(area).length) {
            await this.shell.collapsePanel(area);
        }
    }
}
