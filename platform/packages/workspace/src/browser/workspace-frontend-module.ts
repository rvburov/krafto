import { AbstractViewContribution, ApplicationShell, BaseWidget, FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { Endpoint } from '@theia/core/lib/browser/endpoint';
import { CommandService, Disposable, MessageService } from '@theia/core/lib/common';
import { ContainerModule, inject, injectable } from '@theia/core/shared/inversify';
import type { Message } from '@theia/core/shared/@lumino/messaging';
import { ApplicationShellMouseTracker } from '@theia/core/lib/browser/shell/application-shell-mouse-tracker';
import { EditorManager } from '@theia/editor/lib/browser/editor-manager';
import { EditorWidget } from '@theia/editor/lib/browser/editor-widget';
import { TerminalCommands } from '@theia/terminal/lib/browser/terminal-frontend-contribution';
import { findTerminal, KraftoLayout } from './workspace-layout.js';
import '../../style/workspace.css';

const viewId = 'krafto.workspace';
const tabs = [
    { id: 'chats', label: 'Чаты' },
    { id: 'agents', label: 'Агенты' },
    { id: 'connections', label: 'Подключения' }
] as const;

type WorkspaceView = (typeof tabs)[number]['id'];
type ChatRoute = { view: WorkspaceView; chatId?: string };

@injectable()
class KraftoWorkspaceWidget extends BaseWidget {
    private readonly frame = document.createElement('iframe');
    private readonly controls = document.createElement('nav');
    private readonly status = document.createElement('p');
    private readonly terminalButton = document.createElement('button');
    private detachedRoute: ChatRoute | undefined;

    constructor(
        @inject(ApplicationShell) private readonly shell: ApplicationShell,
        @inject(CommandService) private readonly commands: CommandService,
        @inject(MessageService) private readonly messages: MessageService,
        @inject(ApplicationShellMouseTracker) mouseTracker: ApplicationShellMouseTracker
    ) {
        super();
        this.id = viewId;
        this.title.label = 'Krafto';
        this.title.caption = 'Чат Krafto — перетащите вкладку, чтобы переместить панель';
        this.title.iconClass = 'codicon codicon-comment-discussion';
        this.title.closable = false;
        this.addClass('krafto-workspace-panel');
        this.controls.className = 'krafto-workspace-tabs';
        this.controls.setAttribute('aria-label', 'Разделы Krafto');
        this.status.className = 'krafto-workspace-status';
        this.status.setAttribute('role', 'status');
        this.frame.className = 'krafto-workspace-frame';
        this.frame.title = 'Рабочая область Krafto';
        this.frame.referrerPolicy = 'same-origin';

        for (const { id, label } of tabs) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label;
            button.dataset.view = id;
            button.addEventListener('click', () => this.openSection(id));
            this.controls.append(button);
        }

        const footer = document.createElement('footer');
        footer.className = 'krafto-workspace-footer';
        this.terminalButton.type = 'button';
        this.terminalButton.className = 'krafto-terminal-toggle';
        this.terminalButton.title = 'Показать или скрыть терминал';
        const terminalIcon = document.createElement('span');
        terminalIcon.className = 'codicon codicon-terminal';
        terminalIcon.setAttribute('aria-hidden', 'true');
        this.terminalButton.append(terminalIcon, 'Терминал');
        this.terminalButton.onclick = () => { void this.toggleTerminal(); };
        footer.append(this.terminalButton);

        const updateTerminal = () => this.updateTerminalButton();
        const observer = new MutationObserver(updateTerminal);
        for (const panel of [this.shell.bottomPanel, this.shell.leftPanelHandler.dockPanel, this.shell.rightPanelHandler.dockPanel]) {
            observer.observe(panel.node, { attributes: true, attributeFilter: ['class'] });
        }
        this.toDispose.pushAll([
            Disposable.create(() => observer.disconnect()),
            mouseTracker.onMousedown(() => { this.frame.style.pointerEvents = 'none'; }),
            mouseTracker.onMouseup(() => { this.frame.style.pointerEvents = ''; }),
            this.shell.onDidAddWidget(updateTerminal),
            this.shell.onDidRemoveWidget(updateTerminal),
            this.shell.onDidChangeCurrentWidget(updateTerminal)
        ]);
        this.updateTerminalButton();
        this.status.hidden = true;
        this.node.append(this.controls, this.status, this.frame, footer);
        this.openSection('chats');
        if (window.location.protocol !== Endpoint.PROTO_FILE) {
            void this.checkService();
        }
    }

    private getRoute(): ChatRoute {
        const source = new URL(this.frame.src);
        let current = source;
        try {
            const location = new URL(this.frame.contentWindow?.location.href ?? source.href);
            if (location.origin === source.origin && location.pathname === source.pathname) current = location;
        } catch {
            // While the frame loads or moves, use its last assigned source.
        }
        const view = tabs.find(tab => tab.id === current.searchParams.get('view'))?.id ?? 'chats';
        const chatId = current.searchParams.get('chat') ?? undefined;
        return { view, chatId };
    }

    storeState(): ChatRoute {
        return this.getRoute();
    }

    restoreState(state: object): void {
        const route = state as Partial<ChatRoute>;
        const view = tabs.find(tab => tab.id === route.view)?.id ?? 'chats';
        this.openSection(view, typeof route.chatId === 'string' ? route.chatId : undefined);
    }

    protected override onBeforeDetach(msg: Message): void {
        this.detachedRoute = this.getRoute();
        super.onBeforeDetach(msg);
    }

    protected override onAfterAttach(msg: Message): void {
        super.onAfterAttach(msg);
        if (this.detachedRoute) {
            this.restoreState(this.detachedRoute);
            this.detachedRoute = undefined;
        }
    }

    private openSection(view: WorkspaceView, chatId?: string): void {
        const url = new URL(new Endpoint({ path: 'krafto-gateway/' }).getRestUrl().toString());
        url.searchParams.set('embedded', 'workspace');
        if (view !== 'chats') {
            url.searchParams.set('view', view);
        } else if (chatId) {
            url.searchParams.set('chat', chatId);
        }
        Array.from(this.controls.querySelectorAll('button')).forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.view === view));
        });
        if (this.frame.src !== url.href || this.getRoute().chatId !== chatId || this.getRoute().view !== view) {
            this.frame.src = url.href;
        }
    }

    private updateTerminalButton(): void {
        this.terminalButton.setAttribute('aria-pressed', String(findTerminal(this.shell)?.isVisible ?? false));
    }

    private async toggleTerminal(): Promise<void> {
        this.terminalButton.disabled = true;
        const terminal = findTerminal(this.shell);
        const area = terminal && this.shell.getAreaFor(terminal);
        const collapse = terminal?.isVisible && (area === 'bottom' || area === 'left' || area === 'right');
        try {
            if (collapse) {
                await this.shell.collapsePanel(area);
            } else if (terminal) {
                await this.shell.activateWidget(terminal.id);
            } else {
                await this.commands.executeCommand(TerminalCommands.NEW.id);
            }
        } catch (error) {
            console.error('Krafto terminal toggle failed:', error);
            void this.messages.error('Не удалось открыть терминал.');
        } finally {
            this.terminalButton.disabled = false;
            this.updateTerminalButton();
            if (collapse) this.terminalButton.focus();
        }
    }

    private async checkService(): Promise<void> {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Повторить';
        retry.addEventListener('click', () => {
            void this.checkService();
            this.frame.src = this.frame.src;
        });
        try {
            const response = await fetch(new Endpoint({ path: 'krafto-gateway/api/health' }).getRestUrl().toString());
            if (!response.ok || (await response.json()).status !== 'ok') {
                throw new Error('Krafto service is unavailable');
            }
            this.status.hidden = true;
        } catch {
            this.status.textContent = 'Сервис Krafto недоступен. ';
            this.status.append(retry);
            this.status.hidden = false;
        }
    }
}

