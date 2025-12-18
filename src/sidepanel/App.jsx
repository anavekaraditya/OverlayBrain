import { useState, useEffect, useCallback } from 'react';
import { queryMemories, addToMemory } from '../utils/api.js';

function App() {
  const [pageData, setPageData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isActive, setIsActive] = useState(true);
  const [memories, setMemories] = useState([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const readPage = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsActive(true);

    try {
      // Get the current active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (!tab) {
        throw new Error('No active tab found');
      }

      // Check if we can access the tab (some pages like chrome:// are restricted)
      if (tab.url?.startsWith('chrome://') || tab.url?.startsWith('chrome-extension://') || tab.url?.startsWith('about:')) {
        throw new Error('Cannot scan Chrome internal pages. Please navigate to a regular website.');
      }

      // First, try to send message to existing content script
      let response;
      try {
        response = await chrome.tabs.sendMessage(tab.id, { action: 'READ_PAGE' });
      } catch (messageError) {
        // If message fails, content script might not be loaded yet
        // Try to inject it programmatically
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              // Only set up listener if not already set up
              if (!window.__overlayBrainListenerSetup) {
                window.__overlayBrainListenerSetup = true;
                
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
              }
            }
          });
          
          // Wait a moment for script to initialize
          await new Promise(resolve => setTimeout(resolve, 200));
          
          // Try sending message again after injection
          response = await chrome.tabs.sendMessage(tab.id, { action: 'READ_PAGE' });
        } catch (injectError) {
          // If injection fails, provide a helpful error message
          const errorMsg = injectError.message || 'Unknown error';
          if (errorMsg.includes('Cannot access contents')) {
            throw new Error('Cannot access this page. Please ensure the extension has permission to access this website.');
          } else if (errorMsg.includes('host')) {
            throw new Error('Permission denied. Please reload the extension and grant permissions when prompted.');
          } else {
            throw new Error(`Failed to access page: ${errorMsg}`);
          }
        }
      }
      
      if (response && response.success) {
        setPageData(response.data);
        setIsActive(true);
        // Auto-query memories using page title
        if (response.data.title) {
          queryRelatedMemories(response.data.title);
        }
      } else {
        throw new Error(response?.error || 'Failed to get page data');
      }
    } catch (err) {
      setError(err.message);
      setIsActive(false);
      console.error('Error reading page:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Query related memories from Supermemory
  const queryRelatedMemories = useCallback(async (queryText) => {
    if (!queryText) return;
    
    setMemoriesLoading(true);
    setApiError(null);
    setMemories([]);

    try {
      const result = await queryMemories(queryText);
      // Handle different possible response structures
      if (result.memories) {
        setMemories(result.memories);
      } else if (Array.isArray(result)) {
        setMemories(result);
      } else if (result.data) {
        setMemories(Array.isArray(result.data) ? result.data : [result.data]);
      } else {
        setMemories([]);
      }
    } catch (err) {
      setApiError(err.message);
      console.error('Error querying memories:', err);
    } finally {
      setMemoriesLoading(false);
    }
  }, []);

  // Save current page to memory
  const handleSaveToBrain = useCallback(async () => {
    if (!pageData) return;

    setSaving(true);
    setApiError(null);
    setSaveSuccess(false);

    try {
      await addToMemory(pageData.text, pageData.url, pageData.title);
      setSaveSuccess(true);
      // Refresh memories after saving
      if (pageData.title) {
        await queryRelatedMemories(pageData.title);
      }
      // Clear success message after 3 seconds
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setApiError(err.message);
      console.error('Error saving to memory:', err);
    } finally {
      setSaving(false);
    }
  }, [pageData, queryRelatedMemories]);

  // Auto-trigger on mount and listen for tab/navigation changes
  useEffect(() => {
    // Initial load
    readPage();

    // Track current tab ID to avoid duplicate reloads
    let currentTabId = null;

    // Handle tab activation (user switches tabs)
    const handleTabActivated = async (activeInfo) => {
      try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        // Only reload if it's a different tab and not a restricted page
        if (tab.id !== currentTabId && 
            !tab.url?.startsWith('chrome://') && 
            !tab.url?.startsWith('chrome-extension://') && 
            !tab.url?.startsWith('about:')) {
          currentTabId = tab.id;
          readPage();
        }
      } catch (err) {
        console.error('Error handling tab activation:', err);
      }
    };

    // Handle tab updates (page navigation)
    const handleTabUpdated = async (tabId, changeInfo, tab) => {
      // Only reload when page finishes loading and it's the active tab
      if (changeInfo.status === 'complete' && tab.active) {
        // Avoid reloading for restricted pages
        if (!tab.url?.startsWith('chrome://') && 
            !tab.url?.startsWith('chrome-extension://') && 
            !tab.url?.startsWith('about:')) {
          currentTabId = tabId;
          readPage();
        }
      }
    };

    // Set up listeners
    chrome.tabs.onActivated.addListener(handleTabActivated);
    chrome.tabs.onUpdated.addListener(handleTabUpdated);

    // Get initial tab ID
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab) {
        currentTabId = tab.id;
      }
    });

    // Cleanup listeners on unmount
    return () => {
      chrome.tabs.onActivated.removeListener(handleTabActivated);
      chrome.tabs.onUpdated.removeListener(handleTabUpdated);
    };
  }, [readPage]);

  // Skeleton loader component
  const SkeletonLoader = () => (
    <div className="space-y-4 animate-pulse">
      <div className="h-6 bg-slate-700 rounded w-3/4"></div>
      <div className="h-4 bg-slate-700 rounded"></div>
      <div className="h-4 bg-slate-700 rounded w-5/6"></div>
      <div className="h-4 bg-slate-700 rounded w-4/6"></div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans">
      <div className="p-6 space-y-6">
        {/* Header with Status Indicator */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Overlay Brain</h1>
            <div className="relative">
              <div 
                className={`w-3 h-3 rounded-full ${
                  isActive ? 'bg-green-500' : 'bg-red-500'
                } ${isActive ? 'animate-pulse' : ''}`}
              ></div>
              {isActive && (
                <div className="absolute inset-0 w-3 h-3 rounded-full bg-green-500 animate-ping opacity-75"></div>
              )}
            </div>
          </div>
          <span className="text-xs text-slate-400 font-mono">v1.0.0</span>
        </div>

        {/* Memory Stream Section */}
        <div className="bg-slate-800 rounded-lg border border-slate-700 shadow-lg p-6">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-4 bg-cyan-400 rounded-full"></div>
            <h2 className="text-sm font-semibold text-cyan-400 uppercase tracking-wider">Memory Stream</h2>
          </div>

          {loading && !pageData && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-slate-400 text-sm mb-4">
                <div className="w-2 h-2 bg-cyan-400 rounded-full animate-pulse"></div>
                <span>Scanning context...</span>
              </div>
              <SkeletonLoader />
            </div>
          )}

          {error && (
            <div className="bg-red-900/30 border border-red-700/50 text-red-300 px-4 py-3 rounded-lg">
              <p className="font-semibold text-sm mb-1">Connection Error</p>
              <p className="text-xs text-red-400">{error}</p>
            </div>
          )}

          {pageData && !loading && (
            <div className="space-y-4">
              {/* Page Title Header */}
              <div>
                <h3 className="text-xl font-bold text-slate-100 mb-2 leading-tight">
                  {pageData.title || 'Untitled Page'}
                </h3>
                <p className="text-xs text-slate-400 font-mono truncate">
                  {pageData.url}
                </p>
              </div>

              {/* Context Card */}
              <div className="bg-slate-900/50 rounded-lg border border-slate-700/50 p-4 shadow-inner">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-3 bg-emerald-400 rounded-full"></div>
                  <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Context</span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed line-clamp-6">
                  {pageData.text ? (
                    <>
                      {pageData.text.substring(0, 300)}
                      {pageData.text.length > 300 && (
                        <span className="text-slate-500">...</span>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-500 italic">No text content available</span>
                  )}
                </p>
                {pageData.text && pageData.text.length > 300 && (
                  <p className="text-xs text-slate-500 mt-2">
                    {pageData.text.length.toLocaleString()} characters total
                  </p>
                )}
              </div>

              {/* API Error Display */}
              {apiError && (
                <div className="bg-yellow-900/30 border border-yellow-700/50 text-yellow-300 px-4 py-3 rounded-lg">
                  <p className="font-semibold text-sm mb-1">API Error</p>
                  <p className="text-xs text-yellow-400">{apiError}</p>
                </div>
              )}

              {/* Related Memories Section */}
              {(memoriesLoading || memories.length > 0) && (
                <div className="mt-4">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-1 h-3 bg-purple-400 rounded-full"></div>
                    <span className="text-xs font-semibold text-purple-400 uppercase tracking-wider">
                      Related Memories
                    </span>
                    {memoriesLoading && (
                      <div className="w-3 h-3 border-2 border-purple-400 border-t-transparent rounded-full animate-spin ml-2"></div>
                    )}
                  </div>
                  
                  {memoriesLoading ? (
                    <div className="space-y-2">
                      <div className="h-16 bg-slate-700/50 rounded animate-pulse"></div>
                      <div className="h-16 bg-slate-700/50 rounded animate-pulse"></div>
                    </div>
                  ) : memories.length > 0 ? (
                    <div className="space-y-3">
                      {memories.map((memory, index) => (
                        <div
                          key={index}
                          className="bg-slate-900/70 rounded-lg border border-slate-700/70 p-3 shadow-sm hover:border-purple-500/50 transition-colors"
                        >
                          {memory.title && (
                            <h4 className="text-sm font-semibold text-purple-300 mb-1">
                              {memory.title}
                            </h4>
                          )}
                          {memory.content && (
                            <p className="text-xs text-slate-300 line-clamp-2">
                              {memory.content}
                            </p>
                          )}
                          {memory.url && (
                            <p className="text-xs text-slate-500 mt-1 truncate">
                              {memory.url}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic">No related memories found</p>
                  )}
                </div>
              )}

              {/* Save to Brain Button */}
              <button
                onClick={handleSaveToBrain}
                disabled={saving || !pageData}
                className="w-full mt-4 bg-purple-600 hover:bg-purple-700 disabled:bg-purple-800 disabled:cursor-not-allowed text-white font-semibold py-2.5 px-4 rounded-lg border border-purple-500/50 shadow-md transition-all duration-200 flex items-center justify-center gap-2"
              >
                {saving ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Saving...</span>
                  </>
                ) : saveSuccess ? (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Saved to Brain!</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Save to Brain</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Action Button */}
        <button
          onClick={readPage}
          disabled={loading}
          className="w-full bg-cyan-600 hover:bg-cyan-700 disabled:bg-cyan-800 disabled:cursor-not-allowed text-white font-semibold py-3 px-6 rounded-lg border border-cyan-500/50 shadow-lg transition-all duration-200 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              <span>Scanning...</span>
            </>
          ) : (
            <span>Refresh Context</span>
          )}
        </button>
      </div>
    </div>
  );
}

export default App;

