// SVG Star Icon
const STAR_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;

// Cache to prevent duplicate injections
let lastUrl = location.href;

console.log("[IMDb Max Extension] Content script loaded!");

// 1. Observe DOM changes
const observer = new MutationObserver(mutations => {
  requestAnimationFrame(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // Remove any existing pills since we just navigated to a new page
      document.querySelectorAll('.imdb-rating-pill').forEach(el => el.remove());
    }
    
    checkForMainTitle();
    checkForTiles();
  });
});

observer.observe(document.body, { childList: true, subtree: true });

function formatRatingCount(count) {
  if (!count) return '';
  if (count >= 1000000) return (count / 1000000).toFixed(1) + 'M';
  if (count >= 1000) return (count / 1000).toFixed(1) + 'K';
  return count.toString();
}

function getShowTitle() {
  // 1. Prioritize DOM elements since they update instantly during SPA navigation
  // HBO Max usually has a logo image with the title as the alt text in the hero section
  // To handle carousels, we must find the logo that is actually VISIBLE on screen
  
  const allLogos = Array.from(document.querySelectorAll('img[alt][class*="Logo"], img[alt][class*="Title"], [data-testid="hero-title-logo"]'));
  
  // Filter for logos that are currently visible (width > 0 and opacity > 0)
  const visibleLogos = allLogos.filter(l => {
    const rect = l.getBoundingClientRect();
    const style = window.getComputedStyle(l);
    // It must have physical dimensions, and not be hidden via opacity or display:none
    return rect.width > 0 && rect.height > 0 && style.opacity !== '0' && style.display !== 'none' && style.visibility !== 'hidden';
  });
  
  // Try to find a valid title from the visible logos
  for (let logo of visibleLogos) {
    if (logo.alt) {
      const alt = logo.alt.trim();
      // Ignore network branding logos
      if (alt && !['hbo', 'max', 'adult swim', 'dc', 'cartoon network', 'hbo original', 'max original'].includes(alt.toLowerCase())) {
        return alt;
      }
    }
  }
  
  // 2. Try finding an h1 or h2 that looks like a title (also checking visibility)
  const headings = Array.from(document.querySelectorAll('h1'));
  const visibleH1s = headings.filter(h => h.getBoundingClientRect().width > 0);
  if (visibleH1s.length > 0 && visibleH1s[0].innerText) {
    return visibleH1s[0].innerText.trim();
  }
  
  // 2. Fallback to document.title (which might lag behind the SPA navigation)
  let docTitle = document.title || "";
  
  // Strip unicode directional isolates (like U+2068 and U+2069)
  docTitle = docTitle.replace(/[\u2066-\u2069]/g, '');
  
  // Split by common separators used by Max
  docTitle = docTitle.split(/[-•|]/)[0].trim();
  
  // Sometimes it says "Watch Show Name Online"
  if (docTitle.startsWith('Watch ')) {
    docTitle = docTitle.replace(/^Watch\s+/, '').trim();
  }
  if (docTitle.includes('Online')) {
    docTitle = docTitle.split('Online')[0].trim();
  }
  
  // Explicitly ignore "Home" or "HBO Max" as titles to prevent it from fetching Spider-Man No Way Home
  if (docTitle.toLowerCase() === 'home' || docTitle.toLowerCase() === 'hbo max' || docTitle.toLowerCase() === 'max') {
    return "";
  }
  
  return docTitle;
}

// 2. Main Title injection
function checkForMainTitle() {
  const titleText = getShowTitle();
  if (!titleText || titleText === "HBO Max" || titleText === "Max") return;
  
  // Check if we already have a pill for this title anywhere in the document
  const existingPill = document.querySelector('.imdb-rating-pill');
  if (existingPill) {
    if (existingPill.dataset.title === titleText) {
      return; // Pill is already correct
    } else {
      existingPill.remove(); // Stale pill from previous page navigation
    }
  }
   // Place it exclusively in the metadata row (next to year, duration, genre)
  let anchor = null;
  
  const activeSlide = document.querySelector('li[aria-hidden="false"]') || 
                      document.querySelector('div[class*="Active"]') ||
                      document;
                      
  const metadataElements = Array.from(activeSlide.querySelectorAll('div[class*="MetadataRow"], p[class*="MetadataContent"], div[class*="metadata"]')).reverse();
  
  for (let el of metadataElements) {
    const style = window.getComputedStyle(el);
    // We strictly want a row container, not a column wrapper!
    if ((style.display.includes('flex') && style.flexDirection === 'row') || 
        (el.tagName === 'P' && (style.display === 'block' || style.display === 'inline'))) {
      anchor = el;
      break;
    }
  }
  
  if (!anchor) return; // Still searching...
  
  if (anchor.querySelector('.imdb-rating-pill')) return;
  
  console.log(`[IMDb Max Extension] Injecting rating into metadata row for: ${titleText}`);
  injectMainRating(anchor, titleText);
}

