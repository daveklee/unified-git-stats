const STORAGE_KEY = 'color-scheme';
const metaColorScheme = document.querySelector('meta[name="color-scheme"]');
const themeToggleBtn = document.getElementById('themeToggle');
const statsWidget = document.getElementById('statsWidget');
const embedDialog = document.getElementById('embedDialog');
const openEmbedBtn = document.getElementById('openEmbedBtn');
const demoBanner = document.getElementById('demoBanner');
const dismissDemoBtn = document.getElementById('dismissDemoBtn');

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
  if (statsWidget) {
    statsWidget.setAttribute('theme', storedScheme ?? 'auto');
  }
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

// Initialize theme sync
syncSchemeToDom(getStoredScheme());

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', toggleColorScheme);
}

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) {
    syncSchemeToDom(getStoredScheme());
  }
});

// Embed dialog + mandatory Safari fallback for closedby="any"
if (embedDialog && openEmbedBtn) {
  const populateEmbedSnippets = () => {
    const dataUrl = new URL('data/github-stats.json', window.location.href).href;
    const widgetUrl = new URL('github-stats-widget.js', window.location.href).href;

    const fullEl = document.getElementById('embedFullCode');
    const compactEl = document.getElementById('embedCompactCode');

    if (fullEl) {
      fullEl.textContent =
        `<script type="module" src="${widgetUrl}"><\/script>\n` +
        `<github-yearly-stats\n` +
        `  src="${dataUrl}"\n` +
        `  default-year="last-12-months"\n` +
        `  default-account="all">\n` +
        `</github-yearly-stats>`;
    }

    if (compactEl) {
      compactEl.textContent =
        `<script type="module" src="${widgetUrl}"><\/script>\n` +
        `<github-yearly-stats\n` +
        `  src="${dataUrl}"\n` +
        `  mode="calendar"\n` +
        `  href="${window.location.href}"\n` +
        `  cta-label="Explore Full Stats">\n` +
        `</github-yearly-stats>`;
    }
  };

  openEmbedBtn.addEventListener('click', () => {
    populateEmbedSnippets();
    embedDialog.showModal();
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    embedDialog.addEventListener('click', (event) => {
      if (event.target !== embedDialog) return;
      const rect = embedDialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!isDialogContent) {
        embedDialog.close();
      }
    });
  }

  embedDialog.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetEl = document.getElementById(btn.dataset.copyTarget);
      if (!targetEl) return;
      try {
        await navigator.clipboard.writeText(targetEl.textContent);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = orig;
        }, 1600);
      } catch {}
    });
  });
}

if (dismissDemoBtn && demoBanner) {
  dismissDemoBtn.addEventListener('click', () => {
    demoBanner.hidden = true;
  });
}

function createExternalArrowSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p1.setAttribute('d', 'M7 17 17 7');
  const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p2.setAttribute('d', 'M7 7h10v10');
  svg.append(p1, p2);
  return svg;
}

async function hydratePageFromStats() {
  try {
    const res = await fetch('data/github-stats.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const profile = data.meta?.profile || {};
    const accounts = Array.isArray(data.accounts) ? data.accounts : [];
    const accent = profile.accent || accounts[0]?.color;
    if (accent) {
      document.documentElement.style.setProperty('--ugs-accent', accent);
    }

    const brandNameEl = document.getElementById('brandName');
    if (brandNameEl && profile.name) {
      brandNameEl.textContent = profile.name;
    }

    const titleText = data.meta?.title || 'Yearly Code Activity';
    document.title = profile.name ? `${titleText} — ${profile.name}` : titleText;

    const heroTitleEl = document.getElementById('heroTitle');
    if (heroTitleEl) heroTitleEl.textContent = titleText;

    const heroSubtitleEl = document.getElementById('heroSubtitle');
    if (heroSubtitleEl && data.meta?.subtitle) {
      heroSubtitleEl.textContent = data.meta.subtitle;
    }

    const heroEyebrowText = document.getElementById('heroEyebrowText');
    if (heroEyebrowText && accounts.length) {
      heroEyebrowText.textContent = `Unified GitHub Activity · ${accounts.map((a) => `@${a.username}`).join(' + ')}`;
    }

    if (demoBanner && data.meta?.isDemo) {
      demoBanner.hidden = false;
    }

    const heroLinksEl = document.getElementById('heroLinks');
    if (heroLinksEl) {
      heroLinksEl.textContent = '';
      if (profile.website) {
        const siteLink = document.createElement('a');
        siteLink.className = 'ugs-account-pill';
        siteLink.href = profile.website;
        siteLink.target = '_blank';
        siteLink.rel = 'noopener noreferrer';
        siteLink.textContent = 'Website';
        siteLink.append(createExternalArrowSvg());
        heroLinksEl.append(siteLink);
      }

      for (const acc of accounts) {
        const link = document.createElement('a');
        link.className = 'ugs-account-pill';
        link.href = acc.url || `https://github.com/${acc.username}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';

        const dot = document.createElement('span');
        dot.className = 'ugs-account-swatch';
        dot.style.background = acc.color || '#34d399';

        const label = document.createElement('span');
        label.textContent =
          acc.label && acc.label.toLowerCase() !== acc.username.toLowerCase()
            ? `${acc.label} (@${acc.username})`
            : `@${acc.username}`;

        link.append(dot, label, createExternalArrowSvg());
        heroLinksEl.append(link);
      }
    }

    const footerMetaEl = document.getElementById('footerMeta');
    if (footerMetaEl && data.meta?.referenceDate) {
      const ownerPrefix = profile.name ? `${profile.name} · ` : '';
      footerMetaEl.textContent = `${ownerPrefix}Updated ${data.meta.referenceDate}`;
    }
  } catch (err) {
    const errEl = document.getElementById('loadError');
    if (errEl) {
      errEl.hidden = false;
      errEl.textContent = `Could not load stats data (data/github-stats.json): ${err.message}`;
    }
  }
}

hydratePageFromStats();
