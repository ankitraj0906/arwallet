// ArbPay Auto Buyer v1.3
// Fix 1: If "bought by someone else" toast appears → reset to WATCHING and keep trying
// Fix 2: Better payment button detection

let isActive = false;
let targetAmount = null;
let preferredPayment = 'phonepe';
let observer = null;
let checkInterval = null;
let clickCount = 0;
let state = 'WATCHING'; // WATCHING | BOUGHT | DONE
let lastClickTime = 0;

// Load settings
chrome.storage.local.get(['isActive', 'targetAmount', 'preferredPayment', 'clickCount'], (data) => {
  isActive = data.isActive || false;
  targetAmount = data.targetAmount || null;
  preferredPayment = data.preferredPayment || 'phonepe';
  clickCount = data.clickCount || 0;
  if (isActive) startWatching();
  updateBadge();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'UPDATE_SETTINGS') {
    isActive = msg.isActive;
    targetAmount = msg.targetAmount;
    preferredPayment = msg.preferredPayment || 'phonepe';
    clickCount = 0;
    state = 'WATCHING';
    lastClickTime = 0;
    chrome.storage.local.set({ clickCount: 0 });
    isActive ? startWatching() : stopWatching();
  }
});

function startWatching() {
  stopWatching();
  state = 'WATCHING';

  observer = new MutationObserver(() => handleCurrentState());
  observer.observe(document.body, { childList: true, subtree: true });
  checkInterval = setInterval(handleCurrentState, 200);

  handleCurrentState();
  updateBadge();
}

function stopWatching() {
  if (observer) { observer.disconnect(); observer = null; }
  if (checkInterval) { clearInterval(checkInterval); checkInterval = null; }
}

function handleCurrentState() {
  if (!isActive || state === 'DONE') return;
  if (!window.location.hash.includes('/buy/')) return;

  // ── CHECK: "bought by someone else" toast → go back to WATCHING ──
  const bodyText = document.body.innerText || '';
  if (
    bodyText.includes('bought by someone else') ||
    bodyText.includes('was bought by') ||
    bodyText.includes('Order was bought') ||
    bodyText.includes('order was bought')
  ) {
    if (state === 'BOUGHT') {
      state = 'WATCHING';
      updateBadge('⚠️ Snatched! Retrying…');
      // Wait a moment for the toast to clear, then re-watch
      setTimeout(() => {
        if (isActive && state === 'WATCHING') updateBadge();
      }, 1500);
    }
    return; // Don't do anything else while toast is showing
  }

  if (state === 'WATCHING') {
    tryClickBuy();
  } else if (state === 'BOUGHT') {
    tryClickPayment();
  }
}

// ─── STEP 1: Find and click Buy button ───────────────────────────────────────
function tryClickBuy() {
  // Debounce: don't click more than once per 500ms
  const now = Date.now();
  if (now - lastClickTime < 500) return;

  const buyBtns = Array.from(document.querySelectorAll('button'))
    .filter(btn => btn.textContent.trim() === 'Buy' && isClickable(btn));

  for (const btn of buyBtns) {
    const card = btn.closest('li') ||
                 btn.closest('[class*="item"]') ||
                 btn.closest('[class*="card"]') ||
                 btn.parentElement?.parentElement?.parentElement ||
                 btn.parentElement?.parentElement;

    let cardAmount = null;
    if (card) {
      const match = card.textContent.match(/₹\s*([\d,]+)/);
      if (match) cardAmount = parseInt(match[1].replace(/,/g, ''), 10);
    }

    const shouldClick = !targetAmount || (cardAmount === parseInt(targetAmount, 10));

    if (shouldClick) {
      lastClickTime = now;
      btn.click();
      clickCount++;
      state = 'BOUGHT';
      chrome.storage.local.set({ clickCount });
      chrome.runtime.sendMessage({ type: 'CLICKED', count: clickCount, amount: cardAmount });
      updateBadge(`⚡ Clicked ₹${cardAmount}! Waiting for payment screen…`);
      return;
    }
  }
}

// ─── STEP 2: Click payment method ────────────────────────────────────────────
function tryClickPayment() {
  const bodyText = document.body.innerText || '';

  // Confirm we're on payment screen
  const onPaymentScreen =
    bodyText.includes('Select Method Payment') ||
    bodyText.includes('select payment account') ||
    bodyText.includes('Use another account') ||
    bodyText.includes('PhonePe') ||
    bodyText.includes('Phonepe');

  if (!onPaymentScreen) return;

  // Map payment choice to keywords to search for
  const paymentKeywords = {
    phonepe:    ['@ybl', 'phonepe', 'PhonePe', 'Phonepe', 'PHONEPE'],
    freecharge: ['freecharge', 'FreeCharge', 'FREECHARGE'],
    supermoney: ['supermoney', 'Supermoney', 'SuperMoney', 'super.money'],
    navi:       ['navi', 'Navi', 'NAVI'],
    moneyview:  ['moneyview', 'MoneyView', 'MONEYVIEW'],
  };

  const keywords = paymentKeywords[preferredPayment] || paymentKeywords['phonepe'];

  // Walk all elements, find the one that best matches
  const allEls = Array.from(document.querySelectorAll('div, button, li, span, a, p'));

  for (const keyword of keywords) {
    for (const el of allEls) {
      // Must contain keyword, be visible, not be a huge wrapper
      if (
        el.textContent.includes(keyword) &&
        isClickable(el) &&
        el.offsetWidth > 0 &&
        el.offsetHeight > 0 &&
        el.children.length <= 6
      ) {
        // Prefer smaller/leaf-like elements (actual buttons, not wrappers)
        el.click();
        state = 'DONE';
        isActive = false;
        chrome.storage.local.set({ isActive: false });
        stopWatching();
        chrome.runtime.sendMessage({ type: 'PAYMENT_DONE' });
        updateBadge('✅ Done! Payment selected. Stopped.');
        return;
      }
    }
  }
}

function isClickable(el) {
  if (!el || el.disabled) return false;
  const s = window.getComputedStyle(el);
  return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0;
}

function updateBadge(customText) {
  let badge = document.getElementById('arbpay-badge');
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'arbpay-badge';
    badge.style.cssText = `
      position: fixed; bottom: 16px; right: 16px; z-index: 2147483647;
      background: #1a1a2e; color: #fff; padding: 9px 16px;
      border-radius: 20px; font-size: 12px; font-family: sans-serif;
      font-weight: 700; box-shadow: 0 4px 16px rgba(0,0,0,0.5);
      border: 2px solid #f5c518; pointer-events: none;
      max-width: 300px; line-height: 1.5; text-align: center;
    `;
    document.body.appendChild(badge);
  }

  if (customText) {
    badge.textContent = customText;
    return;
  }

  if (!isActive && state === 'DONE') {
    badge.textContent = '✅ Done! Auto Buyer stopped.';
    badge.style.borderColor = '#4caf50';
  } else if (!isActive) {
    badge.textContent = '🔴 Auto Buyer: OFF';
    badge.style.borderColor = '#666';
  } else {
    const amtStr = targetAmount ? `₹${targetAmount}` : 'ANY';
    badge.textContent = `🟢 Watching for ${amtStr} trades… (${clickCount} bought)`;
    badge.style.borderColor = '#f5c518';
  }
}