async function injectMainRating(container, title) {
  // Minimal inline element for metadata row
  const pill = document.createElement('a');
  pill.className = 'imdb-rating-pill imdb-loading imdb-is-inline';
  pill.href = '#';
  pill.target = '_blank';
  pill.dataset.title = title;
  pill.innerHTML = `${STAR_ICON}<span class="imdb-text">IMDb</span>`;
  container.appendChild(pill);
  
  try {
    const response = await new Promise(resolve => {
      chrome.runtime.sendMessage({ action: 'getRating', title: title }, resolve);
    });
    
    pill.classList.remove('imdb-loading');
    
    if (response && response.success) {
      pill.dataset.url = response.data.url;
      pill.href = response.data.url;
      
      let scoreText = response.data.score;
      let countHtml = scoreText === 'TBD' ? '' : `<span class="rating-count">(${formatRatingCount(response.data.count)})</span>`;
      pill.innerHTML = `${STAR_ICON}<span class="imdb-text">${scoreText} ${countHtml}</span>`;
    } else {
      pill.innerHTML = `${STAR_ICON}<span class="imdb-text" style="color: #ffcccc;">Err</span>`;
      pill.title = response ? response.error : 'Unknown error';
    }
  } catch (error) {
    pill.innerHTML = `${STAR_ICON}<span class="imdb-text" style="color: #ffcccc;">Err</span>`;
    pill.title = error.message;
  }
}
// Max replaces and recycles carousel cards while they are on screen.  Attaching a
// one-time listener to the first version of each card meant later cards never got
// a rating (and recycled episode cards kept the previous episode's dataset). Keep
// the listener on the document and resolve the card's current data at hover time.
const LINK_TILE_SELECTOR = [
  'a[href*="/video/watch/"]', 'a[href*="/show"]', 'a[href*="/movie"]',
  'a[href*="/series"]', 'a[href*="/franchise"]', 'a[href*="/brand"]',
  'a[href*="/collection"]', 'a[href*="/asset"]', 'a[href*="/episode"]',
  '[role="link"][data-testid*="tile"]', '[role="link"][data-testid*="card"]'
].join(', ');

const TILE_SELECTOR = [
  '[role="listitem"]', 'li[data-testid*="tile"]', 'li[data-testid*="card"]',
  '[data-testid$="_tile"]', '[data-testid*="card"]'
].join(', ');

const ratingRequests = new Map();

function checkForTiles() {
  // Deliberately empty: mutation observation still catches SPA navigation for the
  // main metadata pill, while thumbnail ratings are handled by delegation below.
}

function findTile(target) {
  // Prefer Max's clickable tile link. Image containers also contain "tile" in
  // their test id, but have no accessible title and must not win this lookup.
  let tile = target.closest(LINK_TILE_SELECTOR) || target.closest(TILE_SELECTOR);
  // Current Max surfaces occasionally render artwork cards as plain DIV/Picture
  // trees (with no anchor or test id). Fall back to the artwork wrapper, but do
  // not treat site branding as a title card.
  if (!tile) {
    const image = target.closest('img[alt]');
    const alt = image?.alt?.trim().toLowerCase();
    const isBranding = !alt || ['hbo', 'max', 'hbo max', 'hbo max logo'].includes(alt);
    if (!isBranding && !image.closest('header, nav, footer')) tile = image.parentElement;
  }
  if (!tile || tile.closest('.imdb-rating-pill, .imdb-episode-rating')) return null;
  return tile;
}

