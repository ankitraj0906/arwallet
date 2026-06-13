const toggleSwitch = document.getElementById('toggleSwitch');
const targetAmountInput = document.getElementById('targetAmount');
const saveBtn = document.getElementById('saveBtn');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const statusBox = document.getElementById('statusBox');
const clickCountEl = document.getElementById('clickCount');
const toggleSub = document.getElementById('toggleSub');

let selectedPayment = 'phonepe';

// Payment option selector
document.querySelectorAll('.pay-opt').forEach(opt => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('.pay-opt').forEach(o => o.classList.remove('selected'));
    opt.classList.add('selected');
    selectedPayment = opt.dataset.val;
    document.getElementById('step3pay').textContent = opt.textContent.trim();
  });
});

// Load saved settings
chrome.storage.local.get(['isActive', 'targetAmount', 'preferredPayment', 'clickCount'], (data) => {
  if (data.targetAmount) {
    targetAmountInput.value = data.targetAmount;
    document.getElementById('step1amt').textContent = data.targetAmount;
  }
  if (data.preferredPayment) {
    selectedPayment = data.preferredPayment;
    document.querySelectorAll('.pay-opt').forEach(o => {
      o.classList.toggle('selected', o.dataset.val === selectedPayment);
    });
    const selectedEl = document.querySelector(`.pay-opt[data-val="${selectedPayment}"]`);
    if (selectedEl) document.getElementById('step3pay').textContent = selectedEl.textContent.trim();
  }
  toggleSwitch.checked = !!data.isActive;
  setActiveUI(!!data.isActive);
  clickCountEl.textContent = data.clickCount || 0;
});

// Listen for updates from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'CLICKED') {
    clickCountEl.textContent = msg.count;
    statusText.textContent = `⚡ Bought ₹${msg.amount}! Selecting payment…`;
    setStepActive(3);
  }
  if (msg.type === 'PAYMENT_DONE') {
    statusText.textContent = '✅ Done! Payment selected.';
    statusDot.className = 'status-dot off';
    statusBox.className = 'status-box done';
    toggleSwitch.checked = false;
    toggleSub.textContent = 'Completed — re-enable to run again';
    setStepActive(4);
  }
});

// Poll storage for sync
setInterval(() => {
  chrome.storage.local.get(['clickCount'], (data) => {
    if (data.clickCount !== undefined) clickCountEl.textContent = data.clickCount;
  });
}, 1000);

toggleSwitch.addEventListener('change', () => setActiveUI(toggleSwitch.checked));

targetAmountInput.addEventListener('input', () => {
  document.getElementById('step1amt').textContent = targetAmountInput.value || '?';
});

saveBtn.addEventListener('click', () => {
  const isActive = toggleSwitch.checked;
  const targetAmount = targetAmountInput.value.trim() || null;

  chrome.storage.local.set({ isActive, targetAmount, preferredPayment: selectedPayment, clickCount: 0 });
  clickCountEl.textContent = 0;

  const payload = { type: 'UPDATE_SETTINGS', isActive, targetAmount, preferredPayment: selectedPayment };

  // Send to arbpay.me tabs
  chrome.tabs.query({ url: 'https://arbpay.me/*' }, (tabs) => {
    if (tabs.length > 0) {
      tabs.forEach(tab => chrome.tabs.sendMessage(tab.id, payload).catch(() => {}));
    } else {
      // Inject into active tab
      chrome.tabs.query({ active: true, currentWindow: true }, (activeTabs) => {
        if (activeTabs[0]) {
          chrome.scripting.executeScript({
            target: { tabId: activeTabs[0].id },
            files: ['content.js']
          }).then(() => {
            setTimeout(() => chrome.tabs.sendMessage(activeTabs[0].id, payload).catch(() => {}), 300);
          }).catch(() => {});
        }
      });
    }
  });

  saveBtn.textContent = '✅ Applied!';
  setTimeout(() => saveBtn.textContent = '⚡ Save & Apply', 1500);
  setActiveUI(isActive);
  if (isActive) setStepActive(1);
});

function setActiveUI(active) {
  if (active) {
    statusDot.className = 'status-dot on';
    statusText.textContent = 'Watching for trades…';
    statusBox.className = 'status-box active';
    toggleSub.textContent = 'Currently enabled';
    setStepActive(1);
  } else {
    statusDot.className = 'status-dot off';
    statusText.textContent = 'Waiting to activate…';
    statusBox.className = 'status-box inactive';
    toggleSub.textContent = 'Currently disabled';
  }
}

function setStepActive(stepNum) {
  for (let i = 1; i <= 4; i++) {
    const el = document.getElementById(`step${i}`);
    if (!el) continue;
    el.className = 'step' + (i < stepNum ? ' done' : i === stepNum ? ' active' : '');
  }
}
