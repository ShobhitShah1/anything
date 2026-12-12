(() => {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const bodyEl = document.body;
  const articleBody = document.querySelector('.article-body');
  const articleWrap = document.querySelector('.article-wrap');

  // Progressive enhancement: upgrade article detail layout with sticky editorial rail,
  // auto-generated chapter index (TOC), scroll-spy, reading telemetry, and unified Android app dock
  if (articleBody && articleWrap) {
    const bar = document.createElement('div');
    bar.className = 'read-progress';
    bar.setAttribute('aria-hidden', 'true');
    bodyEl.prepend(bar);

    // Ensure hero image is wrapped in .article-hero-frame with figure index label
    const heroFig = document.querySelector('.article-hero');
    if (heroFig && !heroFig.querySelector('.article-hero-frame')) {
      const heroImg = heroFig.querySelector('img');
      const heroCap = heroFig.querySelector('figcaption');
      if (heroImg) {
        const frame = document.createElement('div');
        frame.className = 'article-hero-frame';
        heroImg.parentNode.insertBefore(frame, heroImg);
        frame.appendChild(heroImg);
      }
      if (heroCap && !heroCap.querySelector('.article-hero-figindex')) {
        const text = heroCap.textContent || '';
        heroCap.textContent = '';
        const span = document.createElement('span');
        span.textContent = text;
        const idx = document.createElement('span');
        idx.className = 'article-hero-figindex';
        idx.textContent = 'FIG. 01 // JOURNAL';
        heroCap.append(span, idx);
      }
    }

    // Normalize topbar: move category crumb cleanly beside "All essays" on the left,
    // remove extra jump/arrow clutter, and leave "Copy link" cleanly on the right.
    const topbar = document.querySelector('.article-topbar');
    const backLink = topbar?.querySelector('.article-back');
    const crumbEl = topbar?.querySelector('.article-crumb');
    if (topbar && backLink) {
      let leftGroup = topbar.querySelector('.article-topbar-left');
      if (!leftGroup) {
        leftGroup = document.createElement('div');
        leftGroup.className = 'article-topbar-left';
        topbar.prepend(leftGroup);
        leftGroup.appendChild(backLink);
      }
      if (crumbEl) {
        crumbEl.textContent = (crumbEl.textContent || '').replace(/^Journal\s*\/\s*/i, '').trim();
        leftGroup.appendChild(crumbEl);
      }
      topbar.querySelector('.article-android-jump')?.remove();
    }

    // Collect top-level headings inside article body
    const headings = Array.from(articleBody.querySelectorAll('h2')).filter(
      (h) => !h.closest('.article-cta') && !h.closest('.article-android-band'),
    );

    const slugify = (text, index) => {
      const base = text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      return base || `section-${index + 1}`;
    };

    headings.forEach((heading, i) => {
      if (!heading.id) {
        heading.id = slugify(heading.textContent || '', i);
      }
    });

    // Replace duplicate legacy .article-cta with unified #get-android showcase band,
    // or inject #get-android cleanly if not present yet.
    const existingCta = articleBody.querySelector('.article-cta');
    if (!document.getElementById('get-android')) {
      const androidBand = document.createElement('section');
      androidBand.className = 'article-android-band';
      androidBand.id = 'get-android';
      androidBand.setAttribute('aria-label', 'Download Anything for Android');
      androidBand.innerHTML = `
        <div class="article-android-copy">
          <p class="article-android-kicker">Android &amp; Web Companion</p>
          <h2>Keep your library in your <strong>pocket.</strong></h2>
          <p>
            Share links, posts, images, and thoughts straight from any Android app using the radial
            folder wheel. Start locally with no account wall, or sync cleanly across phone and desktop.
          </p>
          <ul class="article-android-facts">
            <li>Anything: Notes &amp; Bookmarks on Google Play</li>
            <li>Android Share Sheet</li>
            <li>Local-first + JSON export</li>
          </ul>
          <div class="article-android-actions">
            <a
              class="play-badge-link"
              href="https://play.google.com/store/apps/details?id=app.anything.mobile&amp;referrer=utm_source%3Danything_blog%26utm_medium%3Darticle_band%26utm_campaign%3Dandroid_download"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Get Anything on Google Play"
            >
              <img src="../assets/google-play-badge.png" width="646" height="250" alt="Get it on Google Play" />
            </a>
            <a class="blog-button" href="https://anything.universallabs.space/">Open web app</a>
            <a class="blog-read-link" href="anything-android-app-download-google-play.html">Android guide</a>
          </div>
        </div>
        <div class="article-android-visual" aria-hidden="true">
          <img
            class="android-phone-primary"
            src="../assets/mobile-home.png"
            width="1080"
            height="2400"
            alt=""
          />
          <img
            class="android-phone-secondary"
            src="../assets/mobile-capture.png"
            width="1080"
            height="2400"
            alt=""
          />
        </div>
      `;
      if (existingCta) {
        existingCta.replaceWith(androidBand);
      } else {
        const anchorTarget =
          articleBody.querySelector('.article-related') || articleBody.querySelector('.article-next');
        if (anchorTarget) {
          articleBody.insertBefore(androidBand, anchorTarget);
        } else {
          articleBody.appendChild(androidBand);
        }
      }
    } else if (existingCta) {
      existingCta.remove();
    }

    const androidBandEl = document.getElementById('get-android');
    const spyTargets = [...headings, ...(androidBandEl ? [androidBandEl] : [])].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );

    // Wrap article-body into 2-column .article-workspace with sticky .article-rail
    if (!articleBody.closest('.article-workspace')) {
      const workspace = document.createElement('div');
      workspace.className = 'article-workspace';

      const rail = document.createElement('aside');
      rail.className = 'article-rail';
      rail.setAttribute('aria-label', 'Article navigation and Android download');

      let secNum = 0;
      const tocLinksHtml = spyTargets
        .map((el) => {
          secNum += 1;
          const num = String(secNum).padStart(2, '0');
          if (el.id === 'get-android') {
            return `<a href="#get-android" data-toc-target="get-android"><span>${num}</span><span>Android app</span></a>`;
          }
          const label = (el.textContent || '').trim();
          return `<a href="#${el.id}" data-toc-target="${el.id}"><span>${num}</span><span>${label.replace(/</g, '&lt;')}</span></a>`;
        })
        .join('');

      rail.innerHTML = `
        <div class="rail-section">
          <p class="rail-label">
            <span>On this page</span>
            <span class="rail-progress-pct" data-read-pct>0%</span>
          </p>
          <div class="rail-progress-track" aria-hidden="true">
            <div class="rail-progress-fill" data-read-fill></div>
          </div>
          <nav class="rail-toc" aria-label="Table of contents">
            ${tocLinksHtml}
          </nav>
        </div>
        <div class="rail-app-dock">
          <div class="rail-app-peek" aria-hidden="true">
            <img src="../assets/mobile-home.png" width="1080" height="2400" alt="" />
          </div>
          <p class="rail-app-title">Anything for Android</p>
          <p class="rail-app-desc">Save from Android’s Share menu in one thumb motion.</p>
          <a
            class="rail-play-badge"
            href="https://play.google.com/store/apps/details?id=app.anything.mobile&amp;referrer=utm_source%3Danything_blog%26utm_medium%3Drail_dock%26utm_campaign%3Dandroid_download"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Get Anything on Google Play"
          >
            <img src="../assets/google-play-badge.png" width="646" height="250" alt="Get it on Google Play" />
          </a>
          <div class="rail-app-links">
            <a href="anything-android-app-download-google-play.html">Android setup &amp; features</a>
            <a href="https://anything.universallabs.space/">Launch web app</a>
          </div>
        </div>
      `;

      // Mobile inline collapsible table of contents
      if (headings.length >= 2) {
        const mobileToc = document.createElement('details');
        mobileToc.className = 'article-mobile-toc';
        let mobileNum = 0;
        const mobileNavLinks = spyTargets
          .map((el) => {
            mobileNum += 1;
            const num = String(mobileNum).padStart(2, '0');
            if (el.id === 'get-android') {
              return `<a href="#get-android">${num}. Download Anything for Android</a>`;
            }
            return `<a href="#${el.id}">${num}. ${(el.textContent || '').trim().replace(/</g, '&lt;')}</a>`;
          })
          .join('');
        mobileToc.innerHTML = `
          <summary>In this guide (${headings.length} sections)</summary>
          <nav aria-label="Jump to section">
            ${mobileNavLinks}
          </nav>
        `;
        articleBody.prepend(mobileToc);
      }

      articleBody.parentNode.insertBefore(workspace, articleBody);
      workspace.append(articleBody, rail);
    }

    // Live scroll progress + active chapter scroll-spy
    const pctLabel = document.querySelector('[data-read-pct]');
    const railFill = document.querySelector('[data-read-fill]');
    const tocLinks = Array.from(document.querySelectorAll('.rail-toc a[data-toc-target]'));

    let ticking = false;
    const updateProgress = () => {
      ticking = false;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / docHeight)) : 0;
      const scale = `scaleX(${ratio.toFixed(4)})`;
      bar.style.transform = scale;
      if (railFill) {
        railFill.style.transform = scale;
      }
      if (pctLabel) {
        pctLabel.textContent = `${Math.round(ratio * 100)}%`;
      }

      if (spyTargets.length && tocLinks.length) {
        const threshold = Math.min(300, Math.round(window.innerHeight * 0.35));
        let currentId = spyTargets[0].id;
        for (const el of spyTargets) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= threshold) {
            currentId = el.id;
          }
        }
        tocLinks.forEach((link) => {
          link.classList.toggle('is-active', link.dataset.tocTarget === currentId);
        });
      }
    };

    updateProgress();
    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(updateProgress);
        }
      },
      { passive: true },
    );
  }

  // Instant search + topic filtering on blog index
  const filterButtons = document.querySelectorAll('.blog-filter');
  const gridCards = Array.from(document.querySelectorAll('.blog-entry'));
  const searchInput = document.getElementById('blog-search');
  const searchClear = document.querySelector('[data-search-clear]');
  const searchHint = document.querySelector('[data-search-hint]');
  const searchStatus = document.querySelector('[data-search-status]');
  const searchEmpty = document.querySelector('[data-search-empty]');
  const searchReset = document.querySelector('[data-search-reset]');
  const leadStory = document.querySelector('.blog-lead');

  if (gridCards.length && (filterButtons.length || searchInput)) {
    let activeTopic = 'all';
    const cardSearchText = new Map(
      gridCards.map((card) => [
        card,
        `${card.textContent || ''} ${card.dataset.keywords || ''}`.toLowerCase(),
      ]),
    );

    const applyFilterAndSearch = () => {
      const query = (searchInput?.value || '').trim().toLowerCase();
      const terms = query ? query.split(/\s+/).filter(Boolean) : [];
      const isFiltered = activeTopic !== 'all' || terms.length > 0;

      if (leadStory) {
        leadStory.hidden = isFiltered;
      }
      if (searchClear) {
        searchClear.hidden = query.length === 0;
      }
      if (searchHint) {
        searchHint.hidden = query.length > 0;
      }

      let visibleCount = 0;
      gridCards.forEach((card) => {
        const hideLeadDup = !isFiltered && card.hasAttribute('data-lead-duplicate');
        const topicMatch = activeTopic === 'all' || card.dataset.topic === activeTopic;
        const haystack = cardSearchText.get(card) || '';
        const queryMatch = !terms.length || terms.every((term) => haystack.includes(term));
        const match = !hideLeadDup && topicMatch && queryMatch;

        card.hidden = !match;
        card.classList.remove('is-filtering-in');
        if (match) {
          if (!prefersReduced && isFiltered) {
            card.style.animationDelay = `${Math.min(visibleCount * 24, 160)}ms`;
            void card.offsetWidth;
            card.classList.add('is-filtering-in');
          } else {
            card.style.animationDelay = '';
          }
          visibleCount += 1;
        } else {
          card.style.animationDelay = '';
        }
      });

      if (searchStatus) {
        searchStatus.textContent = isFiltered
          ? `${visibleCount} of ${gridCards.length} matching`
          : `${gridCards.length} essays & guides`;
      }
      if (searchEmpty) {
        searchEmpty.hidden = visibleCount > 0;
      }
    };

    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTopic = btn.dataset.topic || 'all';
        filterButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        applyFilterAndSearch();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', applyFilterAndSearch);
      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && searchInput.value) {
          searchInput.value = '';
          applyFilterAndSearch();
        }
      });
      document.addEventListener('keydown', (event) => {
        if (
          event.key === '/' &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          document.activeElement !== searchInput &&
          !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
        ) {
          event.preventDefault();
          searchInput.focus();
        }
      });
    }

    if (searchClear) {
      searchClear.addEventListener('click', () => {
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        applyFilterAndSearch();
      });
    }

    if (searchReset) {
      searchReset.addEventListener('click', () => {
        if (searchInput) searchInput.value = '';
        activeTopic = 'all';
        filterButtons.forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.topic === 'all')),
        );
        applyFilterAndSearch();
      });
    }

    applyFilterAndSearch();
  }

  // Copy article link button in top editorial bar
  document.querySelectorAll('[data-copy-url]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = window.location.href.split('#')[0];
      try {
        await navigator.clipboard.writeText(url);
        const orig = btn.textContent;
        btn.textContent = 'Copied link';
        btn.classList.add('is-copied');
        window.setTimeout(() => {
          btn.textContent = orig;
          btn.classList.remove('is-copied');
        }, 1600);
      } catch {
        window.prompt('Copy article link:', url);
      }
    });
  });

  // Live persistent article read counts (local preview endpoint in dev, Cloudflare D1 worker in prod)
  const isLocalHost =
    window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  const viewsEndpoint = isLocalHost
    ? '/blog/views'
    : 'https://anything-ai.aivideomaker.workers.dev/blog/views';
  const viewNumberFormatter = new Intl.NumberFormat('en-US');

  const extractBlogSlug = (hrefOrPath) =>
    String(hrefOrPath || '')
      .split('#')[0]
      .split('?')[0]
      .split('/')
      .pop()
      ?.replace(/\.html$/i, '')
      .toLowerCase() || '';

  const renderMetaViews = (metaEl, count) => {
    if (!metaEl || typeof count !== 'number' || !Number.isFinite(count) || count < 0) return;
    let viewsEl = metaEl.querySelector('.blog-views');
    if (!viewsEl) {
      viewsEl = document.createElement('span');
      viewsEl.className = 'blog-views';
      metaEl.appendChild(viewsEl);
    }
    viewsEl.textContent = `${viewNumberFormatter.format(count)} ${count === 1 ? 'view' : 'views'}`;
  };

  if (articleBody && articleWrap && document.visibilityState !== 'prerender') {
    const slug = extractBlogSlug(window.location.pathname);
    const articleMeta = document.querySelector('.article-header .blog-meta');
    if (slug && slug !== 'index' && /^[a-z0-9][a-z0-9-]{1,120}$/.test(slug) && articleMeta) {
      const sessionKey = `anything_blog_viewed_${slug}`;
      let alreadyViewed = false;
      try {
        alreadyViewed = window.sessionStorage.getItem(sessionKey) === '1';
      } catch {
        alreadyViewed = false;
      }

      const loadArticleViews = async () => {
        try {
          const response = alreadyViewed
            ? await fetch(`${viewsEndpoint}?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' })
            : await fetch(viewsEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ slug }),
                keepalive: true,
              });
          if (!response.ok) return;
          const payload = await response.json();
          if (typeof payload?.views === 'number') {
            renderMetaViews(articleMeta, payload.views);
            if (!alreadyViewed) {
              try {
                window.sessionStorage.setItem(sessionKey, '1');
              } catch {
                // Ignore storage restriction errors in private sessions.
              }
            }
          }
        } catch {
          // Non-fatal if offline or view service unreachable.
        }
      };
      void loadArticleViews();
    }
  } else if (document.querySelector('.blog-grid') || document.querySelector('.blog-lead')) {
    const hydrateIndexViews = async () => {
      try {
        const response = await fetch(viewsEndpoint, { cache: 'no-store' });
        if (!response.ok) return;
        const payload = await response.json();
        const counts = payload?.counts;
        if (!counts || typeof counts !== 'object') return;
        document.querySelectorAll('.blog-lead, .blog-entry').forEach((card) => {
          const link = card.querySelector('a.blog-cover[href], h2 a[href], h3 a[href]');
          const meta = card.querySelector('.blog-meta');
          if (!link || !meta) return;
          const slug = extractBlogSlug(link.getAttribute('href'));
          if (!slug) return;
          renderMetaViews(meta, Number(counts[slug] || 0));
        });
      } catch {
        // Non-fatal if offline or view service unreachable.
      }
    };
    void hydrateIndexViews();
  }

  // Smooth height animation for FAQ accordions
  document.querySelectorAll('.article-faq details').forEach((details) => {
    const summary = details.querySelector('summary');
    const answer = details.querySelector('p');
    if (!summary || !answer || prefersReduced) return;

    let anim = null;
    summary.addEventListener('click', (event) => {
      event.preventDefault();
      if (anim) anim.cancel();

      if (!details.open) {
        details.open = true;
        const targetHeight = details.offsetHeight;
        details.style.overflow = 'hidden';
        const headerHeight = summary.offsetHeight + 28;
        anim = details.animate(
          { height: [`${headerHeight}px`, `${targetHeight}px`] },
          { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
        anim.onfinish = () => {
          details.style.height = '';
          details.style.overflow = '';
          anim = null;
        };
      } else {
        const startHeight = details.offsetHeight;
        const endHeight = summary.offsetHeight + 28;
        details.style.overflow = 'hidden';
        anim = details.animate(
          { height: [`${startHeight}px`, `${endHeight}px`] },
          { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
        anim.onfinish = () => {
          details.open = false;
          details.style.height = '';
          details.style.overflow = '';
          anim = null;
        };
      }
    });
  });

  // Reveal mid-article memes smoothly on scroll
  const memes = document.querySelectorAll('.article-meme');
  if (memes.length && !prefersReduced && 'IntersectionObserver' in window) {
    memes.forEach((m) => m.classList.add('is-animated'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.05, rootMargin: '120px 0px 120px 0px' },
    );
    memes.forEach((m) => io.observe(m));
  }

  // Progressive smooth page exit fallback when cross-document View Transitions aren't active
  const supportsViewTransition =
    'CSSRule' in window &&
    typeof document.startViewTransition === 'function' &&
    window.CSS &&
    CSS.supports &&
    CSS.supports('view-transition-name', 'none');

  if (!prefersReduced && !supportsViewTransition) {
    document.addEventListener('click', (event) => {
      const anchor = event.target.closest('a[href]');
      if (!anchor) return;
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        anchor.target === '_blank'
      ) {
        return;
      }
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || /^(https?:|mailto:)/.test(href)) return;
      event.preventDefault();
      bodyEl.classList.add('is-leaving');
      window.setTimeout(() => {
        window.location.href = anchor.href;
      }, 130);
    });
  }
})();
