/* ========================================================
   AURIX — APPLICATION BOOTSTRAP, RESIZING & RENDER LOOP
   ======================================================== */

// Responsive Resizing (Centered hero CD matching authentic A24 layout)
function handleResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);

  if (typeof galleryGroup !== 'undefined') {
    const origY = (typeof window.getOrigGalleryY === 'function') ? window.getOrigGalleryY() : (window.innerWidth < 768 ? 0.08 : window.innerWidth < 1024 ? 0.06 : 0.04);
    const origScale = (typeof window.getOrigGalleryScale === 'function') ? window.getOrigGalleryScale() : (window.innerWidth < 768 ? 0.85 : window.innerWidth < 1024 ? 0.96 : 1.08);

    if (window.isLyricsMode) {
      const targetGalleryX = (typeof window.getStackGalleryX === 'function') ? window.getStackGalleryX() : -1.35;
      galleryGroup.position.set(targetGalleryX, origY, 0);
      galleryGroup.scale.setScalar(origScale);
      galleryGroup.rotation.set(0, 0, 0);
    } else {
      const targetRot = (typeof THREE !== 'undefined' && THREE.MathUtils) ? THREE.MathUtils.degToRad(-30) : -0.5235987755982988;
      galleryGroup.rotation.set(targetRot, targetRot, 0);
      if (window.innerWidth < 768) {
        galleryGroup.position.set(0, -0.24, 0);
        galleryGroup.scale.setScalar(0.68);
      } else if (window.innerWidth < 1024) {
        galleryGroup.position.set(0, 0.06, 0);
        galleryGroup.scale.setScalar(0.96);
      } else {
        galleryGroup.position.set(0, 0.04, 0);
        galleryGroup.scale.setScalar(1.08);
      }
    }
  }
}

window.addEventListener('resize', handleResize);
handleResize();

let lastRaycastX = -9999;
let lastRaycastY = -9999;

// Main Animation Render Loop
function animate() {
  requestAnimationFrame(animate);

  // Only raycast in Carousel Mode when pointer moved or carousel is actively tweening
  if (!window.isLyricsMode && typeof isPointerOverCanvas !== 'undefined' && isPointerOverCanvas && !isDragging) {
    const isTweening = (typeof carouselTween !== 'undefined' && carouselTween && carouselTween.isActive());
    if (isTweening || lastPointerX !== lastRaycastX || lastPointerY !== lastRaycastY) {
      lastRaycastX = lastPointerX;
      lastRaycastY = lastPointerY;
      if (typeof updateHoverAndRaycast === 'function') {
        updateHoverAndRaycast(lastPointerX, lastPointerY);
      }
    }
  }

  // Smooth spring interpolation for subtle 3D hover tilt across discs
  discMeshes.forEach((mesh) => {
    const ud = mesh.userData;
    ud.hover += (ud.targetHover - ud.hover) * 0.12;
    ud.tiltX += (ud.targetTiltX - ud.tiltX) * 0.12;
    ud.tiltY += (ud.targetTiltY - ud.tiltY) * 0.12;

    if (typeof gsap === 'undefined' || !gsap.isTweening(mesh.rotation)) {
      mesh.rotation.x = (ud.baseRotX || 0) + ud.tiltX;
      mesh.rotation.y = (ud.baseRotY || 0) + ud.tiltY;
    }
  });

  // Animate authentic A24 hover scribble
  if (typeof updateScribbleAnimation === 'function') {
    updateScribbleAnimation(performance.now());
  }

  // Turntable motor spin physics in Lyrics Mode; restore crisp 0° alignment in Carousel Mode
  if (window.isLyricsMode) {
    const audioEl = document.getElementById('real-audio-player');
    const rate = (audioEl && audioEl.playbackRate) ? audioEl.playbackRate : 1;
    const isSpinning = Boolean(typeof isAudioPlaying !== 'undefined' && isAudioPlaying && !window.isTurntableArmLifted);
    const targetSpeed = isSpinning ? (window.turntableBaseRPM || 0.018) * rate : 0;
    window.turntableSpinSpeed = (window.turntableSpinSpeed || 0) + (targetSpeed - (window.turntableSpinSpeed || 0)) * 0.06;

    const curIdx = (typeof activeIndex !== 'undefined') ? activeIndex : 0;
    const activeMesh = discMeshes[curIdx];
    if (activeMesh && activeMesh.userData?.spinGroup && Math.abs(window.turntableSpinSpeed) > 0.0001) {
      activeMesh.userData.spinGroup.rotation.z -= window.turntableSpinSpeed;
    }

    const platterRing = document.getElementById('turntable-platter-ring');
    if (platterRing && Math.abs(window.turntableSpinSpeed) > 0.0001) {
      window.turntablePlatterAngle = ((window.turntablePlatterAngle || 0) + (window.turntableSpinSpeed * (180 / Math.PI))) % 360;
      platterRing.style.transform = `rotate(${window.turntablePlatterAngle.toFixed(2)}deg)`;
    }
  } else {
    window.turntableSpinSpeed = 0;
    discMeshes.forEach(mesh => {
      if (mesh.userData?.spinGroup && Math.abs(mesh.userData.spinGroup.rotation.z) > 0.0005) {
        // Normalize angle to [-PI, PI] and smoothly ease back to 0°
        let rot = mesh.userData.spinGroup.rotation.z % (Math.PI * 2);
        if (rot > Math.PI) rot -= Math.PI * 2;
        if (rot < -Math.PI) rot += Math.PI * 2;
        mesh.userData.spinGroup.rotation.z = rot * 0.85;
      } else if (mesh.userData?.spinGroup && mesh.userData.spinGroup.rotation.z !== 0) {
        mesh.userData.spinGroup.rotation.z = 0;
      }
    });
  }

  if (renderer && scene && camera) {
    renderer.render(scene, camera);
  }
}

// Initialize Application
if (typeof initCDs === 'function') {
  initCDs();
}
if (typeof fetchReviewsForSong === 'function' && typeof SONGS !== 'undefined' && SONGS[0]) {
  fetchReviewsForSong(SONGS[0]);
}
animate();
