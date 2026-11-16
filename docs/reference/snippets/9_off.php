// JS to trigger the "read more" for Amelia
document.addEventListener('click', function (e) {
  const trigger = e.target.closest('#book-event-trigger, .book-event-trigger');
  if (!trigger) return;

  const observer = new MutationObserver(function () {
    const container = document.querySelector('#amelia-container');
    if (!container) return;

    const btn = container.querySelector('.am-ec__actions-btn button');
    if (btn) {
      btn.click();
      observer.disconnect(); // stop once clicked
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
});