@injectable()
class KraftoWorkspaceContribution extends AbstractViewContribution<KraftoWorkspaceWidget>
    implements FrontendApplicationContribution {
    constructor(@inject(KraftoLayout) private readonly layout: KraftoLayout) {
        super({
            widgetId: viewId,
            widgetName: 'Krafto',
            defaultWidgetOptions: { area: 'main' }
        });
    }

    async onDidInitializeLayout(): Promise<void> {
        await this.layout.initialize(await this.widget);
    }
}

@injectable()
class KraftoEditorManager extends EditorManager {
    protected override getDefaultWidgetOptions(widget?: EditorWidget): ApplicationShell.WidgetOptions {
        const options = super.getDefaultWidgetOptions(widget);
        if (options.area !== 'main') return options;
        const chat = this.shell.getWidgetById(viewId);
        const editor = [this.currentEditor, ...this.all].find(candidate => {
            if (!candidate) return false;
            const area = this.shell.getAreaFor(candidate);
            return area && area !== 'secondaryWindow';
        });
        if (editor) return { ref: editor, mode: 'tab-after' };
        if (chat && this.shell.getAreaFor(chat) === 'main') return { ref: chat, mode: 'open-to-right' };
        return options;
    }
}

export default new ContainerModule((bind, _unbind, _isBound, rebind) => {
    rebind(EditorManager).to(KraftoEditorManager).inSingletonScope();
    bind(KraftoWorkspaceWidget).toSelf();
    bind(KraftoLayout).toSelf().inSingletonScope();
    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: viewId,
        createWidget: () => container.get(KraftoWorkspaceWidget)
    })).inSingletonScope();
    bindViewContribution(bind, KraftoWorkspaceContribution);
    bind(FrontendApplicationContribution).toService(KraftoWorkspaceContribution);
});
