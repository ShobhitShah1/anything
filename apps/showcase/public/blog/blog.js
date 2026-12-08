(() => {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Top reading progress indicator on article pages
  const bodyEl = document.body;
  const articleBody = document.querySelector('.article-body');
  if (articleBody) {
    const bar = document.createElement('div');
    bar.className = 'read-progress';
    bar.setAttribute('aria-hidden', 'true');
    bodyEl.prepend(bar);

    let ticking = false;
    const updateProgress = () => {
      ticking = false;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / docHeight)) : 0;
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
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

  // Smooth topic filtering on blog index
  const filterButtons = document.querySelectorAll('.blog-filter');
  const gridCards = document.querySelectorAll('.blog-entry');
  if (filterButtons.length && gridCards.length) {
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const topic = btn.dataset.topic;
        filterButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        let visibleIndex = 0;
        gridCards.forEach((card) => {
          const match = topic === 'all' || card.dataset.topic === topic;
          card.hidden = !match;
          card.classList.remove('is-filtering-in');
          if (match && !prefersReduced) {
            card.style.animationDelay = `${Math.min(visibleIndex * 28, 180)}ms`;
            void card.offsetWidth;
            card.classList.add('is-filtering-in');
            visibleIndex += 1;
          } else {
            card.style.animationDelay = '';
          }
        });
      });
    });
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
        const startHeight = details.offsetHeight;
        const targetHeight = startHeight;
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
