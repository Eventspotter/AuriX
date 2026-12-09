/* ========================================================
   AURIX — SL-1200MK2 TURNTABLE DECK CONTROLLER (Lyrics Mode)
   - Pixel-accurate Three.js camera projection alignment
   - Smooth tonearm drop/lift & strobe LED sync with Play/Pause
   - Hardware Start/Stop, 33/45 RPM, and ±8% Pitch Fader
   ======================================================== */

(function () {
  'use strict';

  window.turntableBaseRPM = 0.018;
  window.turntableSpinSpeed = 0;
  window.turntablePlatterAngle = 0;
  window.isTurntableArmLifted = false;

  const STACK_DISC_SCALE = 0.62;

  function syncTurntableGeometry() {
    const deck = document.getElementById('turntable-deck');
    const armLayer = document.getElementById('turntable-tonearm-layer');
    const ctrlLayer = document.getElementById('turntable-controls-layer');
    const platterWell = document.getElementById('turntable-platter-well');
    if (!deck || !armLayer || !ctrlLayer || !platterWell) return;
    if (typeof camera === 'undefined' || typeof THREE === 'undefined') return;

    const stackDiscScale = (typeof window.getStackDiscScale === 'function') ? window.getStackDiscScale() : 0.62;
    const targetGalleryX = (typeof window.getStackGalleryX === 'function') ? window.getStackGalleryX() : -1.1;
    const targetGalleryY = (typeof window.getStackGalleryY === 'function') ? window.getStackGalleryY() : 0.04;
    const origScale = (typeof window.getOrigGalleryScale === 'function') ? window.getOrigGalleryScale() : 1.08;

    const worldCenter = new THREE.Vector3(targetGalleryX, targetGalleryY, 0.5 * origScale);
    const worldEdge = new THREE.Vector3(targetGalleryX + stackDiscScale * origScale, targetGalleryY, 0.5 * origScale);

    camera.updateMatrixWorld();
    const ndcCenter = worldCenter.clone().project(camera);
    const ndcEdge = worldEdge.clone().project(camera);

    const cx = (ndcCenter.x * 0.5 + 0.5) * window.innerWidth;
    const cy = (-ndcCenter.y * 0.5 + 0.5) * window.innerHeight;
    const edgePxX = (ndcEdge.x * 0.5 + 0.5) * window.innerWidth;
    const discRadiusPx = Math.max(72, Math.abs(edgePxX - cx));

    const deckW = Math.round(discRadiusPx * 2.95);
    const deckH = Math.round(discRadiusPx * 2.34);
    const platterSize = Math.round(discRadiusPx * 2.16);

    // Keep deck cleanly inside left half without clipping left edge
    const rawCenterX = Math.round(cx + deckW * 0.07);
    const minCenterX = Math.round(deckW / 2 + 24);
    const deckCenterX = Math.max(minCenterX, rawCenterX);
    const deckCenterY = Math.round(cy);

    [deck, armLayer, ctrlLayer].forEach((el) => {
      el.style.width = `${deckW}px`;
      el.style.height = `${deckH}px`;
      el.style.left = `${deckCenterX}px`;
      el.style.top = `${deckCenterY}px`;
    });

    platterWell.style.width = `${platterSize}px`;
    platterWell.style.height = `${platterSize}px`;
    // Align platter center exactly to the 3D CD center cx
    platterWell.style.left = `${Math.round(deckW / 2 - (deckCenterX - cx))}px`;
    platterWell.style.top = `${Math.round(deckH * 0.5)}px`;
  }
  window.syncTurntableGeometry = syncTurntableGeometry;

  let turntableShowTimer = null;

  function showTurntableDeck(show) {
    const deck = document.getElementById('turntable-deck');
    const armLayer = document.getElementById('turntable-tonearm-layer');
    const ctrlLayer = document.getElementById('turntable-controls-layer');
    if (!deck || !armLayer || !ctrlLayer) return;

    clearTimeout(turntableShowTimer);

    if (show) {
      syncTurntableGeometry();
      turntableShowTimer = setTimeout(() => {
        if (!window.isLyricsMode) return;
        syncTurntableGeometry();
        deck.classList.add('is-visible');
        armLayer.classList.add('is-visible');
        ctrlLayer.classList.add('is-visible');
        const audio = document.getElementById('real-audio-player');
        setTurntablePlayState(Boolean(audio && !audio.paused));
      }, 420);
    } else {
      deck.classList.remove('is-visible', 'is-spinning');
      armLayer.classList.remove('is-visible', 'is-engaged');
      ctrlLayer.classList.remove('is-visible');
    }
  }
  window.showTurntableDeck = showTurntableDeck;

  function setTurntablePlayState(playing) {
    const deck = document.getElementById('turntable-deck');
    const armLayer = document.getElementById('turntable-tonearm-layer');
    if (!deck || !armLayer) return;

    const active = Boolean(playing && window.isLyricsMode && !window.isTurntableArmLifted);
    deck.classList.toggle('is-spinning', active);
    armLayer.classList.toggle('is-engaged', active);
  }
  window.setTurntablePlayState = setTurntablePlayState;

  function initTurntableControls() {
    const rpm33Btn = document.getElementById('tt-rpm-33');
    const rpm45Btn = document.getElementById('tt-rpm-45');
    const pitchTrack = document.getElementById('tt-pitch-track');
    const pitchThumb = document.getElementById('tt-pitch-thumb');
    const pitchVal = document.getElementById('tt-pitch-val');

    if (rpm33Btn && rpm45Btn) {
      rpm33Btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.turntableBaseRPM = 0.018;
        rpm33Btn.classList.add('is-active');
        rpm45Btn.classList.remove('is-active');
      });
      rpm45Btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.turntableBaseRPM = 0.028;
        rpm45Btn.classList.add('is-active');
        rpm33Btn.classList.remove('is-active');
      });
    }

    if (pitchTrack && pitchThumb && pitchVal) {
      let isDraggingPitch = false;

      const applyPitchFromRatio = (ratio) => {
        // ratio: 0 (top, -8%) to 1 (bottom, +8%)
        const clamped = Math.min(1, Math.max(0, ratio));
        const pctOffset = (clamped - 0.5) * 16; // -8.0 to +8.0
        const rate = 1 + pctOffset / 100;
        const audio = document.getElementById('real-audio-player');
        if (audio) {
          audio.playbackRate = rate;
        }
        pitchThumb.style.top = `${12 + clamped * 76}%`;
        const sign = pctOffset > 0.05 ? '+' : '';
        pitchVal.textContent = `${sign}${pctOffset.toFixed(1)}%`;
      };

      const updateFromPointer = (clientY) => {
        const rect = pitchTrack.getBoundingClientRect();
        const ratio = (clientY - rect.top) / rect.height;
        applyPitchFromRatio(ratio);
      };

      pitchTrack.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        isDraggingPitch = true;
        updateFromPointer(e.clientY);
        try { pitchTrack.setPointerCapture(e.pointerId); } catch (_) {}
      });

      pitchTrack.addEventListener('pointermove', (e) => {
        if (!isDraggingPitch) return;
        updateFromPointer(e.clientY);
      });

      const stopPitchDrag = (e) => {
        if (!isDraggingPitch) return;
        isDraggingPitch = false;
        try { pitchTrack.releasePointerCapture(e.pointerId); } catch (_) {}
      };
      pitchTrack.addEventListener('pointerup', stopPitchDrag);
      pitchTrack.addEventListener('pointercancel', stopPitchDrag);

      pitchTrack.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        applyPitchFromRatio(0.5);
      });
    }

    window.addEventListener('resize', () => {
      if (window.isLyricsMode) {
        syncTurntableGeometry();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTurntableControls);
  } else {
    initTurntableControls();
  }
})();
