import { createSimulatedFeed } from './sim-feed.js';

/**
 * The demo uses the simulated adapter. Browser tests can install a scripted
 * adapter before the application starts by defining window.__lngFeedFactory.
 */
export function createFeed() {
  if (typeof window !== 'undefined' && typeof window.__lngFeedFactory === 'function') {
    return window.__lngFeedFactory();
  }
  return createSimulatedFeed();
}
