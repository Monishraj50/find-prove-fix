// Screens used for layout testing. These are simulated screens, not real devices.
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const touch = { isMobile: true, hasTouch: true };

module.exports = {
  desktop: { name: 'Desktop', options: { viewport: { width: 1440, height: 900 } } },
  tablet: { name: 'Tablet', options: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, ...touch } },
  mobile: { name: 'iPhone size', options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: IPHONE, ...touch } },
  small: { name: 'Small Android', options: { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, userAgent: ANDROID, ...touch } },
  sideways: { name: 'Phone sideways', options: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, userAgent: IPHONE, ...touch } },
};
