// Supermemory.ai API Integration
const API_KEY = 'sm_ukaMhtiwar7VXcdFyGgD5k_JKhLIdVttIBOYigOAucUjSEgmkqxeTxYizhKQRjXOwObGddoGEGKJzYfNFnQvvpg';
const BASE_URL = 'https://api.supermemory.ai/v3';

/**
 * Query memories from Supermemory.ai
 * @param {string} queryText - The search query
 * @returns {Promise<Object>} Response from the API
 */
export async function queryMemories(queryText) {
  try {
    // Try /search endpoint first, fallback to /query
    let response = await fetch(`${BASE_URL}/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        q: queryText, // Try 'q' parameter (common for search APIs)
      }),
    });

    // If /search fails with 404, try /query endpoint
    if (response.status === 404) {
      response = await fetch(`${BASE_URL}/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({
          query: queryText,
        }),
      });
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.message || 
        `API request failed: ${response.status} ${response.statusText}. Tried endpoints: ${BASE_URL}/search and ${BASE_URL}/query`
      );
    }

    return await response.json();
  } catch (error) {
    // Re-throw with more context
    if (error.message.includes('401')) {
      throw new Error('Unauthorized: Please check your API_KEY in src/utils/api.js');
    } else if (error.message.includes('403')) {
      throw new Error('Forbidden: Please check your API_KEY permissions in src/utils/api.js');
    } else if (error.message.includes('Failed to fetch')) {
      throw new Error('Network error: Could not connect to Supermemory.ai API');
    }
    throw error;
  }
}

/**
 * Add content to Supermemory.ai memory
 * @param {string} content - The page content/text
 * @param {string} url - The page URL
 * @param {string} title - The page title
 * @returns {Promise<Object>} Response from the API
 */
export async function addToMemory(content, url, title) {
  try {
    // Try /memories endpoint first (plural), fallback to /memory
    let response = await fetch(`${BASE_URL}/memories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        content: content,
        url: url,
        title: title,
      }),
    });

    // If /memories fails with 404, try /memory endpoint (singular)
    if (response.status === 404) {
      response = await fetch(`${BASE_URL}/memory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({
          content: content,
          url: url,
          title: title,
        }),
      });
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.message || 
        `API request failed: ${response.status} ${response.statusText}. Tried endpoints: ${BASE_URL}/memories and ${BASE_URL}/memory`
      );
    }

    return await response.json();
  } catch (error) {
    // Re-throw with more context
    if (error.message.includes('401')) {
      throw new Error('Unauthorized: Please check your API_KEY in src/utils/api.js');
    } else if (error.message.includes('403')) {
      throw new Error('Forbidden: Please check your API_KEY permissions in src/utils/api.js');
    } else if (error.message.includes('Failed to fetch')) {
      throw new Error('Network error: Could not connect to Supermemory.ai API');
    }
    throw error;
  }
}
