/*
 * Living ASCII Portrait — settings
 * ---------------------------------
 * 1. Put your photo next to index.html and set `image` below.
 * 2. Open the site with ?setup at the end of the URL (e.g. .../index.html?setup),
 *    click both eyes and your chin, then paste the three lines it gives you here.
 */
window.PORTRAIT_CONFIG = {
  image: 'me.webp',

  // Face landmarks as fractions of the photo's width (x) and height (y), 0 to 1.
  // Get exact values from setup mode (?setup).
  leftEye:  { x: 0.4983, y: 0.4150 },
  rightEye: { x: 0.6417, y: 0.4817 },
  chin:     { x: 0.4750, y: 0.6958 },

  caption: 'Shreya',               // name shown under the portrait ('' to hide)
  theme: 'silver',                // silver | matrix | amber | ice | rose | gold
  hair: 'long',                   // 'short' or 'long' (long hair flows more)

  columns: 140,                   // detail level: more columns = finer portrait
  zoom: true,                     // cinematic zoom into the face after the reveal
  glow: 0.45,                     // 0 = no glow

  // Photo tuning
  removeBackground: true,         // auto-remove a plain background
  bgTolerance: 0.16,              // raise if background bits remain, lower if your outline gets eaten
  shadowFloor: 0.16,              // keeps dark hair/clothes visible on black
  contrast: 1.1,
  gamma: 0.95,                    // < 1 brightens mid-tones, > 1 darkens
  sharpen: 0.8,
  brightness: 0,
  invert: false,
};
