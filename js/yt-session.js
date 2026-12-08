/* ========================================================
   AURIX — MUSIC SEARCH & DIRECT SESSION PLAYBACK
   Clean Spotlight-style music search by song or artist name.
   Abstracts extraction behind smooth animations and plays
   directly with a 3D CD in Lyrics Mode.
   ======================================================== */

(function () {
  'use strict';

  function initYTSessionModal() {
    const openBtn = document.getElementById('nav-yt-btn');
    const modal = document.getElementById('yt-extract-modal');
    const overlay = document.getElementById('yt-extract-overlay');
    const closeBtn = document.getElementById('yt-extract-close');
    const form = document.getElementById('yt-extract-form');
    const input = document.getElementById('yt-query-input');
    const resultsBox = document.getElementById('music-search-results');
    const loadingStage = document.getElementById('music-loading-stage');
    const loadingLabel = document.getElementById('music-loading-label');
    const statusBox = document.getElementById('yt-extract-status');

    if (!modal) return;

    let searchTimer = null;
    let activeSearchSeq = 0;
    let isPlayingRequest = false;

    function resetBody() {
      if (loadingStage) loadingStage.classList.remove('is-active');
      if (resultsBox) resultsBox.style.display = 'block';
      if (statusBox) {
        statusBox.style.display = 'none';
        statusBox.textContent = '';
        statusBox.classList.remove('is-error');
      }
    }

    function openModal() {
      resetBody();
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      setTimeout(() => {
        if (input) input.focus();
      }, 60);
    }

    function closeModal() {
      if (isPlayingRequest) return;
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
    }

    function showError(msg) {
      if (loadingStage) loadingStage.classList.remove('is-active');
      if (resultsBox) resultsBox.style.display = 'block';
      if (statusBox) {
        statusBox.textContent = msg;
        statusBox.style.display = 'block';
        statusBox.classList.add('is-error');
      }
    }

    function showLoading(label) {
      if (statusBox) statusBox.style.display = 'none';
      if (resultsBox) resultsBox.style.display = 'none';
      if (loadingLabel) loadingLabel.textContent = label || 'Preparing track...';
      if (loadingStage) loadingStage.classList.add('is-active');
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderResults(items) {
      if (!resultsBox) return;
      if (!items || !items.length) {
        resultsBox.innerHTML = '<div class="music-search-hint">No matching tracks found. Try another song or artist.</div>';
        return;
      }

      resultsBox.innerHTML = '';
      items.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'music-result-item';
        row.style.animationDelay = `${idx * 38}ms`;

        const thumbHtml = item.thumbnail
          ? `<img class="music-result-thumb" src="${escapeHtml(item.thumbnail)}" alt="">`
          : `<div class="music-result-thumb"></div>`;

        row.innerHTML = `
          ${thumbHtml}
          <div class="music-result-meta">
            <div class="music-result-title">${escapeHtml(item.title)}</div>
            <div class="music-result-artist">${escapeHtml(item.artist)}</div>
          </div>
          ${item.durationText ? `<span class="music-result-duration">${escapeHtml(item.durationText)}</span>` : ''}
          <div class="music-result-play" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z"/>
            </svg>
          </div>
        `;

        row.addEventListener('click', () => {
          playQueryDirectly(item.url, item.title);
        });

        resultsBox.appendChild(row);
      });
    }

    async function performSearch(query) {
      const seq = ++activeSearchSeq;
      if (!query) {
        if (resultsBox) {
          resultsBox.innerHTML = '<div class="music-search-hint">Type a song or artist name to search &amp; play</div>';
        }
        return;
      }

      if (/^https?:\/\//i.test(query)) {
        // Direct link pasted — show clean single-click play prompt
        if (resultsBox) {
          resultsBox.innerHTML = '<div class="music-search-hint">Press Enter to play this track</div>';
        }
        return;
      }

      if (resultsBox) {
        resultsBox.innerHTML = '<div class="music-search-hint">Searching tracks...</div>';
      }

      try {
        const resp = await fetch('/api/yt-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query })
        });
        const data = await resp.json().catch(() => null);
        if (seq !== activeSearchSeq || isPlayingRequest) return;

        if (!resp.ok || !data || !data.ok) {
          throw new Error((data && data.error) || 'Search failed.');
        }
        renderResults(data.results || []);
      } catch (err) {
        if (seq !== activeSearchSeq || isPlayingRequest) return;
        if (resultsBox) {
          resultsBox.innerHTML = `<div class="music-search-hint">${escapeHtml(err.message || 'Could not search tracks.')}</div>`;
        }
      }
    }

    async function playQueryDirectly(queryOrUrl, displayTitle) {
      if (isPlayingRequest || !queryOrUrl) return;
      isPlayingRequest = true;
      showLoading(displayTitle ? `Preparing "${displayTitle}"...` : 'Preparing track...');

      try {
        const resp = await fetch('/api/yt-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: queryOrUrl })
        });

        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data || !data.ok || !data.song) {
          throw new Error((data && data.error) || 'Could not load track.');
        }

        const song = data.song;
        if (loadingLabel) loadingLabel.textContent = 'Loading disc & lyrics...';

        if (typeof addSongToCollection === 'function') {
          await addSongToCollection(song, true);
        }

        if (!window.isLyricsMode && typeof window.toggleLyricsMode === 'function') {
          window.toggleLyricsMode();
        }

        isPlayingRequest = false;
        if (input) input.value = '';
        closeModal();

        if (typeof showToast === 'function') {
          showToast(`Now playing: ${song.title} — ${song.artist}`);
        }
      } catch (err) {
        console.error('[AuriX Search Play]', err);
        isPlayingRequest = false;
        showError(err.message || 'Could not play track.');
      }
    }

    if (openBtn) {
      openBtn.addEventListener('click', (e) => {
        e.preventDefault();
        openModal();
      });
    }
    if (overlay) overlay.addEventListener('click', closeModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) {
        closeModal();
        return;
      }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        openModal();
      }
    });

    if (input) {
      input.addEventListener('input', () => {
        clearTimeout(searchTimer);
        const q = input.value.trim();
        searchTimer = setTimeout(() => {
          performSearch(q);
        }, 420);
      });
    }

    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        clearTimeout(searchTimer);
        const q = (input ? input.value : '').trim();
        if (!q) return;
        playQueryDirectly(q, q);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initYTSessionModal);
  } else {
    initYTSessionModal();
  }
})();
