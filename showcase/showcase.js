const STORAGE_KEY = 'color-scheme';
const metaColorScheme = document.querySelector('meta[name="color-scheme"]');
const themeToggleBtn = document.getElementById('themeToggle');

function getSystemScheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function getRenderedScheme() {
  return getStoredScheme() ?? getSystemScheme();
}

function syncSchemeToDom(storedScheme) {
  if (metaColorScheme) {
    metaColorScheme.content = storedScheme ?? 'light dark';
  }
  const widgetTheme = storedScheme ?? 'auto';
  document.querySelectorAll('github-yearly-stats').forEach((el) => {
    el.setAttribute('theme', widgetTheme);
  });
}

function toggleColorScheme() {
  const rendered = getRenderedScheme();
  const target = rendered === 'dark' ? 'light' : 'dark';
  const system = getSystemScheme();

  let nextStored = null;
  if (target !== system) {
    nextStored = target;
    try {
      localStorage.setItem(STORAGE_KEY, target);
    } catch {}
  } else {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  syncSchemeToDom(nextStored);
}

syncSchemeToDom(getStoredScheme());

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', toggleColorScheme);
}

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) {
    syncSchemeToDom(getStoredScheme());
  }
});

// Copy-to-clipboard buttons (supports data-copy-text or data-copy-target)
document.querySelectorAll('[data-copy-text], [data-copy-target]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copyText
      ? btn.dataset.copyText
      : document.getElementById(btn.dataset.copyTarget)?.textContent || '';
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1500);
    } catch {}
  });
});

// Landing page interactive preview switcher
const previewWidget = document.getElementById('livePreviewWidget');
const previewOpenExample = document.getElementById('previewOpenExample');
const previewCaption = document.getElementById('previewCaption');

if (previewWidget) {
  const datasets = {
    duo: {
      src: 'data/duo-builder.json',
      href: 'examples/duo-builder.html',
      label: 'Open 2-account example page →',
      caption: 'Viewing Alex Rivera (@alex-personal + @alex-work) · 2 accounts · 18 months'
    },
    triple: {
      src: 'data/triple-stack.json',
      href: 'examples/triple-stack.html',
      label: 'Open 3-account example page →',
      caption: 'Viewing Maya Lin (@maya-oss + @maya-startup + @maya-agency) · 3 accounts · 3 years'
    }
  };

  let activeDataset = 'duo';
  let activeMode = 'full';

  const updatePreviewLinks = () => {
    const meta = datasets[activeDataset];
    if (previewOpenExample && meta) {
      previewOpenExample.href = activeMode === 'calendar' ? 'examples/portfolio-embed.html' : meta.href;
      previewOpenExample.textContent =
        activeMode === 'calendar' ? 'Open portfolio embed example →' : meta.label;
    }
    if (previewCaption && meta) {
      previewCaption.textContent = meta.caption;
    }
  };

  document.querySelectorAll('[data-preview-dataset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.previewDataset;
      if (!datasets[key] || key === activeDataset) return;
      activeDataset = key;
      document.querySelectorAll('[data-preview-dataset]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      previewWidget.setAttribute('src', datasets[key].src);
      previewWidget.setAttribute('href', datasets[key].href);
      updatePreviewLinks();
    });
  });

  document.querySelectorAll('[data-preview-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.previewMode;
      if (!mode || mode === activeMode) return;
      activeMode = mode;
      document.querySelectorAll('[data-preview-mode]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      previewWidget.setAttribute('mode', mode);
      updatePreviewLinks();
    });
  });

  updatePreviewLinks();
}
