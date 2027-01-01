import '../../styles/install-app.css';

import {
  type AppDownloadLinks,
  type BrowserEnvironmentInfo,
  getAppDownloadLinks,
  type InstallPlatformTab,
} from '../../core/appPlatform';
import type { LangMode } from '../../data/types';
import {
  getBrowserEnvironmentInfo,
  getPublicShareUrl,
  pwaInstallPromptBus,
} from '../appInstallRuntime';
import { clearEl, el, pickUiText } from '../dom';
import type { AppStore } from '../store';

const PLATFORM_ORDER: readonly InstallPlatformTab[] = ['android', 'ios', 'windows'];

const FOCUSABLE_SELECTOR =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export class InstallAppModal {
  private backdropEl: HTMLElement | null = null;
  private activeTab: InstallPlatformTab = 'android';
  private envInfo: BrowserEnvironmentInfo = getBrowserEnvironmentInfo();
  private links: AppDownloadLinks = getAppDownloadLinks();
  private triggerEl: HTMLElement | null = null;
  private statusNotice: { tone: 'ok' | 'info'; text: string } | null = null;
  private openSeq = 0;
  private unsubPwa: (() => void) | null = null;
  private unsubStore: (() => void) | null = null;
  private onKeyDown: ((e: KeyboardEvent) => void) | null = null;

  constructor(private readonly store: AppStore) {}

  open(triggerEl?: HTMLElement | null): void {
    this.openSeq += 1;
    this.triggerEl = triggerEl ?? (document.activeElement as HTMLElement | null);
    this.envInfo = getBrowserEnvironmentInfo();
    this.links = getAppDownloadLinks();
    this.activeTab = this.envInfo.recommendedTab;
    this.statusNotice = null;

    if (!this.backdropEl) {
      this.backdropEl = el('div', { className: 'install-modal-backdrop' });
      this.backdropEl.addEventListener('click', (e) => {
        if (e.target === this.backdropEl) {
          this.close();
        }
      });
      document.body.appendChild(this.backdropEl);
    }

    this.unbindListeners();
    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
        return;
      }
      if (e.key === 'Tab' && this.backdropEl) {
        this.trapFocus(e);
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
    this.unsubPwa = pwaInstallPromptBus.subscribe(() => this.render());
    this.unsubStore = this.store.subscribe(() => this.render());

    this.render('[data-action="close-install-modal"]');
  }

  close(): void {
    this.openSeq += 1;
    this.unbindListeners();
    if (this.backdropEl) {
      this.backdropEl.remove();
      this.backdropEl = null;
    }
    const returnFocus = this.triggerEl;
    this.triggerEl = null;
    if (returnFocus && returnFocus.isConnected) {
      returnFocus.focus();
    }
  }

  isOpen(): boolean {
    return Boolean(this.backdropEl && this.backdropEl.isConnected);
  }

  private trapFocus(e: KeyboardEvent): void {
    if (!this.backdropEl) return;
    const focusables = Array.from(
      this.backdropEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).filter((node) => node.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (!active || active === first || !this.backdropEl.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !this.backdropEl.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  private unbindListeners(): void {
    if (this.onKeyDown) {
      window.removeEventListener('keydown', this.onKeyDown);
      this.onKeyDown = null;
    }
    this.unsubPwa?.();
    this.unsubPwa = null;
    this.unsubStore?.();
    this.unsubStore = null;
  }

  private captureFocusSelector(): string | null {
    if (!this.backdropEl) return null;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !this.backdropEl.contains(active)) return null;
    const tabId = active.getAttribute('data-install-tab');
    if (tabId) return `[data-install-tab="${tabId}"]`;
    const action = active.getAttribute('data-action');
    if (action) return `[data-action="${action}"]`;
    return null;
  }

  private selectTab(tabId: InstallPlatformTab): void {
    if (this.activeTab === tabId) return;
    this.activeTab = tabId;
    this.statusNotice = null;
    this.render(`[data-install-tab="${tabId}"]`);
  }

  private handleCopyUrl(lang: LangMode, mode: 'general' | 'ios', focusSelector: string): void {
    const seq = this.openSeq;
    const shareUrl = getPublicShareUrl();
    void copyTextToClipboard(shareUrl).then((ok) => {
      if (seq !== this.openSeq || !this.isOpen()) return;
      this.statusNotice = ok
        ? {
            tone: 'ok',
            text:
              mode === 'ios'
                ? pickUiText(
                    lang,
                    '网址已复制！请打开 iPhone / iPad 自带 Safari 粘贴访问，再点底部「分享 → 添加到主屏幕」。',
                    'URL copied! Open Apple Safari, paste the link, then tap Share → Add to Home Screen.'
                  )
                : pickUiText(
                    lang,
                    '已复制 FinDeck 公开网址，可直接粘贴到微信/QQ 群或浏览器中打开。',
                    'Public FinDeck URL copied. Paste it into chat or your browser to open.'
                  ),
          }
        : {
            tone: 'info',
            text: pickUiText(lang, `请手动复制地址：${shareUrl}`, `Copy this URL manually: ${shareUrl}`),
          };
      this.render(focusSelector);
    });
  }

  private render(explicitFocusSelector?: string): void {
    if (!this.backdropEl) return;
    const focusSelector = explicitFocusSelector ?? this.captureFocusSelector();
    const lang = this.store.getLang();
    clearEl(this.backdropEl);

    const dialog = el('div', {
      className: 'install-modal',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'install-app-modal-title',
        'data-modal': 'install-app',
      },
    });

    // Header
    const header = el('div', { className: 'install-modal-header' });
    const brand = el('div', { className: 'install-modal-brand' });
    brand.appendChild(
      el('span', { className: 'install-modal-mark', text: 'F', attrs: { 'aria-hidden': 'true' } })
    );
    const heading = el('div', { className: 'install-modal-heading' });
    heading.appendChild(
      el('h2', {
        className: 'install-modal-title',
        text: pickUiText(lang, '安装 FinDeck 应用', 'Install FinDeck App'),
        attrs: { id: 'install-app-modal-title' },
      })
    );
    heading.appendChild(
      el('p', {
        className: 'install-modal-subtitle',
        text: pickUiText(
          lang,
          '按设备自由选择安装包或主屏幕应用，免应用商店直接使用',
          'Choose the installer or home-screen web app for your device — no app store needed'
        ),
      })
    );
    brand.appendChild(heading);
    header.appendChild(brand);

    const closeBtn = el('button', {
      className: 'install-modal-close',
      text: '×',
      attrs: {
        type: 'button',
        'data-action': 'close-install-modal',
        'aria-label': pickUiText(lang, '关闭安装窗口', 'Close install dialog'),
      },
    });
    closeBtn.addEventListener('click', () => this.close());
    header.appendChild(closeBtn);
    dialog.appendChild(header);

    // Body
    const body = el('div', { className: 'install-modal-body' });

    // Accessible Selectable Platform Tabs (roving tabindex + arrow keys + aria-controls)
    const tabsBar = el('div', {
      className: 'install-platform-tabs',
      attrs: {
        role: 'tablist',
        'aria-label': pickUiText(lang, '选择安装平台', 'Select install platform'),
      },
    });
    const tabDefs: Array<{
      id: InstallPlatformTab;
      labelZh: string;
      labelEn: string;
      subZh: string;
      subEn: string;
    }> = [
      { id: 'android', labelZh: 'Android', labelEn: 'Android', subZh: '.apk 安装包', subEn: '.apk Installer' },
      { id: 'ios', labelZh: 'iOS / iPad', labelEn: 'iOS / iPad', subZh: 'Safari 主屏幕', subEn: 'Safari Web App' },
      { id: 'windows', labelZh: 'Windows', labelEn: 'Windows', subZh: '.exe 桌面版', subEn: '.exe Desktop' },
    ];

    for (const tab of tabDefs) {
      const isSelected = this.activeTab === tab.id;
      const isCurrentOs =
        (tab.id === 'android' && this.envInfo.detectedOs === 'android') ||
        (tab.id === 'ios' && this.envInfo.detectedOs === 'ios') ||
        (tab.id === 'windows' && this.envInfo.detectedOs === 'windows');
      const btn = el('button', {
        className: `install-tab-btn${isSelected ? ' active' : ''}`,
        attrs: {
          type: 'button',
          role: 'tab',
          id: `install-tab-${tab.id}`,
          'aria-controls': `install-tabpanel-${tab.id}`,
          'data-install-tab': tab.id,
          'aria-selected': String(isSelected),
          tabindex: isSelected ? '0' : '-1',
        },
      });
      btn.appendChild(el('span', { text: pickUiText(lang, tab.labelZh, tab.labelEn) }));
      btn.appendChild(
        el('span', {
          className: 'install-tab-sub',
          text: isCurrentOs
            ? pickUiText(lang, '当前设备', 'This device')
            : pickUiText(lang, tab.subZh, tab.subEn),
        })
      );
      btn.addEventListener('click', () => this.selectTab(tab.id));
      btn.addEventListener('keydown', (e) => {
        const idx = PLATFORM_ORDER.indexOf(tab.id);
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % PLATFORM_ORDER.length;
        else if (e.key === 'ArrowLeft')
          nextIdx = (idx - 1 + PLATFORM_ORDER.length) % PLATFORM_ORDER.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = PLATFORM_ORDER.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          this.selectTab(PLATFORM_ORDER[nextIdx]);
        }
      });
      tabsBar.appendChild(btn);
    }
    body.appendChild(tabsBar);

    const liveStatus = el('div', {
      className: this.statusNotice
        ? `install-callout${this.statusNotice.tone === 'ok' ? ' is-ok' : ''}`
        : '',
      text: this.statusNotice ? this.statusNotice.text : '',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });
    if (!this.statusNotice) {
      liveStatus.hidden = true;
    }
    body.appendChild(liveStatus);

    if (this.envInfo.isStandalonePwa) {
      body.appendChild(
        el('div', {
          className: 'install-callout is-ok',
          text: pickUiText(
            lang,
            '当前已以独立桌面应用模式运行。你仍可在下方下载 Android / Windows 安装包发给同学。',
            'Already running in standalone app mode. You can still download Android / Windows installers below to share.'
          ),
        })
      );
    } else if (pwaInstallPromptBus.isInstalledInSession()) {
      body.appendChild(
        el('div', {
          className: 'install-callout is-ok',
          text: pickUiText(
            lang,
            '已发起浏览器桌面应用安装，安装完成后可从桌面或应用列表直接打开 FinDeck。',
            'Web app installation accepted. Launch FinDeck directly from your desktop or home screen once complete.'
          ),
        })
      );
    }

    if (this.activeTab === 'android') {
      body.appendChild(this.renderAndroidPanel(lang));
    } else if (this.activeTab === 'ios') {
      body.appendChild(this.renderIosPanel(lang));
    } else {
      body.appendChild(this.renderWindowsPanel(lang));
    }

    dialog.appendChild(body);

    // Footer
    const footer = el('div', { className: 'install-modal-footer' });
    const releasesLink = el('a', {
      className: 'install-footer-link',
      text: pickUiText(lang, '查看全部安装包版本（GitHub Releases）', 'View All Releases (GitHub)'),
      attrs: {
        href: this.links.releasesPageUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-action': 'install-open-releases',
      },
    });
    footer.appendChild(releasesLink);

    const copyUrlBtn = el('button', {
      className: 'btn btn-sm',
      text: pickUiText(lang, '复制网址发给同学', 'Copy URL to Share'),
      attrs: { type: 'button', 'data-action': 'install-copy-url' },
    });
    copyUrlBtn.addEventListener('click', () =>
      this.handleCopyUrl(lang, 'general', '[data-action="install-copy-url"]')
    );
    footer.appendChild(copyUrlBtn);
    dialog.appendChild(footer);

    this.backdropEl.appendChild(dialog);

    if (focusSelector) {
      const target = this.backdropEl.querySelector<HTMLElement>(focusSelector);
      target?.focus();
    }
  }

  private renderStepList(steps: string[]): HTMLElement {
    const list = el('ol', { className: 'install-steps' });
    steps.forEach((step, idx) => {
      const li = el('li', { className: 'install-step-item' });
      li.appendChild(el('span', { className: 'install-step-num', text: String(idx + 1) }));
      li.appendChild(el('span', { text: step }));
      list.appendChild(li);
    });
    return list;
  }

  private renderPwaPromptButton(lang: LangMode, zhLabel: string, enLabel: string): HTMLElement | null {
    if (!pwaInstallPromptBus.canPrompt()) return null;
    const btn = el('button', {
      className: 'btn install-cta-link',
      text: pickUiText(lang, zhLabel, enLabel),
      attrs: { type: 'button', 'data-action': 'install-trigger-pwa' },
    });
    btn.addEventListener('click', () => {
      const seq = this.openSeq;
      void pwaInstallPromptBus.triggerPrompt().then((outcome) => {
        if (seq !== this.openSeq || !this.isOpen()) return;
        if (outcome === 'accepted') {
          this.statusNotice = {
            tone: 'ok',
            text: pickUiText(
              lang,
              '已确认安装浏览器应用，稍后可在桌面或应用列表中找到 FinDeck 图标。',
              'Web app installation accepted. FinDeck will appear on your home screen or app launcher shortly.'
            ),
          };
          this.render('[data-action="close-install-modal"]');
        }
      });
    });
    return btn;
  }

  private renderAndroidPanel(lang: LangMode): HTMLElement {
    const card = el('section', {
      className: 'install-panel-card',
      attrs: {
        role: 'tabpanel',
        id: 'install-tabpanel-android',
        'aria-labelledby': 'install-tab-android',
        'data-install-panel': 'android',
        tabindex: '0',
      },
    });

    if (this.envInfo.isInAppBrowser) {
      card.appendChild(
        el('div', {
          className: 'install-callout is-warn',
          text: pickUiText(
            lang,
            '检测到正在微信 / QQ 内置页面打开：微信/QQ 常拦截 .apk 下载，请先点右上角「···」→「在浏览器中打开」，再下载安装。',
            'In-app browser detected: WeChat/QQ often blocks .apk downloads. Tap the top-right menu and choose "Open in Browser" first.'
          ),
        })
      );
    }

    const head = el('div', { className: 'install-panel-head' });
    head.appendChild(
      el('h3', {
        className: 'install-panel-title',
        text: pickUiText(lang, 'Android 手机安装包（.apk）', 'Android Installer (.apk)'),
      })
    );
    head.appendChild(
      el('p', {
        className: 'install-panel-desc',
        text: pickUiText(
          lang,
          '免应用商店直接安装，内置完整离线课程包，支持手势/返回键逐级回退。',
          'Direct APK install with full built-in offline study bundles and hardware back navigation.'
        ),
      })
    );
    card.appendChild(head);

    const actions = el('div', { className: 'install-cta-stack' });
    actions.appendChild(
      el('a', {
        className: 'btn btn-primary install-cta-link',
        text: pickUiText(lang, '下载 FinDeck-Android.apk', 'Download FinDeck-Android.apk'),
        attrs: {
          href: this.links.androidApkUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-action': 'download-android-apk',
        },
      })
    );
    const pwaBtn = this.renderPwaPromptButton(
      lang,
      '或直接安装为手机桌面应用（PWA）',
      'Or Install Directly as Web App (PWA)'
    );
    if (pwaBtn) actions.appendChild(pwaBtn);
    card.appendChild(actions);

    card.appendChild(
      this.renderStepList([
        pickUiText(
          lang,
          '点击上方按钮下载 FinDeck-Android.apk（若在微信/QQ 群内点击无反应，请先用系统浏览器打开本页）。',
          'Tap above to download FinDeck-Android.apk (if inside WeChat/QQ, open this page in your system browser first).'
        ),
        pickUiText(
          lang,
          '下载后点击文件安装，如系统提示未上架应用商店，选择「允许来自此来源的应用」继续安装。',
          'Open the downloaded file and allow installing from this browser source when prompted.'
        ),
        pickUiText(
          lang,
          '若直链提示 404（尚未发布首个安装包），请点底部「查看全部安装包版本」查看已发布的版本列表。',
          'If the direct download shows 404 before the first release is published, check "View All Releases" below.'
        ),
      ])
    );

    card.appendChild(
      el('p', {
        className: 'install-note',
        text: pickUiText(
          lang,
          '学习进度与文档默认保存在本机，建议定期通过「数据备份」导出 JSON 留档（导出文件保存在手机 Downloads/FinDeck）。',
          'Study progress is stored locally on your device. Export JSON regularly via Backup (saved to Downloads/FinDeck).'
        ),
      })
    );
    return card;
  }

  private renderIosPanel(lang: LangMode): HTMLElement {
    const card = el('section', {
      className: 'install-panel-card',
      attrs: {
        role: 'tabpanel',
        id: 'install-tabpanel-ios',
        'aria-labelledby': 'install-tab-ios',
        'data-install-panel': 'ios',
        tabindex: '0',
      },
    });

    if (this.envInfo.isInAppBrowser) {
      card.appendChild(
        el('div', {
          className: 'install-callout is-warn',
          text: pickUiText(
            lang,
            '微信 / QQ 内无法添加主屏幕图标：可点右上角「···」在浏览器打开，或点下方复制网址后手动粘贴到系统自带 Safari 中打开。',
            'In-app browsers cannot add home-screen apps: open externally from the top-right menu, or copy the URL below and paste it into Apple Safari.'
          ),
        })
      );
    } else if (
      this.envInfo.detectedOs === 'ios' &&
      !this.envInfo.isIosSafari &&
      !this.envInfo.isStandalonePwa
    ) {
      card.appendChild(
        el('div', {
          className: 'install-callout is-warn',
          text: pickUiText(
            lang,
            '检测到当前不是 Safari 浏览器：建议点下方复制网址，粘贴到 iPhone / iPad 自带 Safari 后再「添加到主屏幕」。',
            'Non-Safari browser detected: copy the URL below and open it in Apple Safari to add to your Home Screen.'
          ),
        })
      );
    }

    const head = el('div', { className: 'install-panel-head' });
    head.appendChild(
      el('h3', {
        className: 'install-panel-title',
        text: pickUiText(
          lang,
          'iPhone / iPad 主屏幕应用（Safari）',
          'iPhone / iPad Home Screen App (Safari)'
        ),
      })
    );
    head.appendChild(
      el('p', {
        className: 'install-panel-desc',
        text: pickUiText(
          lang,
          '不上 App Store 的轻量 iOS 方案：独立桌面图标、全屏无地址栏、免个人自签 7 天重签，已打开过的页面支持离线回看，联网即同步更新。',
          'Store-free iOS web app: standalone icon, full-screen view, no 7-day personal re-signing, offline recall for visited pages, updates when online.'
        ),
      })
    );
    card.appendChild(head);

    const actions = el('div', { className: 'install-cta-stack' });
    const copyForSafari = el('button', {
      className: 'btn btn-primary install-cta-link',
      text: pickUiText(lang, '复制本页网址（去 Safari 打开）', 'Copy URL to Open in Safari'),
      attrs: { type: 'button', 'data-action': 'ios-copy-url' },
    });
    copyForSafari.addEventListener('click', () =>
      this.handleCopyUrl(lang, 'ios', '[data-action="ios-copy-url"]')
    );
    actions.appendChild(copyForSafari);
    card.appendChild(actions);

    card.appendChild(
      this.renderStepList([
        pickUiText(
          lang,
          '打开 iPhone / iPad 自带的 Safari 浏览器访问本页面（若默认浏览器不是 Safari，请点上方按钮复制链接后手动粘贴到 Safari）。',
          'Open this page in Apple Safari on iPhone or iPad (if another browser is your default, copy the URL above and paste it into Safari).'
        ),
        pickUiText(
          lang,
          '点击屏幕底部中央的「分享」图标（带向上箭头的方框）。',
          'Tap the Share button (square with an upward arrow) in the Safari toolbar.'
        ),
        pickUiText(
          lang,
          '向下滚动菜单，点击「添加到主屏幕」，确认名称 FinDeck 后点右上角「添加」。',
          'Scroll down and tap "Add to Home Screen", confirm the name FinDeck, then tap "Add".'
        ),
      ])
    );

    card.appendChild(
      el('p', {
        className: 'install-note',
        text: pickUiText(
          lang,
          '说明：免费个人 Apple ID 侧载 .ipa 通常每 7 天需重签；Safari 主屏幕应用无此限制。iOS 长期未用可能清理网页缓存，建议定期用「数据备份」导出留档。',
          'Note: Free personal Apple ID .ipa sideloads typically expire every 7 days; Safari Home Screen apps avoid re-signing. Export Backup JSON periodically in case iOS evicts inactive web storage.'
        ),
      })
    );
    return card;
  }

  private renderWindowsPanel(lang: LangMode): HTMLElement {
    const card = el('section', {
      className: 'install-panel-card',
      attrs: {
        role: 'tabpanel',
        id: 'install-tabpanel-windows',
        'aria-labelledby': 'install-tab-windows',
        'data-install-panel': 'windows',
        tabindex: '0',
      },
    });

    const head = el('div', { className: 'install-panel-head' });
    head.appendChild(
      el('h3', {
        className: 'install-panel-title',
        text: pickUiText(lang, 'Windows 桌面客户端（.exe）', 'Windows Desktop App (.exe)'),
      })
    );
    head.appendChild(
      el('p', {
        className: 'install-panel-desc',
        text: pickUiText(
          lang,
          '基于 Windows 10 / 11 系统 WebView2 构建（约 3～8 MB），内置完整离线课程包，支持独立窗口运行。',
          'Lightweight Tauri build (~3-8 MB) using Windows 10/11 WebView2 with full built-in offline study bundles.'
        ),
      })
    );
    card.appendChild(head);

    const actions = el('div', { className: 'install-cta-stack' });
    actions.appendChild(
      el('a', {
        className: 'btn btn-primary install-cta-link',
        text: pickUiText(lang, '下载 Windows 安装包 (.exe)', 'Download Windows Setup (.exe)'),
        attrs: {
          href: this.links.windowsSetupUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-action': 'download-windows-setup',
        },
      })
    );
    actions.appendChild(
      el('a', {
        className: 'btn install-cta-link',
        text: pickUiText(lang, '下载免安装绿色版 (.exe)', 'Download Portable Build (.exe)'),
        attrs: {
          href: this.links.windowsPortableUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-action': 'download-windows-portable',
        },
      })
    );
    const pwaBtn = this.renderPwaPromptButton(
      lang,
      '一键安装桌面网页应用（零安全拦截弹窗）',
      'Install Desktop Web App (No SmartScreen)'
    );
    if (pwaBtn) actions.appendChild(pwaBtn);
    card.appendChild(actions);

    card.appendChild(
      this.renderStepList([
        pickUiText(
          lang,
          '个人电脑推荐「安装包」（无需管理员权限、自动检查 WebView2 并建快捷方式）；绿色版无需安装，但需系统已带 WebView2（Win10/11 通常内置）。',
          'Use Setup on personal PCs (no admin rights, auto-bootstraps WebView2 and shortcuts); Portable requires WebView2 already installed (standard on Win10/11).'
        ),
        pickUiText(
          lang,
          '首次运行若出现 Windows 蓝框拦截（未购商业代码签名），点「更多信息」→「仍要运行」即可；若受策略拦截可改用 Edge / Chrome 安装桌面网页版。',
          'If Windows SmartScreen appears (unsigned open-source build), click "More info" → "Run anyway"; on locked-down lab PCs, install via Edge/Chrome instead.'
        ),
        pickUiText(
          lang,
          '若直链提示 404（尚未发布首个安装包），请点底部「查看全部安装包版本」查看发布列表。',
          'If the direct link shows 404 before the first release is published, check "View All Releases" below.'
        ),
      ])
    );

    card.appendChild(
      el('p', {
        className: 'install-note',
        text: pickUiText(
          lang,
          '说明：Windows 客户端数据保存在当前系统的用户数据目录（不随 .exe 拷贝迁移），换机请使用「数据备份」导出/导入。macOS / Linux 可通过 Chrome / Edge 地址栏直接安装桌面版。',
          'Note: Windows app data lives in the local Windows user profile (not inside the .exe); use Backup to move progress across PCs. macOS/Linux can install directly from Chrome/Edge.'
        ),
      })
    );
    return card;
  }
}
