# Chrome Web Store Metadata

## Title
Max IMDb Ratings

## Short Description
Elegantly displays IMDb ratings for movies, shows, and individual episodes directly on Max.com.

## Detailed Description
Never wonder if a movie or show is worth watching again! This extension seamlessly integrates IMDb ratings directly into the Max.com interface. 

Features:
- **Clean UI**: IMDb ratings are elegantly injected into the description area of movies and shows.
- **Episode Ratings**: See individual ratings for each episode! Simply hover over an episode in the list to reveal its specific IMDb score.
- **Fast & Reliable**: Caches ratings locally so your browsing experience remains lightning fast.
- **No API Key Required**: Works out of the box with zero configuration needed.

*Disclaimer: This extension is not affiliated with, endorsed by, or sponsored by HBO, Warner Bros. Discovery, or IMDb.*

## Permissions Justification
- **storage**: Needed to cache IMDb ratings locally on the user's device. This prevents rate-limiting and speeds up the extension significantly.
- **host_permissions (*://*.max.com/*)**: Required to inject the rating UI into the Max.com website when the user opens a movie or show detail page.
- **host_permissions (*://*.imdb.com/*)**: Required to fetch the IMDb rating data from IMDb's public search and title pages directly from the background service worker.

## Privacy & Data Use
- **Does this extension use or collect user data?** No.
- **Data storage**: Ratings are cached locally on the user's device via `chrome.storage.local`. No personal data, browsing history, or watch history is ever collected, transmitted, or sold.

## Version History
- **1.0.0**: Initial release. Injects main ratings and lazy-loads episode ratings on hover.
