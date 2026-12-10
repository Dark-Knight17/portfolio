(function initPortfolioInteractions() {
  'use strict';

  function initTypewriterHeading() {
    const heading = document.getElementById('typed-heading');
    const text = 'I build things,\nthen I ship them.';
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!heading || prefersReducedMotion) return;

    let i = 0;
    heading.innerHTML = '<span class="type-caret">&nbsp;</span>';

    function type() {
      if (i <= text.length) {
        heading.innerHTML =
          text.slice(0, i).replace(/\n/g, '<br>') + '<span class="type-caret">&nbsp;</span>';
        i += 1;
        setTimeout(type, 38);
      } else {
        heading.innerHTML =
          text.replace(/\n/g, '<br>') + '<span class="type-caret">&nbsp;</span>';
      }
    }

    type();
  }

  function initVideoSpeedControls() {
    document.querySelectorAll('.project-media').forEach((media) => {
      const video = media.querySelector('video');
      const buttons = media.querySelectorAll('.speed-btn');
      if (!video || !buttons.length) return;

      buttons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const speed = parseFloat(btn.dataset.speed);
          if (speed) {
            video.playbackRate = speed;
            buttons.forEach((b) => b.classList.toggle('active', b === btn));
          }
        });
      });
    });
  }

  initTypewriterHeading();
  initVideoSpeedControls();
})();
