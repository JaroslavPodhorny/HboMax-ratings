const CACHE_PREFIX = 'imdb_rating_';
const SEARCH_URL = 'https://v3.sg.media-imdb.com/suggestion/x/';

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.clear();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getRating') {
    handleRatingRequest(request.title, request.year, request.season, request.episode, request.isEpisode)
      .then(data => sendResponse({ success: true, data }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    
    return true; 
  }
});

async function fetchImdbRatingDirectly(imdbId) {
  try {
    const url = `https://p.media-imdb.com/static-content/documents/v1/title/${imdbId}/ratings%3Fjsonp=imdb.rating.run:imdb.api.title.ratings/data.json`;
    const response = await fetch(url);
    if (!response.ok) return null;
    
    const text = await response.text();
    const jsonString = text.replace(/^imdb\.rating\.run\(/, '').replace(/\)$/, '');
    const data = JSON.parse(jsonString);
    
    if (data && data.resource && data.resource.rating) {
      return {
        score: data.resource.rating.toString(),
        count: data.resource.ratingCount || 0
      };
    }
  } catch (e) {
    console.warn("Direct IMDb fetch failed", e);
  }
  return null;
}

async function findImdbTitleId(title) {
  const cleanQuery = title.toLowerCase().trim();
  const initialLetter = cleanQuery.match(/[a-z0-9]/)?.[0] || 'a';
  const response = await fetch(`${SEARCH_URL}${initialLetter}/${encodeURIComponent(cleanQuery)}.json`);
  if (!response.ok) return null;
  const data = await response.json();
  return (data.d || []).find(item => item.id?.startsWith('tt'))?.id || null;
}

async function handleRatingRequest(title, year, season, episode, isEpisode) {
  const normalizedIsEpisode = !!isEpisode;
  const cacheKey = `${CACHE_PREFIX}${title}_${season || ''}_${episode || ''}_${normalizedIsEpisode}`.toLowerCase().replace(/\s+/g, '_');
  const cached = await chrome.storage.local.get(cacheKey);
  
  if (cached[cacheKey]) {
    const age = Date.now() - cached[cacheKey].timestamp;
    if (age < 7 * 24 * 60 * 60 * 1000) {
      return cached[cacheKey].data;
    }
  }

  let imdbId = null;
  let ratingData = null;
  let pageUrl = null;
  let isApiSuccess = false;

  if (normalizedIsEpisode && season && episode) {
    const query = encodeURIComponent(title.toLowerCase());
    let omdbRes = await fetch(`https://www.omdbapi.com/?t=${query}&Season=${season}&Episode=${episode}&apikey=thewdb`);
    let omdbData = omdbRes.ok ? await omdbRes.json() : null;

    // Max localizes series names (for example, "Rodina Sopranů"), while OMDb
    // accepts the original title. IMDb's suggestion endpoint understands those
    // localized aliases; resolve the series id and retry OMDb by id.
    if (!omdbData || omdbData.Response !== 'True') {
      const seriesId = await findImdbTitleId(title);
      if (seriesId) {
        omdbRes = await fetch(`https://www.omdbapi.com/?i=${seriesId}&Season=${season}&Episode=${episode}&apikey=thewdb`);
        omdbData = omdbRes.ok ? await omdbRes.json() : null;
      }
    }

    if (!omdbData || omdbData.Response !== 'True') {
      throw new Error('Episode not found on OMDb');
    }

    isApiSuccess = true;
    imdbId = omdbData.imdbID;
    pageUrl = `https://www.imdb.com/title/${imdbId}/`;
    if (omdbData.imdbRating && omdbData.imdbRating !== 'N/A') {
      ratingData = {
        score: omdbData.imdbRating,
        count: omdbData.imdbVotes ? omdbData.imdbVotes.replace(/,/g, '') : 0
      };
    }
  } else {
    // Determine the proper initial letter for the IMDb API folder
    const cleanQuery = title.toLowerCase().trim();
    let initialLetter = cleanQuery.charAt(0);
    const alphaNumMatch = cleanQuery.match(/[a-z0-9]/);
    if (alphaNumMatch) {
      initialLetter = alphaNumMatch[0];
    } else {
      initialLetter = 'a';
    }

    const query = encodeURIComponent(cleanQuery);
    const suggestionUrl = `${SEARCH_URL}${initialLetter}/${query}.json`;
    
    const searchRes = await fetch(suggestionUrl);
    if (!searchRes.ok) throw new Error('Failed to search IMDb Suggestion API');
    
    const searchData = await searchRes.json();
    const validMatches = (searchData.d || []).filter(item => item.id && item.id.startsWith('tt'));
    if (validMatches.length === 0) {
      throw new Error('Title not found on IMDb');
    }

    let bestMatch = validMatches[0];
    if (year) {
      const yearMatch = validMatches.find(item => item.y && Math.abs(item.y - year) <= 1);
      if (yearMatch) bestMatch = yearMatch;
    }

    imdbId = bestMatch.id;
    pageUrl = `https://www.imdb.com/title/${imdbId}/`;

    // 1. Primary Reliable Fetch: IMDb CDN Static File (No rate limits!)
    ratingData = await fetchImdbRatingDirectly(imdbId);
    
    if (ratingData) {
      isApiSuccess = true;
    } else {
      // 2. Fallback: OMDB API
      try {
        const omdbRes = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=thewdb`);
        if (omdbRes.ok) {
          const omdbData = await omdbRes.json();
          if (omdbData.Response === 'True') {
            isApiSuccess = true;
            if (omdbData.imdbRating && omdbData.imdbRating !== 'N/A') {
              ratingData = {
                score: omdbData.imdbRating,
                count: omdbData.imdbVotes ? omdbData.imdbVotes.replace(/,/g, '') : 0
              };
            }
          }
        }
      } catch (e) {
        console.warn("OMDB API fallback failed", e);
      }
    }
  }

  if (!ratingData) {
    if (imdbId) {
      ratingData = { score: 'TBD', count: 0 };
    } else {
      throw new Error('No rating available for this title');
    }
  }
  
  const result = {
    score: ratingData.score,
    count: ratingData.count,
    url: pageUrl,
    id: imdbId
  };
  
  // Only cache if the API successfully responded.
  if (isApiSuccess || ratingData.score !== 'TBD') {
    await chrome.storage.local.set({
      [cacheKey]: {
        data: result,
        timestamp: Date.now()
      }
    });
  }
  
  return result;
}