function getTileContainer(tile) {
  return tile.closest('[role="listitem"], li[data-testid*="tile"], li[data-testid*="card"]') ||
    tile.parentElement || tile;
}

function getEpisodeInfo(tile) {
  const container = getTileContainer(tile);
  const text = [
    container.innerText, tile.getAttribute('aria-label'), tile.getAttribute('title')
  ].filter(Boolean).join(' ');
  const episodeMatch = text.match(/\b(?:episode\s*|e\s*)(\d+)\b/i) ||
    text.match(/\bS\s*\d+\s*E\s*(\d+)\b/i);
  if (!episodeMatch) return null;

  const seasonMatch = text.match(/\bseason\s*(\d+)\b/i) ||
    text.match(/\bS\s*(\d+)\s*E\s*\d+\b/i);
  return { episode: episodeMatch[1], season: seasonMatch ? Number(seasonMatch[1]) : getSelectedSeason() };
}

function getSelectedSeason() {
  const controls = Array.from(document.querySelectorAll('[aria-label], button, [role="button"]'));
  for (const control of controls) {
    const text = `${control.getAttribute('aria-label') || ''} ${control.innerText || ''}`;
    const match = text.match(/(?:current\s+)?season\s*(\d+)/i) || text.match(/^\s*S(\d+)\s*$/i);
    if (match) return Number(match[1]);
  }
  return 1;
}

document.addEventListener('pointerover', event => {
  const tile = findTile(event.target);
  if (!tile || tile.contains(event.relatedTarget)) return;
  handleTileHover(tile);
}, true);

document.addEventListener('pointerout', event => {
  const tile = findTile(event.target);
  if (!tile || tile.contains(event.relatedTarget)) return;
  tile.querySelector('.imdb-episode-rating')?.classList.remove('visible');
}, true);

