// Content script to read page content
console.log('Overlay Brain content script loaded');

// Listen for messages from side panel
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getPageData' || request.action === 'READ_PAGE') {
    try {
      const pageData = {
        title: document.title,
        url: window.location.href,
        text: document.body.innerText || document.body.textContent || '',
      };
      sendResponse({ success: true, data: pageData });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
    return true; // Keep the message channel open for async response
  }
});

