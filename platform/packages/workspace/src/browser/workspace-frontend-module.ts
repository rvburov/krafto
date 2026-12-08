import { AbstractViewContribution, BaseWidget, FrontendApplicationContribution, WidgetFactory, bindViewContribution } from '@theia/core/lib/browser';
import { Endpoint } from '@theia/core/lib/browser/endpoint';
import { ContainerModule, injectable } from '@theia/core/shared/inversify';
import '../../style/workspace.css';

const viewId = 'krafto.workspace';
const tabs = [
    { id: 'chats', label: 'Чаты' },
    { id: 'agents', label: 'Агенты' },
    { id: 'connections', label: 'Подключения' }
] as const;

type WorkspaceView = (typeof tabs)[number]['id'];

@injectable()
class KraftoWorkspaceWidget extends BaseWidget {
    private readonly frame = document.createElement('iframe');
    private readonly controls = document.createElement('nav');
    private readonly status = document.createElement('p');

    constructor() {
        super();
        this.id = viewId;
        this.title.label = 'Krafto';
        this.title.caption = 'Krafto';
        this.title.iconClass = 'codicon codicon-comment-discussion';
        this.title.closable = true;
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

        this.node.append(this.controls, this.status, this.frame);
        this.openSection('chats');
        if (window.location.protocol !== Endpoint.PROTO_FILE) {
            void this.checkService();
        }
    }

    private openSection(view: WorkspaceView): void {
        const url = new URL(new Endpoint({ path: 'krafto-gateway/' }).getRestUrl().toString());
        url.searchParams.set('embedded', '1');
        if (view !== 'chats') {
            url.searchParams.set('view', view);
        }
        Array.from(this.controls.querySelectorAll('button')).forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.view === view));
        });
        this.frame.src = url.href;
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
    constructor() {
        super({
            widgetId: viewId,
            widgetName: 'Krafto',
            defaultWidgetOptions: { area: 'right', rank: 100 },
            toggleCommandId: 'krafto.workspace.toggle'
        });
    }

    async initializeLayout(): Promise<void> {
        await this.openView({ reveal: true });
    }
}

export default new ContainerModule(bind => {
    bind(KraftoWorkspaceWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(({ container }) => ({
        id: viewId,
        createWidget: () => container.get(KraftoWorkspaceWidget)
    })).inSingletonScope();
    bindViewContribution(bind, KraftoWorkspaceContribution);
    bind(FrontendApplicationContribution).toService(KraftoWorkspaceContribution);
});