function getTitleForTile(tile) {
  let rawTitle = "";
  
  // 1. Image alt is usually the cleanest (e.g. "The Sopranos")
  const img = tile.querySelector('img');
  if (img && img.alt) {
    rawTitle = img.alt.replace(/\s+logo$/i, '').trim();
  }
  
  // 2. If no img alt, try headings inside the card
  if (!rawTitle) {
    const container = tile.closest('div[role="listitem"]') || tile.parentElement;
    if (container) {
      const headings = container.querySelectorAll('h2, h3, h4');
      for (let h of headings) {
        if (h.innerText && h.innerText.trim()) {
          rawTitle = h.innerText.trim();
          break;
        }
      }
    }
  }
  
  // 3. Fallback to aria-label (which is often polluted like "The Sopranos, 6 Seasons, Drama")
  if (!rawTitle) {
    rawTitle = tile.getAttribute('aria-label') || "";
  }
  
  if (!rawTitle) return "";
  
  // Clean up the title
  let cleanString = rawTitle.replace(/[\u2066-\u2069]/g, ''); // Remove directional isolates
  // Current Max tiles use labels such as "Rick and Morty. 1 of 10.". The
  // position and promo text are accessibility metadata, not part of the title.
  cleanString = cleanString.replace(/\.\s*\d+\s+of\s+\d+.*$/i, '').trim();
  
  // Common HBO Max accessibility prefixes to ignore
  const prefixes = [
    /^Leaving\s+(?:Soon|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*[,:-]?\s*/i,
    /^Leaving\s*[,:-]?\s*/i,
    /^New\s+Episode\s*[,:-]?\s*/i,
    /^New\s+Series\s*[,:-]?\s*/i,
    /^New\s+Movie\s*[,:-]?\s*/i,
    /^New\s*[,:-]?\s*/i,
    /^Just\s+Added\s*[,:-]?\s*/i,
    /^Season\s+Finale\s*[,:-]?\s*/i,
    /^Series\s+Finale\s*[,:-]?\s*/i,
    /^Series\s+Premiere\s*[,:-]?\s*/i,
    /^Season\s+Premiere\s*[,:-]?\s*/i,
    /^Watch\s+/i,
    /^Live\s*[,:-]?\s*/i
  ];
  
  // 1. Strip the promo prefix from the raw string first
  for (let p of prefixes) {
    if (cleanString.match(p)) {
      cleanString = cleanString.replace(p, '').trim();
      break;
    }
  }
  
  // 2. NOW split by commas to separate the title from metadata (e.g. "Venom, Movie, 2018" -> "Venom")
  let cleanTitle = cleanString.split(/[-•|,]/)[0].trim();
  
  if (cleanTitle.toLowerCase().endsWith(' online')) {
    cleanTitle = cleanTitle.replace(/ online$/i, '').trim();
  }
  
  return cleanTitle;
}

async function handleTileHover(tile) {
  const episode = getEpisodeInfo(tile);
  const isEpisode = Boolean(episode);
  let queryTitle = isEpisode ? getShowTitle() : getTitleForTile(tile);
  const querySeason = isEpisode ? episode.season : null;
  const queryEp = isEpisode ? episode.episode : null;
  
  if (!queryTitle) return;
  
  // 1. Create the HOVER pill
  // Max's episode cards include a tiny accessibility/rating icon with a
  // `rating-image` test id.  A generic `*="image"` selector can select that
  // hidden 15px element instead of the poster.  Prefer the card's actual
  // `*_tileImage` container (the capital I is intentional in Max's markup).
  const imgWrapper = tile.querySelector(
    '[data-testid$="_tileImage" i], [data-testid*="tileimage" i], [class*="TileImageContainer"], picture'
  ) || tile;
  if (window.getComputedStyle(imgWrapper).position === 'static') imgWrapper.style.position = 'relative';
  const existingPill = imgWrapper.querySelector('.imdb-episode-rating');
  if (existingPill) {
    existingPill.classList.add('visible');
    return;
  }
  
  const hoverPill = document.createElement('div');
  hoverPill.className = 'imdb-episode-rating imdb-loading'; 
  hoverPill.innerHTML = `${STAR_ICON}<span>...</span>`;
  imgWrapper.appendChild(hoverPill);
  
  requestAnimationFrame(() => hoverPill.classList.add('visible'));
  
  // 2. Fetch rating
  try {
    const requestKey = [queryTitle, querySeason || '', queryEp || '', isEpisode].join('|').toLowerCase();
    if (!ratingRequests.has(requestKey)) {
      ratingRequests.set(requestKey, new Promise(resolve => chrome.runtime.sendMessage({
        action: 'getRating', 
        title: queryTitle,
        season: querySeason,
        episode: queryEp,
        isEpisode: isEpisode 
      }, resolve)));
    }
    const response = await ratingRequests.get(requestKey);
    
    hoverPill.classList.remove('imdb-loading');
    
    if (response && response.success) {
      const score = response.data.score;
      hoverPill.innerHTML = `${STAR_ICON}<span>${score}</span>`;
      
      // 3. Inject into the metadata row for Episodes
      if (isEpisode) {
        injectIntoTileMetadata(tile, score, response.data.count);
      }
    } else {
      ratingRequests.delete(requestKey);
      hoverPill.innerHTML = `${STAR_ICON}<span style="color: #ffcccc;">Err</span>`;
    }
  } catch (error) {
    ratingRequests.delete(requestKey);
    hoverPill.innerHTML = `${STAR_ICON}<span style="color: #ffcccc;">Err</span>`;
  }
}

function injectIntoTileMetadata(tile, score, count) {
  const container = tile.closest('div[role="listitem"]') || tile.parentElement.parentElement;
  if (!container) return;
  
  const metadataElements = Array.from(container.querySelectorAll('div[class*="MetadataRow"], p[class*="MetadataContent"], div[class*="metadata"]')).reverse();
  
  let anchor = null;
  for (let el of metadataElements) {
    const style = window.getComputedStyle(el);
    if ((style.display.includes('flex') && style.flexDirection === 'row') || 
        (el.tagName === 'P' && (style.display === 'block' || style.display === 'inline'))) {
      anchor = el;
      break;
    }
  }
  
  if (!anchor) return;
  if (anchor.querySelector('.imdb-tile-inline-rating')) return; // Already injected
  
  const pill = document.createElement('span');
  pill.className = 'imdb-is-inline imdb-tile-inline-rating';
  let countHtml = score === 'TBD' ? '' : `<span class="rating-count">(${formatRatingCount(count)})</span>`;
  pill.innerHTML = `${STAR_ICON}<span class="imdb-text">${score} ${countHtml}</span>`;
  
  anchor.appendChild(pill);
}
